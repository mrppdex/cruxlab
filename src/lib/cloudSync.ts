import {
  acceptInvite,
  getSettings,
  getUser,
  handleAuthCallback,
  login,
  logout,
  oauthLogin,
  onAuthChange,
  requestPasswordRecovery,
  signup,
  updateUser,
} from '@netlify/identity';
import {
  computeFingerLoadIndex,
  computeSessionSrpe,
} from '../engine/loadModel';
import {
  applyCruxLabRemoteSnapshot,
  getCruxLabSyncSnapshot,
} from '../store/useClimbingStore';
import type {
  CoachingAppId,
  CrossAppContextSummary,
  CrossAppLoadEvent,
  CrossAppPeerNote,
  OrchestratedMeta,
  SessionLog,
  TrainingPlan,
} from '../types/climbing';
import {
  buildPlannedCompletionId,
  formatLocalIsoDate,
  isDemoCruxlabAthlete,
  mergeCruxlabLocalAndRemote,
  normalizeCruxlabSessionToLoadEvent,
  resolvePlannedSessionDate,
} from './crossAppCoach';

export interface CloudUser {
  id: string;
  email: string;
  name?: string;
  roles?: string[];
}

export interface CloudIdentityCapabilities {
  available: boolean;
  disableSignup: boolean;
  providers: string[];
}

export interface CloudSyncStatus {
  available: boolean;
  user: CloudUser | null;
  state: 'local_only' | 'signed_out' | 'idle' | 'syncing' | 'synced' | 'offline' | 'error';
  revision: number;
  lastSyncedAt: string | null;
  error: string | null;
}

export interface McpTokenMetadata {
  id: string;
  label: string;
  tokenPrefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
}

const REV_KEY = 'paweldos.syncRevision.cruxlab';
const DEVICE_KEY = 'paweldos.deviceId';
const CROSS_APP_CACHE_KEY = 'cruxlab.crossAppCache.v1';
const CROSS_APP_QUEUE_KEY = 'cruxlab.crossAppQueue.v1';
export const DEEPSEEK_KEY_STORAGE = 'cruxlab.deepseekApiKey.v1';
export const GEMINI_KEY_STORAGE = 'cruxlab.geminiApiKey.v1';

type Listener = (status: CloudSyncStatus) => void;
type CrossAppListener = (ctx: CrossAppContextSummary | null) => void;
type SecretListener = (hasKey: boolean) => void;

const listeners = new Set<Listener>();
const crossAppListeners = new Set<CrossAppListener>();
const secretListeners = new Set<SecretListener>();

let currentStatus: CloudSyncStatus = {
  available: true,
  user: null,
  state: 'signed_out',
  revision: readRevision(),
  lastSyncedAt: null,
  error: null,
};
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let syncInFlight: Promise<void> | null = null;
let initialized = false;
let lastBackfilledFingerprint = '';

function readRevision(): number {
  if (typeof window === 'undefined') return 0;
  try {
    return Number(window.localStorage.getItem(REV_KEY) || 0) || 0;
  } catch {
    return 0;
  }
}

function writeRevision(rev: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(REV_KEY, String(rev));
  } catch {
    // ignore
  }
}

function getDeviceId(): string {
  if (typeof window === 'undefined') return 'ssr';
  try {
    const existing = window.localStorage.getItem(DEVICE_KEY);
    if (existing) return existing;
    const id = crypto.randomUUID?.() || `cl_${Date.now().toString(36)}`;
    window.localStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return `cl_${Date.now().toString(36)}`;
  }
}

function emitStatus(patch: Partial<CloudSyncStatus>): void {
  currentStatus = { ...currentStatus, ...patch };
  for (const fn of listeners) fn(currentStatus);
}

function emitCrossApp(ctx: CrossAppContextSummary | null): void {
  for (const fn of crossAppListeners) fn(ctx);
}

function readStoredDeepSeekKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(DEEPSEEK_KEY_STORAGE) || '').trim();
  } catch {
    return '';
  }
}

