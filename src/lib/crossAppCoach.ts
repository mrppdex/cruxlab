import type {
  AthleteProfile,
  CoachMemoryItem,
  CoachingAppId,
  CrossAppContextSummary,
  CrossAppLoadEvent,
  CrossAppPeerNote,
  CrossLabSettings,
  CruxLabCrossAppSummary,
  DailyReadiness,
  PendingSztabProposal,
  PlannedSession,
  SafetyAssessment,
  SafetyRule,
  SessionLog,
  SharedCalendarSession,
  SharedCalendarSnapshot,
  SztabAcceptanceLedger,
  SztabAcceptanceStatus,
  TrainingPlan,
} from '../types/climbing';

function isPlainObject(v: unknown): v is Record<string, any> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function toTimestamp(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim()) {
    const t = Date.parse(v);
    if (Number.isFinite(t)) return t;
  }
  return 0;
}

function lwwPick<T>(
  localVal: T | undefined,
  localTs: number,
  remoteVal: T | undefined,
  remoteTs: number,
): T | undefined {
  if (localVal === undefined) return remoteVal;
  if (remoteVal === undefined) return localVal;
  return localTs >= remoteTs ? localVal : remoteVal;
}

function clampScore(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/**
 * Deterministic conflict-safe merge for CruxLab cloud sync (strips any accidental secrets).
 */
export function mergeCruxlabLocalAndRemote(localRaw: any, remoteRaw: any): any {
  const strip = (s: any) => {
    if (!isPlainObject(s)) return {};
    const copy = structuredClone(s);
    delete copy.apiKey;
    delete copy.token;
    delete copy.deepseekApiKey;
    delete copy.geminiApiKey;
    if (isPlainObject(copy.runtimeConfig)) {
      delete copy.runtimeConfig.apiKey;
      delete copy.runtimeConfig.token;
      delete copy.runtimeConfig.deepseekApiKey;
      delete copy.runtimeConfig.geminiApiKey;
    }
    if (isPlainObject(copy.coachSettings)) {
      delete copy.coachSettings.apiKey;
      delete copy.coachSettings.token;
      delete copy.coachSettings.deepseekApiKey;
      delete copy.coachSettings.geminiApiKey;
    }
    return copy;
  };

  const local = strip(localRaw);
  const remote = strip(remoteRaw);
  if (!Object.keys(remote).length) return local;
  if (!Object.keys(local).length) return remote;

  const localHasEdits = local.hasUserEdits !== false;
  const remoteHasEdits = remote.hasUserEdits !== false;
  if (!localHasEdits && remoteHasEdits) return remote;
  if (localHasEdits && !remoteHasEdits) return local;

  const localTs = isPlainObject(local.sectionTimestamps) ? local.sectionTimestamps : {};
  const remoteTs = isPlainObject(remote.sectionTimestamps) ? remote.sectionTimestamps : {};
  const fallbackLocal = toTimestamp(local.updatedAt);
  const fallbackRemote = toTimestamp(remote.updatedAt);
  const lTs = (k: string) => toTimestamp(localTs[k]) || fallbackLocal;
  const rTs = (k: string) => toTimestamp(remoteTs[k]) || fallbackRemote;

  const athleteMap = new Map<string, any>();
  for (const raw of [...(remote.athletes || []), ...(local.athletes || [])]) {
    if (!isPlainObject(raw) || !raw.id) continue;
    const id = String(raw.id);
    const prev = athleteMap.get(id);
    if (!prev || toTimestamp(raw.updatedAt) >= toTimestamp(prev.updatedAt)) {
      athleteMap.set(id, raw);
    }
  }
  const mergedAthletes = [...athleteMap.values()];
  const pickedAthlete = lwwPick(local.athlete, lTs('athlete'), remote.athlete, rTs('athlete'));
  const activeAthlete =
    (pickedAthlete?.id && mergedAthletes.find((a) => a.id === pickedAthlete.id)) ||
    pickedAthlete ||
    mergedAthletes[0];

  const benchMap = new Map<string, any>();
  for (const raw of [...(remote.benchmarks || []), ...(local.benchmarks || [])]) {
    if (!isPlainObject(raw)) continue;
    const key = raw.id
      ? String(raw.id)
      : `${raw.date ?? ''}|${raw.maxHang7sKg ?? 0}|${raw.criticalForceKg ?? 0}`;
    const prev = benchMap.get(key);
    if (!prev || toTimestamp(raw.updatedAt ?? raw.date) >= toTimestamp(prev.updatedAt ?? prev.date)) {
      benchMap.set(key, raw);
    }
  }
  const mergedBenchmarks = [...benchMap.values()].sort((a, b) =>
    String(a.date || '').localeCompare(String(b.date || '')),
  );

  const sessMap = new Map<string, any>();
  for (const raw of [...(remote.sessionLogs || []), ...(local.sessionLogs || [])]) {
    if (!isPlainObject(raw)) continue;
    const key = raw.id
      ? String(raw.id)
      : `${raw.date ?? ''}|${raw.discipline ?? ''}|${raw.title ?? ''}|${raw.durationMin ?? 0}`;
    const prev = sessMap.get(key);
    if (!prev) {
      sessMap.set(key, raw);
      continue;
    }
    const prevTs = toTimestamp(prev.updatedAt ?? prev.date);
    const nextTs = toTimestamp(raw.updatedAt ?? raw.date);
    if (nextTs > prevTs || (nextTs === prevTs && Boolean(raw.completed) && !Boolean(prev.completed))) {
      sessMap.set(key, raw);
    }
  }
  const mergedSessions = [...sessMap.values()].sort((a, b) =>
    String(a.date || '').localeCompare(String(b.date || '')),
  );

  const readinessMap = new Map<string, any>();
  for (const raw of [...(remote.readinessLogs || []), ...(local.readinessLogs || [])]) {
    if (!isPlainObject(raw) || !raw.date) continue;
    const key = String(raw.date).slice(0, 10);
    const prev = readinessMap.get(key);
    if (!prev || toTimestamp(raw.updatedAt) >= toTimestamp(prev.updatedAt)) {
      readinessMap.set(key, raw);
    }
  }
  const mergedReadiness = [...readinessMap.values()].sort((a, b) =>
    String(a.date || '').localeCompare(String(b.date || '')),
  );

  let mergedPlan = lwwPick(local.activePlan, lTs('activePlan'), remote.activePlan, rTs('activePlan'));
  if (
    isPlainObject(local.activePlan) &&
    isPlainObject(remote.activePlan) &&
    local.activePlan.id === remote.activePlan.id &&
    Array.isArray(local.activePlan.weeks) &&
    Array.isArray(remote.activePlan.weeks) &&
    isPlainObject(mergedPlan)
  ) {
    const completedIds = new Set<string>();
    for (const plan of [local.activePlan, remote.activePlan]) {
      for (const w of plan.weeks || []) {
        for (const s of w?.sessions || []) {
          if (s?.completed && s?.id) completedIds.add(`${w.weekNumber}|${s.id}`);
        }
      }
    }
    const planCopy = structuredClone(mergedPlan);
    planCopy.weeks = (planCopy.weeks || []).map((w: any) => ({
      ...w,
      sessions: (w.sessions || []).map((s: any) =>
        completedIds.has(`${w.weekNumber}|${s.id}`) ? { ...s, completed: true } : s,
      ),
    }));
    mergedPlan = planCopy;
  }

  const coachHistMap = new Map<string, any>();
  const remoteCoachHistory = Array.isArray(remote.coachHistory) ? remote.coachHistory : [];
  const localCoachHistory = Array.isArray(local.coachHistory) ? local.coachHistory : [];
  for (const m of [...remoteCoachHistory, ...localCoachHistory]) {
    if (!isPlainObject(m) || typeof m.content !== 'string') continue;
    const key = m.id
      ? String(m.id)
      : `${m.createdAt ?? m.ts ?? 0}|${m.role ?? 'user'}|${String(m.content || '').slice(0, 48)}`;
    if (!coachHistMap.has(key)) coachHistMap.set(key, m);
  }
  const mergedCoachHistory = [...coachHistMap.values()]
    .sort((a, b) => toTimestamp(a.createdAt ?? a.ts) - toTimestamp(b.createdAt ?? b.ts))
    .slice(-60);

  const mergedTimestamps: Record<string, number> = {};
  for (const k of new Set([...Object.keys(localTs), ...Object.keys(remoteTs)])) {
    mergedTimestamps[k] = Math.max(toTimestamp(localTs[k]), toTimestamp(remoteTs[k]));
  }

  // Merge pendingSztabProposal (LWW by pushedAt, preserving newer per-session acceptanceStatus/decidedAt for same proposalId)
  const mergePendingProposal = (): PendingSztabProposal | null => {
    const lp = isPlainObject(local.pendingSztabProposal) ? local.pendingSztabProposal : null;
    const rp = isPlainObject(remote.pendingSztabProposal) ? remote.pendingSztabProposal : null;
    if (!lp && !rp) return null;
    if (!lp) return rp as PendingSztabProposal;
    if (!rp) return lp as PendingSztabProposal;
    if (lp.proposalId !== rp.proposalId) {
      return toTimestamp(lp.pushedAt) >= toTimestamp(rp.pushedAt)
        ? (lp as PendingSztabProposal)
        : (rp as PendingSztabProposal);
    }
    const base =
      toTimestamp(lp.pushedAt) >= toTimestamp(rp.pushedAt) ? structuredClone(lp) : structuredClone(rp);
    const remoteSessions = new Map<string, any>();
    for (const s of Array.isArray(rp.sessions) ? rp.sessions : []) {
      if (s?.id) remoteSessions.set(String(s.id), s);
    }
    const localSessions = new Map<string, any>();
    for (const s of Array.isArray(lp.sessions) ? lp.sessions : []) {
      if (s?.id) localSessions.set(String(s.id), s);
    }
    const mergedDecisions: Record<string, SztabAcceptanceStatus> = {
      ...(isPlainObject(rp.decisions) ? rp.decisions : {}),
      ...(isPlainObject(lp.decisions) ? lp.decisions : {}),
    };
    base.sessions = (Array.isArray(base.sessions) ? base.sessions : []).map((s: any) => {
      const id = String(s?.id || '');
      const ls = localSessions.get(id);
      const rs = remoteSessions.get(id);
      if (!ls && !rs) return s;
      const lDecTs = toTimestamp(ls?.decidedAt);
      const rDecTs = toTimestamp(rs?.decidedAt);
      const winner =
        lDecTs > rDecTs
          ? ls
          : rDecTs > lDecTs
            ? rs
            : ls?.acceptanceStatus && ls.acceptanceStatus !== 'pending'
              ? ls
              : rs?.acceptanceStatus && rs.acceptanceStatus !== 'pending'
                ? rs
                : s;
      if (id && winner?.acceptanceStatus) {
        mergedDecisions[id] = winner.acceptanceStatus;
      }
      return winner;
    });
    base.decisions = mergedDecisions;
    return base as PendingSztabProposal;
  };

  // Merge deletedMemoryIds & coachMemories (union merge respecting tombstones)
  const deletedSet = new Set<string>([
    ...(Array.isArray(remote.deletedMemoryIds) ? remote.deletedMemoryIds.map(String) : []),
    ...(Array.isArray(local.deletedMemoryIds) ? local.deletedMemoryIds.map(String) : []),
  ]);
  const memoryMap = new Map<string, CoachMemoryItem>();
  for (const raw of [...(remote.coachMemories || []), ...(local.coachMemories || [])]) {
    if (!isPlainObject(raw) || !raw.id || !raw.fact) continue;
    const id = String(raw.id);
    if (deletedSet.has(id)) continue;
    const prev = memoryMap.get(id);
    if (!prev || toTimestamp(raw.updatedAt ?? raw.createdAt) >= toTimestamp(prev.updatedAt ?? prev.createdAt)) {
      memoryMap.set(id, raw as CoachMemoryItem);
    }
  }
  const mergedMemories = [...memoryMap.values()].sort((a, b) =>
    String(a.createdAt || '').localeCompare(String(b.createdAt || '')),
  );

  return {
    app: 'cruxlab',
    hasUserEdits: localHasEdits || remoteHasEdits,
    planCopyVersion: Math.max(
      Number(local.planCopyVersion || 2),
      Number(remote.planCopyVersion || 2),
    ),
    updatedAt: Math.max(fallbackLocal, fallbackRemote, Date.now()),
    sectionTimestamps: mergedTimestamps,
    theme: lwwPick(local.theme, lTs('theme'), remote.theme, rTs('theme')) ?? 'dark',
    gradeScale:
      lwwPick(local.gradeScale, lTs('gradeScale'), remote.gradeScale, rTs('gradeScale')) ?? 'font',
    athletes: mergedAthletes.length > 0 ? mergedAthletes : activeAthlete ? [activeAthlete] : [],
    athlete: activeAthlete,
    benchmarks: mergedBenchmarks,
    sessionLogs: mergedSessions,
    readinessLogs: mergedReadiness,
    activeGoal: lwwPick(local.activeGoal, lTs('activeGoal'), remote.activeGoal, rTs('activeGoal')),
    activePlan: mergedPlan ?? null,
    pendingSztabProposal: mergePendingProposal(),
    coachMemories: mergedMemories,
    deletedMemoryIds: [...deletedSet],
    coachSettings: lwwPick(
      local.coachSettings,
      lTs('coachSettings'),
      remote.coachSettings,
      rTs('coachSettings'),
    ),
    crossLabSettings: lwwPick(
      local.crossLabSettings,
      lTs('crossLabSettings'),
      remote.crossLabSettings,
      rTs('crossLabSettings'),
    ),
    coachHistory: mergedCoachHistory,
  };
}

const MODALITY_MAP: Record<SessionLog['discipline'], string> = {
  boulder: 'climbing_boulder',
  lead: 'climbing_lead',
  strength: 'climbing_fingerboard',
  conditioning: 'climbing_conditioning',
  mobility: 'climbing_mobility',
  competition: 'climbing_competition',
};

const ISO_DATE_PREFIX_RE = /^\d{4}-\d{2}-\d{2}/;

/**
 * Formats a Date or epoch ms as a local calendar ISO date (YYYY-MM-DD),
 * avoiding UTC rollover shifts (e.g. late-night sessions shifting to the next UTC day).
 */
export function formatLocalIsoDate(dateInput: Date | number = new Date()): string {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) {
    const fallback = new Date();
    const y = fallback.getFullYear();
    const m = String(fallback.getMonth() + 1).padStart(2, '0');
    const day = String(fallback.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Resolves the scheduled YYYY-MM-DD date for a planned session from its orchestratedMeta
 * or its week's startDate + dayOfWeek offset.
 */
export function resolvePlannedSessionDate(
  weekStartDate: string | undefined,
  session: Pick<PlannedSession, 'dayOfWeek' | 'orchestratedMeta'>,
): string | null {
  const explicit = session?.orchestratedMeta?.sessionDate;
  if (typeof explicit === 'string' && ISO_DATE_PREFIX_RE.test(explicit.trim())) {
    return explicit.trim().slice(0, 10);
  }
  if (
    typeof weekStartDate === 'string' &&
    ISO_DATE_PREFIX_RE.test(weekStartDate.trim()) &&
    Number.isInteger(session?.dayOfWeek) &&
    session.dayOfWeek >= 0 &&
    session.dayOfWeek <= 6
  ) {
    return addDaysIsoStr(weekStartDate.trim().slice(0, 10), session.dayOfWeek);
  }
  return null;
}

/**
 * Normalize a completed CruxLab session into the shared training_load_events schema.
 */
const DUBLIN_DATE_HOUR_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Dublin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hour12: false,
});

export function formatDublinIsoDateAndHour(
  dateInput: Date | number = new Date(),
): { date: string; hour: number } {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const parts = DUBLIN_DATE_HOUR_FORMATTER.formatToParts(safe);
  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }
  const rawHour = Number(map.hour);
  return {
    date: `${map.year}-${map.month}-${map.day}`,
    hour: Number.isFinite(rawHour) ? rawHour % 24 : 0,
  };
}