function writeStoredDeepSeekKey(apiKey: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (apiKey) {
      window.localStorage.setItem(DEEPSEEK_KEY_STORAGE, apiKey);
    } else {
      window.localStorage.removeItem(DEEPSEEK_KEY_STORAGE);
    }
  } catch {
    // ignore
  }
}

function readStoredGeminiKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(GEMINI_KEY_STORAGE) || '').trim();
  } catch {
    return '';
  }
}

function writeStoredGeminiKey(apiKey: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (apiKey) {
      window.localStorage.setItem(GEMINI_KEY_STORAGE, apiKey);
    } else {
      window.localStorage.removeItem(GEMINI_KEY_STORAGE);
    }
  } catch {
    // ignore
  }
}

function hasAnyStoredCoachKey(): boolean {
  return Boolean(readStoredDeepSeekKey() || readStoredGeminiKey());
}

function emitSecretChange(hasKey = hasAnyStoredCoachKey()): void {
  for (const fn of secretListeners) fn(hasKey);
}

function stripSecretsForUpload(state: any): any {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return state;
  const copy = structuredClone(state);
  delete copy.apiKey;
  delete copy.token;
  delete copy.deepseekApiKey;
  delete copy.geminiApiKey;
  if (copy.runtimeConfig && typeof copy.runtimeConfig === 'object' && !Array.isArray(copy.runtimeConfig)) {
    delete copy.runtimeConfig.apiKey;
    delete copy.runtimeConfig.token;
    delete copy.runtimeConfig.deepseekApiKey;
    delete copy.runtimeConfig.geminiApiKey;
  }
  if (copy.coachSettings && typeof copy.coachSettings === 'object' && !Array.isArray(copy.coachSettings)) {
    delete copy.coachSettings.apiKey;
    delete copy.coachSettings.token;
    delete copy.coachSettings.deepseekApiKey;
    delete copy.coachSettings.geminiApiKey;
  }
  return copy;
}

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = new Error(data?.error || `HTTP ${res.status}`) as Error & {
      status?: number;
      data?: any;
    };
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data as T;
}

export function parsePeerNoteContext(
  note: Pick<CrossAppPeerNote, 'context' | 'context_json'> | Record<string, any> | null | undefined,
): Record<string, unknown> | null {
  if (!note || typeof note !== 'object') return null;
  const raw = note.context ?? note.context_json;
  if (!raw) return null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      const parsed = JSON.parse(trimmed);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  return typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null;
}

export function normalizePeerNote<T extends CrossAppPeerNote | Record<string, any>>(note: T): T {
  if (!note || typeof note !== 'object') return note;
  const parsed = parsePeerNoteContext(note);
  if (!parsed) return note;
  return {
    ...note,
    context: parsed,
    context_json: parsed,
  };
}

function normalizeCrossAppContext(
  ctx: CrossAppContextSummary | null,
): CrossAppContextSummary | null {
  if (!ctx || typeof ctx !== 'object') return ctx;
  return {
    ...ctx,
    activePeerNotes: Array.isArray(ctx.activePeerNotes)
      ? ctx.activePeerNotes.map((n) => normalizePeerNote(n))
      : [],
    ...(Array.isArray(ctx.recentSentNotes)
      ? { recentSentNotes: ctx.recentSentNotes.map((n) => normalizePeerNote(n)) }
      : {}),
  };
}

export function getCachedCrossAppContext(): CrossAppContextSummary | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CROSS_APP_CACHE_KEY);
    return raw ? normalizeCrossAppContext(JSON.parse(raw) as CrossAppContextSummary) : null;
  } catch {
    return null;
  }
}