export function buildPlannedCompletionId(
  planId: string | undefined,
  weekNumber: number,
  plannedDate: string,
  dayOfWeek: number,
): string {
  const safePlan = String(planId || 'plan')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 32) || 'plan';
  return `planned-${safePlan}-w${weekNumber}-${plannedDate}-d${dayOfWeek}`;
}

export function normalizeCruxlabSessionToLoadEvent(
  session: SessionLog,
  athlete?: AthleteProfile,
): CrossAppLoadEvent {
  const rawDate = typeof session.date === 'string' ? session.date.trim() : '';
  const localDate = ISO_DATE_PREFIX_RE.test(rawDate)
    ? rawDate.slice(0, 10)
    : formatLocalIsoDate(
        session.updatedAt && Number.isFinite(Number(session.updatedAt))
          ? Number(session.updatedAt)
          : Date.now(),
      );
  const isPlannedCheckbox =
    String(session.id || '').startsWith('planned-') &&
    session.origin !== 'sync' &&
    session.origin !== 'athlete';
  let occurredAt: string;
  let loggedAt = session.loggedAt;
  if (session.updatedAt && Number.isFinite(Number(session.updatedAt))) {
    const updDate = new Date(Number(session.updatedAt));
    const updIso = updDate.toISOString();
    if (!loggedAt) loggedAt = updIso;
    if (isPlannedCheckbox) {
      const dublin = formatDublinIsoDateAndHour(updDate);
      const nextDayAfterLocal = addDaysIsoStr(localDate, 1);
      // Anchor only planned-checkbox completions when Europe/Dublin rolls past midnight (<04:00)
      // or when ticking a past planned session; synced and manually logged times are never altered.
      occurredAt =
        dublin.date === localDate || (dublin.date === nextDayAfterLocal && dublin.hour >= 4)
          ? (dublin.date === localDate ? updIso : `${localDate}T18:00:00.000Z`)
          : `${localDate}T18:00:00.000Z`;
    } else {
      occurredAt = updIso;
    }
  } else {
    occurredAt = `${localDate}T18:00:00.000Z`;
  }
  const durationMin = Math.max(1, Math.round(session.durationMin || 60));
  const rpe = Math.max(1, Math.min(10, Number(session.rpe || 7)));
  const srpe = Number(session.srpe || durationMin * rpe);

  // Map Finger Load Index (typically 0..500+) into 0..100 normalized scale
  const fingerLoad = clampScore(Math.min(100, (Number(session.fingerLoadIndex || 0) / 360) * 100));

  const upperBase =
    session.discipline === 'boulder' || session.discipline === 'competition'
      ? 0.85
      : session.discipline === 'strength'
        ? 0.9
        : session.discipline === 'lead'
          ? 0.72
          : session.discipline === 'conditioning'
            ? 0.55
            : 0.15;
  const effortScale = (rpe / 10) * Math.min(1.25, durationMin / 75);
  const upperBodyLoad = clampScore(upperBase * effortScale * 90);

  const lowerBase =
    session.discipline === 'boulder' || session.discipline === 'competition'
      ? 0.38
      : session.discipline === 'lead'
        ? 0.3
        : session.discipline === 'conditioning'
          ? 0.4
          : 0.18;
  const lowerBodyLoad = clampScore(lowerBase * effortScale * 75);

  const cardioBase =
    session.discipline === 'lead'
      ? 0.75
      : session.discipline === 'conditioning'
        ? 0.7
        : session.discipline === 'competition'
          ? 0.65
          : session.discipline === 'boulder'
            ? 0.42
            : 0.25;
  const cardioLoad = clampScore(cardioBase * effortScale * 85);

  const modality = MODALITY_MAP[session.discipline] || 'climbing_boulder';

  return {
    sourceApp: 'cruxlab',
    externalEventId: String(session.id),
    occurredAt,
    localDate,
    durationMin,
    modality,
    rpe,
    loadScore: srpe,
    lowerBodyLoad,
    upperBodyLoad,
    fingerLoad,
    cardioLoad,
    distanceKm: null,
    elevationGainM: null,
    soreness: {},
    summary: `${durationMin}m CruxLab ${session.title} (RPE ${rpe}, finger ${fingerLoad}/100, upper ${upperBodyLoad}/100)`,
    metadata: {
      discipline: session.discipline,
      gripType: session.gripType,
      avgEdgeMm: session.avgEdgeMm,
      athleteName: athlete?.name ?? null,
      ...(session.origin ? { origin: session.origin } : {}),
      ...(loggedAt ? { loggedAt } : {}),
    },
  };
}

export interface OutgoingPeerNote {
  fromApp: 'cruxlab';
  toApp: Exclude<CoachingAppId, 'cruxlab'>;
  category: CrossAppPeerNote['category'];
  priority: CrossAppPeerNote['priority'];
  message: string;
  context?: Record<string, unknown>;
  dedupeKey?: string;
  ttlHours?: number;
}

/**
 * Evaluate completed CruxLab sessions and readiness to emit prioritized handoff notes
 * for Fieldwork and BiegaTak.
 */
export function isDemoCruxlabAthlete(athlete?: { id?: string } | null): boolean {
  return athlete?.id === 'athlete-maya-chen';
}

const NO_INJURY_PATTERN =
  /^(?:no\s+(?:current\s+)?(?:pain|injur(?:y|ies))|none|n\/a|nil|healthy|pain[- ]?free|\-+)\.?$/i;

export function hasLoggedCruxlabInjury(injuryNotes?: string | null): boolean {
  const trimmed = String(injuryNotes ?? '').trim();
  if (!trimmed) return false;
  return !NO_INJURY_PATTERN.test(trimmed);
}

export function evaluateCruxlabHandoffNotes(
  session: SessionLog,
  loadEvent?: CrossAppLoadEvent,
  latestReadiness?: DailyReadiness,
): OutgoingPeerNote[] {
  if (String(session?.id || '').startsWith('demo-')) {
    return [];
  }
  const ev = loadEvent || normalizeCruxlabSessionToLoadEvent(session);
  const notes: OutgoingPeerNote[] = [];
  const fingerLoad = ev.fingerLoad ?? 0;
  const upperLoad = ev.upperBodyLoad ?? 0;

  if (fingerLoad >= 55 || upperLoad >= 70 || session.discipline === 'competition') {
    notes.push({
      fromApp: 'cruxlab',
      toApp: 'fieldwork',
      category: 'fatigue_warning',
      priority: fingerLoad >= 75 || (ev.rpe ?? 0) >= 8.5 ? 'high' : 'medium',
      message: `CruxLab logged ${ev.durationMin}m ${session.discipline} climbing (${ev.localDate}, finger ${fingerLoad}/100, upper ${upperLoad}/100). Skip heavy Beastmaker hangs and trim upper-body pulling for 48h.`,
      context: {
        sessionId: session.id,
        fingerLoad,
        upperBodyLoad: upperLoad,
        rpe: ev.rpe,
      },
      dedupeKey: `cl-climb-${ev.localDate}`,
      ttlHours: 48,
    });
  }

  if (latestReadiness && latestReadiness.fingerStiffness <= 2) {
    notes.push({
      fromApp: 'cruxlab',
      toApp: 'fieldwork',
      category: 'injury_caution',
      priority: 'high',
      message: `CruxLab readiness flagged finger stiffness (${latestReadiness.fingerStiffness}/5 on ${latestReadiness.date}). Hold off on weighted hangs and intense crimping.`,
      context: {
        date: latestReadiness.date,
        fingerStiffness: latestReadiness.fingerStiffness,
      },
      dedupeKey: `cl-finger-stiff-${latestReadiness.date}`,
      ttlHours: 72,
    });
  }

  if (session.discipline === 'competition' || (ev.rpe ?? 0) >= 8.5 || (ev.loadScore ?? 0) >= 850) {
    notes.push({
      fromApp: 'cruxlab',
      toApp: 'biegatak',
      category: 'volume_adjustment',
      priority: 'medium',
      message: `CruxLab logged high systemic climbing strain (${ev.durationMin}m ${session.title}, sRPE ${ev.loadScore ?? 0}, RPE ${ev.rpe ?? '—'}). Allow extra recovery before hard running intervals.`,
      context: {
        sessionId: session.id,
        srpe: ev.loadScore,
        rpe: ev.rpe,
      },
      dedupeKey: `cl-systemic-${ev.localDate}`,
      ttlHours: 48,
    });
  }

  return notes;
}