function writeCachedCrossApp(ctx: CrossAppContextSummary | null): void {
  if (typeof window === 'undefined' || !ctx) return;
  const normalized = normalizeCrossAppContext(ctx);
  if (!normalized) return;
  try {
    window.localStorage.setItem(CROSS_APP_CACHE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore
  }
  emitCrossApp(normalized);
}

function enqueueCrossAppOp(op: any): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(CROSS_APP_QUEUE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    const next = [
      ...(Array.isArray(arr) ? arr : []),
      { ...op, queuedAt: new Date().toISOString() },
    ].slice(-60);
    window.localStorage.setItem(CROSS_APP_QUEUE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

async function flushCrossAppQueue(): Promise<void> {
  if (typeof window === 'undefined' || !currentStatus.user) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  let arr: any[] = [];
  try {
    const raw = window.localStorage.getItem(CROSS_APP_QUEUE_KEY);
    arr = raw ? JSON.parse(raw) : [];
  } catch {
    return;
  }
  if (!Array.isArray(arr) || arr.length === 0) return;

  const remaining: any[] = [];
  for (let i = 0; i < arr.length; i++) {
    const item = arr[i];
    try {
      if (item.type === 'load') {
        await apiJson('/api/coach/load', {
          method: 'POST',
          body: JSON.stringify({ events: item.events }),
        });
      } else if (item.type === 'note') {
        await apiJson('/api/coach/notes', {
          method: 'POST',
          body: JSON.stringify(item.note),
        });
      } else if (item.type === 'ack') {
        await apiJson(`/api/coach/notes/${encodeURIComponent(item.noteId)}/ack`, {
          method: 'POST',
          body: JSON.stringify({ acknowledgedByApp: 'cruxlab' }),
        });
      }
    } catch (err: any) {
      if (err?.status && err.status >= 400 && err.status < 500 && err.status !== 401) continue;
      remaining.push(...arr.slice(i));
      break;
    }
  }
  try {
    window.localStorage.setItem(CROSS_APP_QUEUE_KEY, JSON.stringify(remaining));
  } catch {
    // ignore
  }
}

export function collectRecentCruxlabLoadEvents(
  snap: ReturnType<typeof getCruxLabSyncSnapshot>,
  nowMs = Date.now(),
): CrossAppLoadEvent[] {
  if (!snap.hasUserEdits || isDemoCruxlabAthlete(snap.athlete)) return [];
  const todayLocal = formatLocalIsoDate(nowMs);
  const cutoffIso = formatLocalIsoDate(nowMs - 30 * 24 * 3600 * 1000);

  const byId = new Map<string, SessionLog>();
  const coveredPlannedDates = new Set<string>();
  for (const s of snap.sessionLogs || []) {
    if (
      !s ||
      !s.completed ||
      String(s.id || '').startsWith('demo-') ||
      String(s.date || '').slice(0, 10) < cutoffIso
    ) {
      continue;
    }
    byId.set(String(s.id), s);
    const dStr = String(s.date || '').slice(0, 10);
    if (dStr) coveredPlannedDates.add(dStr);
  }

  // Also synthesize load events for any completed planned sessions in activePlan
  // that do not yet have a matching sessionLog (e.g. merged or checked off before log creation).
  const planId = snap.activePlan?.id || 'plan';
  for (const week of snap.activePlan?.weeks || []) {
    for (const p of week?.sessions || []) {
      if (!p || !p.completed || !p.id) continue;
      const plannedDate = resolvePlannedSessionDate(week.startDate, p);
      if (!plannedDate || plannedDate < cutoffIso || plannedDate > todayLocal) continue;
      const canonicalId = buildPlannedCompletionId(planId, week.weekNumber, plannedDate, p.dayOfWeek ?? 0);
      const legacyId = `planned-w${week.weekNumber}-${p.id}`;
      if (
        (p.linkedLogId && byId.has(p.linkedLogId)) ||
        byId.has(canonicalId) ||
        byId.has(legacyId) ||
        coveredPlannedDates.has(plannedDate)
      ) {
        continue;
      }
      coveredPlannedDates.add(plannedDate);
      const mappedDisc: SessionLog['discipline'] =
        p.discipline === 'recovery' ? 'mobility' : p.discipline;
      const firstGripBlock = (p.blocks || []).find((b) => b.edgeMm || b.gripType);
      const avgEdgeMm = firstGripBlock?.edgeMm ?? 20;
      const gripType: SessionLog['gripType'] = firstGripBlock?.gripType ?? 'half_crimp';
      const srpe = computeSessionSrpe(p.targetDurationMin, p.targetRpe);
      const fingerLoadIndex = computeFingerLoadIndex({
        durationMin: p.targetDurationMin,
        rpe: p.targetRpe,
        discipline: mappedDisc,
        avgEdgeMm,
        gripType,
      });
      byId.set(canonicalId, {
        id: canonicalId,
        date: plannedDate,
        discipline: mappedDisc,
        title: p.title,
        durationMin: p.targetDurationMin,
        rpe: p.targetRpe,
        rpeSource: 'planned',
        origin: 'athlete',
        srpe,
        fingerLoadIndex,
        avgEdgeMm,
        gripType,
        completed: true,
      });
    }
  }

  return [...byId.values()]
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))
    .slice(-30)
    .map((s) => normalizeCruxlabSessionToLoadEvent(s, snap.athlete));
}

async function backfillRecentUserSessions({ force = false } = {}): Promise<void> {
  if (!currentStatus.user) return;
  const snap = getCruxLabSyncSnapshot();
  const events = collectRecentCruxlabLoadEvents(snap);
  if (events.length === 0) return;
  const fingerprint = events
    .map((e) => `${e.externalEventId}:${e.localDate}:${e.loadScore ?? 0}`)
    .join('|');
  if (!force && fingerprint === lastBackfilledFingerprint) return;
  const pushed = await cloudSync.pushLoadEvents(events);
  if (pushed) {
    lastBackfilledFingerprint = fingerprint;
  }
}

export async function storePasswordCredential(input: {
  id: string;
  password: string;
  name?: string;
}): Promise<boolean> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const trimmedId = String(input.id || '').trim();
  const pw = String(input.password || '');
  if (!trimmedId || !pw) return false;
  try {
    const sdkUrl = '/shared/auth-sync-sdk.mjs';
    const sdk = await import(/* @vite-ignore */ sdkUrl).catch(() => null);
    if (sdk && typeof sdk.storeBrowserPasswordCredential === 'function') {
      return Boolean(
        await sdk.storeBrowserPasswordCredential({
          id: trimmedId,
          password: pw,
          ...(input.name ? { name: input.name } : {}),
        }),
      );
    }
  } catch {
    // Fall back to inline PasswordCredential API
  }
  try {
    const PasswordCred = (
      window as unknown as {
        PasswordCredential?: new (init: { id: string; password: string; name?: string }) => Credential;
      }
    ).PasswordCredential;
    if (typeof PasswordCred !== 'function' || typeof navigator.credentials?.store !== 'function') {
      return false;
    }
    const cred = new PasswordCred({
      id: trimmedId,
      password: pw,
      ...(input.name ? { name: input.name } : {}),
    });
    await navigator.credentials.store(cred);
    return true;
  } catch {
    return false;
  }
}