export interface SummarizeCrossAppOptions {
  includeFieldwork?: boolean;
  includeBiegatak?: boolean;
  includePeerNotes?: boolean;
}

export function resolveCrossLabOptions(
  settings?: Partial<CrossLabSettings> | null,
): SummarizeCrossAppOptions {
  return {
    includeFieldwork: settings?.includeFieldworkLoad !== false,
    includeBiegatak: settings?.includeBiegatakLoad !== false,
    includePeerNotes: settings?.crossAppAgentEnabled !== false,
  };
}

/**
 * Summarize synced Fieldwork & BiegaTak load and active peer notes for CruxLab.
 */
export function summarizeCrossAppForCruxlab(
  crossAppContext: CrossAppContextSummary | null | undefined,
  nowMs = Date.now(),
  options?: SummarizeCrossAppOptions,
): CruxLabCrossAppSummary {
  const includeFieldwork = options?.includeFieldwork !== false;
  const includeBiegatak = options?.includeBiegatak !== false;
  const includePeerNotes = options?.includePeerNotes !== false;

  if (
    !crossAppContext ||
    typeof crossAppContext !== 'object' ||
    (!includeFieldwork && !includeBiegatak && !includePeerNotes)
  ) {
    return {
      available: false,
      fieldwork48h: [],
      fieldwork7d: [],
      biegatak48h: [],
      biegatak7d: [],
      fieldworkFingerFatigue48h: false,
      fieldworkUpperFatigue48h: false,
      biegatakSystemicFatigue48h: false,
      maxFieldworkFinger48h: 0,
      maxFieldworkUpper48h: 0,
      maxBiegatakLower48h: 0,
      activePeerNotes: [],
      highPriorityNote: null,
      recommendedZoneFloor: 'green',
      warnings: [],
    };
  }

  const peerLoad = Array.isArray(crossAppContext.peerLoad)
    ? crossAppContext.peerLoad
    : Array.isArray(crossAppContext.recentLoad)
      ? crossAppContext.recentLoad.filter((e) => (e.source_app ?? e.sourceApp) !== 'cruxlab')
      : [];

  const cutoff48h = nowMs - 48 * 3600 * 1000;
  const cutoff7d = nowMs - 7 * 24 * 3600 * 1000;

  const fieldwork48h: CrossAppLoadEvent[] = [];
  const fieldwork7d: CrossAppLoadEvent[] = [];
  const biegatak48h: CrossAppLoadEvent[] = [];
  const biegatak7d: CrossAppLoadEvent[] = [];

  let maxFieldworkFinger48h = 0;
  let maxFieldworkUpper48h = 0;
  let maxBiegatakLower48h = 0;
  let biegatakSystemicFatigue48h = false;

  for (const ev of peerLoad) {
    const source = ev.source_app ?? ev.sourceApp;
    const ts = Date.parse(ev.occurred_at ?? ev.occurredAt ?? '');
    if (!Number.isFinite(ts) || ts < cutoff7d || ts > nowMs + 6 * 3600 * 1000) continue;

    if (source === 'fieldwork' && includeFieldwork) {
      fieldwork7d.push(ev);
      if (ts >= cutoff48h) {
        fieldwork48h.push(ev);
        maxFieldworkFinger48h = Math.max(
          maxFieldworkFinger48h,
          Number(ev.finger_load ?? ev.fingerLoad ?? 0),
        );
        maxFieldworkUpper48h = Math.max(
          maxFieldworkUpper48h,
          Number(ev.upper_body_load ?? ev.upperBodyLoad ?? 0),
        );
      }
    } else if (source === 'biegatak' && includeBiegatak) {
      biegatak7d.push(ev);
      if (ts >= cutoff48h) {
        biegatak48h.push(ev);
        const lower = Number(ev.lower_body_load ?? ev.lowerBodyLoad ?? 0);
        const cardio = Number(ev.cardio_load ?? ev.cardioLoad ?? 0);
        const dist = Number(ev.distance_km ?? ev.distanceKm ?? 0);
        maxBiegatakLower48h = Math.max(maxBiegatakLower48h, lower);
        if (lower >= 70 || cardio >= 75 || dist >= 16) {
          biegatakSystemicFatigue48h = true;
        }
      }
    }
  }

  const fieldworkFingerFatigue48h = maxFieldworkFinger48h >= 45;
  const fieldworkUpperFatigue48h = maxFieldworkUpper48h >= 65;

  const rawPeerNotes = Array.isArray(crossAppContext.activePeerNotes)
    ? crossAppContext.activePeerNotes
    : [];
  const activePeerNotes = includePeerNotes
    ? rawPeerNotes.filter((n) => {
        if (n.from_app === 'fieldwork' && !includeFieldwork) return false;
        if (n.from_app === 'biegatak' && !includeBiegatak) return false;
        return true;
      })
    : [];
  const highPriorityNote =
    activePeerNotes.find(
      (n) =>
        n.priority === 'high' &&
        (n.category === 'fatigue_warning' || n.category === 'injury_caution'),
    ) || null;

  const warnings: string[] = [];
  if (fieldworkFingerFatigue48h) {
    warnings.push(
      `Fieldwork logged fingerboard/grip load within 48h (${maxFieldworkFinger48h}/100). Protect A2/A4 pulleys and cap crimp intensity.`,
    );
  }
  if (fieldworkUpperFatigue48h) {
    warnings.push(
      `Fieldwork logged heavy upper-body pulling within 48h (${maxFieldworkUpper48h}/100). Trim campus/max-pull volume.`,
    );
  }
  if (biegatakSystemicFatigue48h) {
    warnings.push(
      `BiegaTak logged demanding running load within 48h (lower-body ${maxBiegatakLower48h}/100). Account for systemic CNS fatigue.`,
    );
  }
  if (highPriorityNote) {
    warnings.unshift(highPriorityNote.message);
  }

  const recommendedZoneFloor: 'green' | 'amber' =
    fieldworkFingerFatigue48h || Boolean(highPriorityNote) ? 'amber' : 'green';

  return {
    available: true,
    fieldwork48h,
    fieldwork7d,
    biegatak48h,
    biegatak7d,
    fieldworkFingerFatigue48h,
    fieldworkUpperFatigue48h,
    biegatakSystemicFatigue48h,
    maxFieldworkFinger48h,
    maxFieldworkUpper48h,
    maxBiegatakLower48h,
    activePeerNotes,
    highPriorityNote,
    recommendedZoneFloor,
    warnings,
  };
}

/**
 * Layer Fieldwork & BiegaTak cross-lab fatigue guardrails onto CruxLab's SafetyAssessment.
 */
export function applyCrossAppToSafety(
  safety: SafetyAssessment,
  summary: CruxLabCrossAppSummary,
): SafetyAssessment {
  if (!summary.available) return safety;

  const activeRules: SafetyRule[] = [...safety.activeRules];
  const blockedModalities = new Set(safety.blockedModalities);
  let epiphysealRiskLevel = safety.epiphysealRiskLevel;

  if (summary.fieldworkFingerFatigue48h) {
    blockedModalities.add('high_intensity_finger_loading');
    if (epiphysealRiskLevel === 'low') epiphysealRiskLevel = 'moderate';
    activeRules.push({
      id: 'cross-app-fieldwork-finger',
      title: 'Cross-Lab Finger Recovery (Fieldwork <48h)',
      severity: summary.maxFieldworkFinger48h >= 65 ? 'critical' : 'warning',
      detail: `Fieldwork logged fingerboard/climbing strength (${summary.maxFieldworkFinger48h}/100) within 48h. Defer max-hang or full-crimp limit sessions.`,
    });
  }

  if (summary.fieldworkUpperFatigue48h) {
    activeRules.push({
      id: 'cross-app-fieldwork-upper',
      title: 'Cross-Lab Upper-Body Load (Fieldwork <48h)',
      severity: 'warning',
      detail: `Fieldwork logged high upper-body strength (${summary.maxFieldworkUpper48h}/100) within 48h. Reduce weighted pull-up and lock-off volume.`,
    });
  }

  if (summary.biegatakSystemicFatigue48h) {
    activeRules.push({
      id: 'cross-app-biegatak-systemic',
      title: 'Cross-Lab Systemic Endurance Load (BiegaTak <48h)',
      severity: 'info',
      detail: `BiegaTak logged demanding running load (lower-body ${summary.maxBiegatakLower48h}/100) within 48h. Prioritize technique/submax volume if legs or CNS feel flat.`,
    });
  }

  if (summary.highPriorityNote) {
    if (epiphysealRiskLevel === 'low') epiphysealRiskLevel = 'moderate';
    activeRules.push({
      id: `cross-app-note-${summary.highPriorityNote.id}`,
      title: `Coach Handoff (${summary.highPriorityNote.from_app.toUpperCase()})`,
      severity: 'warning',
      detail: summary.highPriorityNote.message,
    });
  }

  return {
    ...safety,
    epiphysealRiskLevel,
    activeRules,
    blockedModalities: Array.from(blockedModalities),
  };
}