export const cloudSync = {
  storePasswordCredential,
  parsePeerNoteContext,
  normalizePeerNote,
  subscribe(fn: Listener): () => void {
    listeners.add(fn);
    fn(currentStatus);
    return () => listeners.delete(fn);
  },

  subscribeCrossApp(fn: CrossAppListener): () => void {
    crossAppListeners.add(fn);
    fn(getCachedCrossAppContext());
    return () => crossAppListeners.delete(fn);
  },

  subscribeSecretChange(fn: SecretListener): () => void {
    secretListeners.add(fn);
    fn(hasAnyStoredCoachKey());
    return () => secretListeners.delete(fn);
  },

  async readSecrets(decrypt = false): Promise<Record<string, any> | null> {
    if (!currentStatus.user || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      return null;
    }
    try {
      const path = decrypt ? '/api/sync/secrets?mode=decrypt' : '/api/sync/secrets';
      const res = await apiJson<{ secrets?: Record<string, any> }>(path);
      return res?.secrets && typeof res.secrets === 'object' ? res.secrets : null;
    } catch {
      return null;
    }
  },

  async hydrateCoachSecrets(): Promise<{ deepseekApiKey: string; geminiApiKey: string }> {
    const localDeepSeek = readStoredDeepSeekKey();
    const localGemini = readStoredGeminiKey();
    if (!currentStatus.user || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      return { deepseekApiKey: localDeepSeek, geminiApiKey: localGemini };
    }
    try {
      const res = await apiJson<{ secrets?: Record<string, any> }>('/api/sync/secrets?mode=decrypt');
      const remoteDeepSeek =
        typeof res?.secrets?.deepseek_api_key === 'string'
          ? res.secrets.deepseek_api_key.trim()
          : '';
      const remoteGemini =
        typeof res?.secrets?.gemini_api_key === 'string'
          ? res.secrets.gemini_api_key.trim()
          : '';

      const uploadPatch: Record<string, string> = {};
      let finalDeepSeek = localDeepSeek;
      let finalGemini = localGemini;

      if (remoteDeepSeek) {
        writeStoredDeepSeekKey(remoteDeepSeek);
        finalDeepSeek = remoteDeepSeek;
      } else if (localDeepSeek) {
        uploadPatch.deepseek_api_key = localDeepSeek;
      }

      if (remoteGemini) {
        writeStoredGeminiKey(remoteGemini);
        finalGemini = remoteGemini;
      } else if (localGemini) {
        uploadPatch.gemini_api_key = localGemini;
      }

      if (Object.keys(uploadPatch).length > 0) {
        await apiJson('/api/sync/secrets', {
          method: 'PUT',
          body: JSON.stringify({ secrets: uploadPatch }),
        }).catch(() => {});
      }

      emitSecretChange(Boolean(finalDeepSeek || finalGemini));
      return { deepseekApiKey: finalDeepSeek, geminiApiKey: finalGemini };
    } catch {
      return { deepseekApiKey: localDeepSeek, geminiApiKey: localGemini };
    }
  },

  async hydrateDeepSeekKey(): Promise<string> {
    const res = await cloudSync.hydrateCoachSecrets();
    return res.deepseekApiKey;
  },

  async saveDeepSeekKey(apiKey: string): Promise<void> {
    const trimmed = String(apiKey || '').trim();
    if (!trimmed) {
      await cloudSync.deleteDeepSeekKey();
      return;
    }
    writeStoredDeepSeekKey(trimmed);
    emitSecretChange();
    if (!currentStatus.user || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      return;
    }
    await apiJson('/api/sync/secrets', {
      method: 'PUT',
      body: JSON.stringify({ secrets: { deepseek_api_key: trimmed } }),
    });
  },

  async deleteDeepSeekKey(): Promise<void> {
    writeStoredDeepSeekKey('');
    emitSecretChange();
    if (!currentStatus.user || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      return;
    }
    await apiJson('/api/sync/secrets?key=deepseek_api_key', {
      method: 'DELETE',
    });
  },

  async saveGeminiKey(apiKey: string): Promise<void> {
    const trimmed = String(apiKey || '').trim();
    if (!trimmed) {
      await cloudSync.deleteGeminiKey();
      return;
    }
    writeStoredGeminiKey(trimmed);
    emitSecretChange();
    if (!currentStatus.user || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      return;
    }
    await apiJson('/api/sync/secrets', {
      method: 'PUT',
      body: JSON.stringify({ secrets: { gemini_api_key: trimmed } }),
    });
  },

  async deleteGeminiKey(): Promise<void> {
    writeStoredGeminiKey('');
    emitSecretChange();
    if (!currentStatus.user || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      return;
    }
    await apiJson('/api/sync/secrets?key=gemini_api_key', {
      method: 'DELETE',
    });
  },

  async saveSecrets(patch: { deepseek_api_key?: string; gemini_api_key?: string }): Promise<void> {
    if (patch.deepseek_api_key !== undefined) {
      await cloudSync.saveDeepSeekKey(patch.deepseek_api_key);
    }
    if (patch.gemini_api_key !== undefined) {
      await cloudSync.saveGeminiKey(patch.gemini_api_key);
    }
  },

  getStatus(): CloudSyncStatus {
    return currentStatus;
  },

  async getCapabilities(): Promise<CloudIdentityCapabilities> {
    try {
      const s = await getSettings();
      const providers = Object.entries(s.providers || {})
        .filter(([, enabled]) => Boolean(enabled))
        .map(([name]) => name);
      return { available: true, disableSignup: Boolean(s.disableSignup), providers };
    } catch {
      return { available: false, disableSignup: true, providers: [] };
    }
  },

  async init(): Promise<{ user: CloudUser | null; callbackType?: string; inviteToken?: string }> {
    let cbResult: any = null;
    try {
      cbResult = await handleAuthCallback().catch(() => null);
    } catch {
      cbResult = null;
    }

    if (!initialized) {
      initialized = true;
      onAuthChange((_event, nextUser) => {
        emitStatus({
          user: nextUser
            ? { id: nextUser.id, email: nextUser.email ?? '', name: nextUser.name, roles: nextUser.roles }
            : null,
          state: nextUser ? 'idle' : 'signed_out',
        });
      });
      if (typeof window !== 'undefined') {
        window.addEventListener('online', () => {
          if (currentStatus.user) void cloudSync.syncNow('push');
        });
      }
    }

    const caps = await cloudSync.getCapabilities();
    const user = await getUser().catch(() => null);
    if (user) {
      const mapped: CloudUser = {
        id: user.id,
        email: user.email ?? '',
        name: user.name,
        roles: user.roles,
      };
      emitStatus({ user: mapped, state: 'idle', available: true });
      await cloudSync.syncNow('hydrate');
      void cloudSync.hydrateCoachSecrets().catch(() => {});
      await backfillRecentUserSessions().catch(() => {});
      await cloudSync.refreshCrossAppContext().catch(() => {});
      return { user: mapped, callbackType: cbResult?.type, inviteToken: cbResult?.token };
    }

    emitStatus({
      available: caps.available,
      user: null,
      state: caps.available ? 'signed_out' : 'local_only',
    });
    return { user: null, callbackType: cbResult?.type, inviteToken: cbResult?.token };
  },

  async login(email: string, password: string): Promise<CloudUser> {
    const u = await login(email, password);
    const mapped: CloudUser = { id: u.id, email: u.email ?? '', name: u.name, roles: u.roles };
    emitStatus({ user: mapped, state: 'idle', available: true });
    await cloudSync.syncNow('hydrate');
    void cloudSync.hydrateCoachSecrets().catch(() => {});
    await backfillRecentUserSessions().catch(() => {});
    await cloudSync.refreshCrossAppContext().catch(() => {});
    return mapped;
  },

  async signup(email: string, password: string): Promise<CloudUser> {
    const u = await signup(email, password);
    const mapped: CloudUser = { id: u.id, email: u.email ?? '', name: u.name, roles: u.roles };
    emitStatus({ user: mapped, state: 'idle', available: true });
    await cloudSync.syncNow('hydrate');
    void cloudSync.hydrateCoachSecrets().catch(() => {});
    return mapped;
  },

  oauthLogin(provider: string): void {
    oauthLogin(provider as any);
  },

  async acceptInvite(token: string, password: string): Promise<CloudUser> {
    const u = await acceptInvite(token, password);
    const mapped: CloudUser = { id: u.id, email: u.email ?? '', name: u.name, roles: u.roles };
    emitStatus({ user: mapped, state: 'idle', available: true });
    await cloudSync.syncNow('hydrate');
    void cloudSync.hydrateCoachSecrets().catch(() => {});
    await backfillRecentUserSessions({ force: true }).catch(() => {});
    await cloudSync.refreshCrossAppContext().catch(() => {});
    return mapped;
  },

  async requestPasswordRecovery(email: string): Promise<void> {
    await requestPasswordRecovery(email);
  },

  async completeRecoveryPassword(newPassword: string): Promise<void> {
    await updateUser({ password: newPassword });
  },

  async signOut(): Promise<void> {
    if (syncTimer) {
      clearTimeout(syncTimer);
      syncTimer = null;
    }
    try {
      await logout();
    } finally {
      lastBackfilledFingerprint = '';
      writeStoredDeepSeekKey('');
      writeStoredGeminiKey('');
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.removeItem(CROSS_APP_CACHE_KEY);
        } catch {
          // ignore
        }
      }
      emitCrossApp(null);
      emitSecretChange(false);
      emitStatus({ user: null, state: 'signed_out', error: null });
    }
  },

  async syncNow(mode: 'hydrate' | 'push' = 'push'): Promise<void> {
    if (syncInFlight) return syncInFlight;
    if (!currentStatus.user) {
      emitStatus({ state: 'signed_out' });
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      emitStatus({ state: 'offline' });
      return;
    }

    syncInFlight = (async () => {
      emitStatus({ state: 'syncing', error: null });
      try {
        await flushCrossAppQueue();

        let local = getCruxLabSyncSnapshot();
        let baseRev = readRevision();

        if (mode === 'hydrate' || baseRev === 0) {
          const remoteRes = await apiJson<{ revision: number; state: any }>('/api/sync/state/cruxlab');
          if (remoteRes?.state && remoteRes.revision > 0) {
            if (!local.hasUserEdits) {
              applyCruxLabRemoteSnapshot(remoteRes.state);
              writeRevision(remoteRes.revision);
              emitStatus({
                state: 'synced',
                revision: remoteRes.revision,
                lastSyncedAt: new Date().toISOString(),
              });
              return;
            }
            local = mergeCruxlabLocalAndRemote(local, remoteRes.state);
            applyCruxLabRemoteSnapshot(local);
            baseRev = remoteRes.revision;
          } else if (!local.hasUserEdits) {
            writeRevision(0);
            emitStatus({
              state: 'synced',
              revision: 0,
              lastSyncedAt: new Date().toISOString(),
            });
            return;
          } else {
            baseRev = 0;
          }
        }

        const pushAttempt = (stateToPush: any, rev: number) =>
          apiJson<{ ok: boolean; revision: number }>('/api/sync/state/cruxlab', {
            method: 'PUT',
            body: JSON.stringify({
              baseRevision: rev,
              schemaVersion: 1,
              state: stripSecretsForUpload(stateToPush),
              deviceId: getDeviceId(),
              clientUpdatedAt: new Date().toISOString(),
            }),
          });

        try {
          const res = await pushAttempt(local, baseRev);
          writeRevision(res.revision);
          emitStatus({
            state: 'synced',
            revision: res.revision,
            lastSyncedAt: new Date().toISOString(),
          });
        } catch (err: any) {
          if (err?.status === 409 && err?.data) {
            const remoteServerState = err.data.serverState ?? err.data.state;
            const merged = remoteServerState
              ? mergeCruxlabLocalAndRemote(getCruxLabSyncSnapshot(), remoteServerState)
              : getCruxLabSyncSnapshot();
            applyCruxLabRemoteSnapshot(merged);
            const retry = await pushAttempt(
              merged,
              Number(err.data.serverRevision ?? err.data.revision ?? 0),
            );
            writeRevision(retry.revision);
            emitStatus({
              state: 'synced',
              revision: retry.revision,
              lastSyncedAt: new Date().toISOString(),
            });
          } else {
            throw err;
          }
        }
        if (mode === 'push') {
          await backfillRecentUserSessions().catch(() => {});
        }
      } catch (err: any) {
        if (err?.status === 401) {
          emitStatus({ user: null, state: 'signed_out', error: null });
          return;
        }
        emitStatus({
          state: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error',
          error: err?.message || 'Sync failed',
        });
      } finally {
        syncInFlight = null;
      }
    })();

    return syncInFlight;
  },

  schedulePush(delayMs = 1200): void {
    if (!currentStatus.user) return;
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncTimer = null;
      void cloudSync.syncNow('push');
    }, delayMs);
  },

  async refreshCrossAppContext(): Promise<CrossAppContextSummary | null> {
    if (!currentStatus.user || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      return getCachedCrossAppContext();
    }
    try {
      await flushCrossAppQueue();
      const rawCtx = await apiJson<CrossAppContextSummary>('/api/coach/context?app=cruxlab&days=14');
      const ctx = normalizeCrossAppContext(rawCtx);
      writeCachedCrossApp(ctx);
      return ctx;
    } catch {
      return getCachedCrossAppContext();
    }
  },

  async pushLoadEvents(events: CrossAppLoadEvent[]): Promise<boolean> {
    if (!events.length || !currentStatus.user) return false;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      enqueueCrossAppOp({ type: 'load', events });
      return false;
    }
    try {
      await apiJson('/api/coach/load', { method: 'POST', body: JSON.stringify({ events }) });
      return true;
    } catch {
      enqueueCrossAppOp({ type: 'load', events });
      return false;
    }
  },

  async createPeerNote(note: {
    fromApp: 'cruxlab';
    toApp: Exclude<CoachingAppId, 'cruxlab'>;
    category: CrossAppPeerNote['category'];
    priority: CrossAppPeerNote['priority'];
    message: string;
    context?: Record<string, unknown>;
    dedupeKey?: string;
    ttlHours?: number;
  }): Promise<void> {
    if (!currentStatus.user) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      enqueueCrossAppOp({ type: 'note', note });
      return;
    }
    try {
      await apiJson('/api/coach/notes', { method: 'POST', body: JSON.stringify(note) });
    } catch {
      enqueueCrossAppOp({ type: 'note', note });
    }
  },

  async ackPeerNote(noteId: string): Promise<void> {
    const cached = getCachedCrossAppContext();
    if (cached && Array.isArray(cached.activePeerNotes)) {
      cached.activePeerNotes = cached.activePeerNotes.filter((n) => n.id !== noteId);
      writeCachedCrossApp(cached);
    }
    if (!currentStatus.user) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      enqueueCrossAppOp({ type: 'ack', noteId });
      return;
    }
    try {
      await apiJson(`/api/coach/notes/${encodeURIComponent(noteId)}/ack`, {
        method: 'POST',
        body: JSON.stringify({ acknowledgedByApp: 'cruxlab' }),
      });
    } catch {
      enqueueCrossAppOp({ type: 'ack', noteId });
    }
  },

  /**
   * Returns orchestration/origin metadata from the active plan (or any session with orchestratedMeta).
   */
  getOrchestratedMeta(plan?: TrainingPlan | null): OrchestratedMeta | null {
    const targetPlan = plan ?? getCruxLabSyncSnapshot().activePlan;
    if (!targetPlan) return null;
    if (
      targetPlan.orchestratedMeta &&
      (targetPlan.orchestratedMeta.origin || targetPlan.orchestratedMeta.orchestratedBy)
    ) {
      return targetPlan.orchestratedMeta;
    }
    for (const week of targetPlan.weeks ?? []) {
      for (const session of week.sessions ?? []) {
        if (
          session.orchestratedMeta &&
          (session.orchestratedMeta.origin || session.orchestratedMeta.orchestratedBy)
        ) {
          return session.orchestratedMeta;
        }
      }
    }
    return null;
  },

  async listMcpTokens(): Promise<{
    tokens: McpTokenMetadata[];
    endpoints: { proxy: string; direct: string };
  }> {
    if (!currentStatus.user) {
      return { tokens: [], endpoints: { proxy: '', direct: '' } };
    }
    return apiJson<{
      tokens: McpTokenMetadata[];
      endpoints: { proxy: string; direct: string };
    }>('/api/sync/mcp-tokens');
  },

  async createMcpToken(input: {
    label: string;
    expiresInDays?: number | null;
  }): Promise<{ ok: true; token: string; key: McpTokenMetadata }> {
    if (!currentStatus.user) {
      throw new Error('Sign in required to create an MCP access key.');
    }
    const label = String(input?.label || '').trim();
    if (!label) {
      throw new Error('Key label is required.');
    }
    const body: { label: string; expiresInDays?: number | null } = { label };
    if (input.expiresInDays !== undefined) {
      body.expiresInDays = input.expiresInDays;
    }
    return apiJson<{ ok: true; token: string; key: McpTokenMetadata }>('/api/sync/mcp-tokens', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  async revokeMcpToken(id: string): Promise<{ ok: true; revokedId: string; key: McpTokenMetadata }> {
    if (!currentStatus.user) {
      throw new Error('Sign in required to revoke an MCP access key.');
    }
    const trimmed = String(id || '').trim();
    if (!trimmed) {
      throw new Error('Token ID is required.');
    }
    return apiJson<{ ok: true; revokedId: string; key: McpTokenMetadata }>(
      `/api/sync/mcp-tokens/${encodeURIComponent(trimmed)}`,
      { method: 'DELETE' },
    );
  },
};