export const SHARED_CALENDAR_STORAGE_KEY = 'paweldos.sharedCalendar.v1';
export const SZTAB_ACCEPTANCE_LEDGER_KEY = 'sztab_acceptance_ledger_v1';
export const SHARED_MEMORIES_STORAGE_KEY = 'paweldos.sharedMemories.v1';

export function addDaysIsoStr(isoDate: string, deltaDays: number): string {
  const base = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) return isoDate.slice(0, 10);
  base.setUTCDate(base.getUTCDate() + deltaDays);
  return base.toISOString().slice(0, 10);
}

function alignToMondayIsoStr(isoDate: string): string {
  const clean = String(isoDate || '').slice(0, 10);
  const base = new Date(`${clean}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) return clean;
  const mondayOffset = (base.getUTCDay() + 6) % 7;
  base.setUTCDate(base.getUTCDate() - mondayOffset);
  return base.toISOString().slice(0, 10);
}

/**
 * Merges accepted SZTAB sessions into `activePlan` by date/dayOfWeek,
 * creating a clean orchestrated `TrainingPlan` if `activePlan` is null,
 * and leaving unchecked days untouched.
 */
export function mergePendingSztabSessionsIntoPlan(
  activePlan: TrainingPlan | null,
  proposal: PendingSztabProposal,
  acceptedSessionIds: Set<string>,
  nowIso = new Date().toISOString(),
): TrainingPlan {
  const acceptedSessions: PlannedSession[] = proposal.sessions
    .filter((s) => acceptedSessionIds.has(s.id))
    .map((s) => ({
      ...s,
      orchestratedMeta: {
        ...(s.orchestratedMeta ?? {
          orchestratedBy: 'sztab' as const,
          syncedAt: proposal.pushedAt || nowIso,
        }),
        orchestratedBy: 'sztab' as const,
        proposalId: proposal.proposalId,
        priorityTier: s.orchestratedMeta?.priorityTier ?? proposal.priorityTier,
        rationale: s.orchestratedMeta?.rationale ?? proposal.rationale,
        directiveId: s.orchestratedMeta?.directiveId ?? proposal.directiveId,
        sessionDate: s.sessionDate,
        syncedAt: s.orchestratedMeta?.syncedAt || proposal.pushedAt || nowIso,
      },
    }));

  if (!activePlan) {
    const basePlan = structuredClone(proposal.plan);
    const totalSrpe = acceptedSessions.reduce((sum, s) => sum + (s.estimatedSrpe || 0), 0);
    const totalFinger = acceptedSessions.reduce((sum, s) => sum + (s.estimatedFingerLoad || 0), 0);
    const firstWeek = basePlan.weeks?.[0] ?? {
      weekNumber: 1,
      startDate: proposal.weekStartDate,
      phaseName: 'SZTAB Orchestrated Microcycle',
      phaseType: 'max_strength' as const,
      isDeload: false,
      isTaper: false,
      targetTotalLoad: totalSrpe,
      targetFingerLoad: totalFinger,
      sessions: [],
    };
    const alignedWeek1Start = alignToMondayIsoStr(proposal.weekStartDate || firstWeek.startDate);
    return {
      ...basePlan,
      orchestratedMeta: {
        ...(basePlan.orchestratedMeta ?? { orchestratedBy: 'sztab', syncedAt: nowIso }),
        orchestratedBy: 'sztab',
        proposalId: proposal.proposalId,
        priorityTier: proposal.priorityTier ?? basePlan.orchestratedMeta?.priorityTier,
        rationale: proposal.rationale ?? basePlan.orchestratedMeta?.rationale,
        directiveId: proposal.directiveId ?? basePlan.orchestratedMeta?.directiveId,
        syncedAt: nowIso,
      },
      weeks: [
        {
          ...firstWeek,
          startDate: alignedWeek1Start,
          targetTotalLoad: totalSrpe,
          targetFingerLoad: totalFinger,
          sessions: acceptedSessions.sort((a, b) => a.dayOfWeek - b.dayOfWeek),
        },
        ...(basePlan.weeks?.slice(1) ?? []).map((w, idx) => ({
          ...w,
          startDate: alignedWeek1Start
            ? addDaysIsoStr(alignedWeek1Start, (idx + 1) * 7)
            : alignToMondayIsoStr(w.startDate),
        })),
      ],
    };
  }

  const planCopy = structuredClone(activePlan);
  const weeks = Array.isArray(planCopy.weeks) && planCopy.weeks.length > 0
    ? planCopy.weeks
    : proposal.plan.weeks;

  const acceptedByDate = new Map<string, PlannedSession>();
  const acceptedByDay = new Map<number, PlannedSession>();
  for (const s of acceptedSessions) {
    const d = s.orchestratedMeta?.sessionDate?.slice(0, 10);
    if (d) acceptedByDate.set(d, s);
    acceptedByDay.set(s.dayOfWeek, s);
  }

  const targetWeekIdx = Math.max(
    0,
    weeks.findIndex((w) => w.startDate?.slice(0, 10) === proposal.weekStartDate?.slice(0, 10)),
  );

  const updatedWeeks = weeks.map((w, idx) => {
    if (idx !== targetWeekIdx) return w;
    const existing = Array.isArray(w.sessions) ? w.sessions : [];
    const kept = existing.filter((s) => {
      const sDate =
        s.orchestratedMeta?.sessionDate?.slice(0, 10) ||
        (w.startDate ? addDaysIsoStr(w.startDate, s.dayOfWeek) : '');
      if (sDate && acceptedByDate.has(sDate)) return false;
      if (acceptedByDay.has(s.dayOfWeek)) return false;
      return true;
    });
    const merged = [...kept, ...acceptedSessions].sort((a, b) => a.dayOfWeek - b.dayOfWeek);
    return {
      ...w,
      sessions: merged,
      targetTotalLoad: merged.reduce((sum, s) => sum + (s.estimatedSrpe || 0), 0),
      targetFingerLoad: merged.reduce((sum, s) => sum + (s.estimatedFingerLoad || 0), 0),
    };
  });

  return {
    ...planCopy,
    orchestratedMeta: {
      ...(planCopy.orchestratedMeta ?? { orchestratedBy: 'sztab', syncedAt: nowIso }),
      orchestratedBy: 'sztab',
      proposalId: proposal.proposalId,
      priorityTier: proposal.priorityTier ?? planCopy.orchestratedMeta?.priorityTier,
      rationale: proposal.rationale ?? planCopy.orchestratedMeta?.rationale,
      directiveId: proposal.directiveId ?? planCopy.orchestratedMeta?.directiveId,
      syncedAt: nowIso,
    },
    weeks: updatedWeeks,
  };
}

export function readSztabAcceptanceLedger(): SztabAcceptanceLedger {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(SZTAB_ACCEPTANCE_LEDGER_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    if (!isPlainObject(parsed)) return {};
    if (isPlainObject(parsed.entries)) return parsed.entries as SztabAcceptanceLedger;
    return parsed as SztabAcceptanceLedger;
  } catch {
    return {};
  }
}

export function writeSztabAcceptanceDecisions(
  proposalId: string,
  decisions: Array<{ sessionId: string; date: string; status: SztabAcceptanceStatus }>,
  decidedAt = new Date().toISOString(),
): SztabAcceptanceLedger {
  const current = readSztabAcceptanceLedger();
  const next: SztabAcceptanceLedger = { ...current };
  for (const d of decisions) {
    if (!d.sessionId) continue;
    next[d.sessionId] = {
      sessionId: d.sessionId,
      proposalId,
      sport: 'cruxlab',
      date: d.date.slice(0, 10),
      status: d.status,
      decidedAt,
    };
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(SZTAB_ACCEPTANCE_LEDGER_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  return next;
}

export function readSharedCalendarSnapshot(): SharedCalendarSnapshot | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(SHARED_CALENDAR_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!isPlainObject(parsed) || !Array.isArray(parsed.sessions)) return null;
    return parsed as SharedCalendarSnapshot;
  } catch {
    return null;
  }
}

export function writeCruxlabDecisionsToSharedCalendar(
  proposal: PendingSztabProposal,
  decisions: Record<string, SztabAcceptanceStatus>,
  updatedAt = new Date().toISOString(),
): SharedCalendarSnapshot {
  const existing = readSharedCalendarSnapshot();
  const baseSessions: SharedCalendarSession[] = existing?.sessions ? [...existing.sessions] : [];
  const idxById = new Map<string, number>();
  baseSessions.forEach((s, idx) => {
    if (s?.id) idxById.set(s.id, idx);
  });

  for (const s of proposal.sessions) {
    const status = decisions[s.id] ?? s.acceptanceStatus ?? 'pending';
    const calEntry: SharedCalendarSession = {
      id: s.id,
      proposalId: proposal.proposalId,
      sport: 'cruxlab',
      trackId: 'wall_climbing',
      date: s.sessionDate.slice(0, 10),
      durationMin: s.targetDurationMin,
      title: s.title,
      focusLabel: s.focus,
      intensity: `RPE ${s.targetRpe}`,
      specSummary: `${s.targetDurationMin}m · RPE ${s.targetRpe} · Finger ${s.estimatedFingerLoad}`,
      orchestratedBy: 'sztab',
      acceptanceStatus: status,
      status,
      completed: Boolean(s.completed),
      deepLink: '/cruxlab/dist/index.html#plan',
    };
    const existingIdx = idxById.get(s.id);
    if (existingIdx !== undefined) {
      baseSessions[existingIdx] = { ...baseSessions[existingIdx], ...calEntry };
    } else {
      baseSessions.push(calEntry);
    }
  }

  const next: SharedCalendarSnapshot = {
    updatedAt,
    weekStartIso: existing?.weekStartIso || proposal.weekStartDate,
    proposalId: proposal.proposalId,
    sessions: baseSessions,
  };

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(SHARED_CALENDAR_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  return next;
}

function normalizeMemoryFactKey(fact: string): string {
  return String(fact || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function deduplicateMemoriesByFact(items: CoachMemoryItem[]): CoachMemoryItem[] {
  const byFact = new Map<string, CoachMemoryItem>();
  for (const item of items) {
    if (!item || typeof item.fact !== 'string') continue;
    const key = normalizeMemoryFactKey(item.fact);
    if (!key) continue;
    const prev = byFact.get(key);
    if (
      !prev ||
      toTimestamp(item.updatedAt ?? item.createdAt) >= toTimestamp(prev.updatedAt ?? prev.createdAt)
    ) {
      byFact.set(key, item);
    }
  }
  return [...byFact.values()].sort((a, b) =>
    String(a.createdAt || '').localeCompare(String(b.createdAt || '')),
  );
}

export function readSharedMemories(): CoachMemoryItem[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(SHARED_MEMORIES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? deduplicateMemoriesByFact(parsed as CoachMemoryItem[]) : [];
  } catch {
    return [];
  }
}

export function mirrorConfirmedMemoriesToShared(
  cruxlabMemories: CoachMemoryItem[],
  deletedIds: string[] = [],
): CoachMemoryItem[] {
  const existing = readSharedMemories();
  const deletedSet = new Set(deletedIds);
  const byId = new Map<string, CoachMemoryItem>();

  for (const m of existing) {
    if (!m?.id || deletedSet.has(m.id)) continue;
    // Keep non-cruxlab memories from peer apps, and replace cruxlab ones with latest confirmed
    if (m.source !== 'cruxlab') {
      byId.set(m.id, m);
    }
  }
  for (const m of cruxlabMemories) {
    if (!m?.id || deletedSet.has(m.id)) continue;
    byId.set(m.id, m);
  }

  const next = deduplicateMemoriesByFact([...byId.values()]);

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(SHARED_MEMORIES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  return next;
}
