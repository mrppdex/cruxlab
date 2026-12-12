import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CalendarDays,
  Check,
  Dumbbell,
  Footprints,
  Loader2,
  Mountain,
  X,
} from 'lucide-react';
import { cloudSync } from '../lib/cloudSync';
import {
  readSharedCalendarSnapshot,
  readSztabAcceptanceLedger,
} from '../lib/crossAppCoach';
import { useClimbingStore } from '../store/useClimbingStore';
import type {
  CrossAppContextSummary,
  SharedCalendarSession,
} from '../types/climbing';

export interface CrossAppCalendarModalProps {
  open: boolean;
  onClose: () => void;
  crossAppContext?: CrossAppContextSummary | null;
  onNavigatePlan?: () => void;
}

function getLocalTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function addDaysIso(baseIso: string, delta: number): string {
  const dt = new Date(`${baseIso.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return baseIso.slice(0, 10);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

function formatDayHeading(iso: string): string {
  try {
    const dt = new Date(`${iso}T12:00:00Z`);
    return dt.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
  } catch {
    return iso;
  }
}

export const SPORT_META: Record<
  SharedCalendarSession['sport'],
  { label: string; deepLink: string; badgeClass: string; Icon: typeof Mountain }
> = {
  biegatak: {
    label: 'BiegaTak',
    deepLink: '/biegatak/dist/index.html',
    badgeClass: 'border-sky-500/30 bg-sky-500/10 text-sky-400',
    Icon: Footprints,
  },
  fieldwork: {
    label: 'Fieldwork',
    deepLink: '/strength/index.html',
    badgeClass: 'border-amber-500/30 bg-amber-500/10 text-amber-400',
    Icon: Dumbbell,
  },
  cruxlab: {
    label: 'CruxLab',
    deepLink: '/cruxlab/dist/index.html#plan',
    badgeClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
    Icon: Mountain,
  },
};

export function canonicalizeSportDeepLink(
  rawLink: string | undefined,
  sport: SharedCalendarSession['sport'],
): string {
  if (!rawLink) return SPORT_META[sport].deepLink;
  if (rawLink === '/strength/' || rawLink === '/strength') return '/strength/index.html';
  if (rawLink === '/biegatak/' || rawLink === '/biegatak' || rawLink.startsWith('/biegatak/?')) {
    return '/biegatak/dist/index.html';
  }
  if (rawLink === '/cruxlab/' || rawLink === '/cruxlab' || rawLink.startsWith('/cruxlab/#')) {
    return rawLink.includes('#')
      ? `/cruxlab/dist/index.html#${rawLink.split('#')[1]}`
      : '/cruxlab/dist/index.html#plan';
  }
  if (rawLink === '/sztab/' || rawLink === '/sztab') return '/sztab/dist/index.html';
  return rawLink;
}

function normalizeAcceptanceStatus(
  status: unknown,
  fallback: SharedCalendarSession['acceptanceStatus'] = 'active',
): SharedCalendarSession['acceptanceStatus'] {
  if (
    status === 'pending' ||
    status === 'accepted' ||
    status === 'rejected' ||
    status === 'active'
  ) {
    return status;
  }
  return fallback;
}

function extractIsoDate(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : '';
}

export interface RemoteSyncStatePayloads {
  sztabState?: any;
  fieldworkState?: any;
  biegatakState?: any;
}

/**
 * Normalizes real synced cloud states from `/api/sync/state/{sztab,fieldwork,biegatak}`
 * into deduplicated `SharedCalendarSession` entries.
 */
export function extractRemoteCalendarSessions(
  payloads: RemoteSyncStatePayloads,
): SharedCalendarSession[] {
  const out: SharedCalendarSession[] = [];
  const seenIds = new Set<string>();
  const seenSemantic = new Set<string>();

  const pushRemote = (session: SharedCalendarSession) => {
    const date = extractIsoDate(session.date);
    if (!date) return;
    if (session.id && seenIds.has(session.id)) return;
    const semanticKey = `${session.sport}|${date}|${(session.trackId || '').toLowerCase()}|${session.title.trim().toLowerCase()}`;
    if (seenSemantic.has(semanticKey)) return;
    if (session.id) seenIds.add(session.id);
    seenSemantic.add(semanticKey);
    out.push({
      ...session,
      date,
      deepLink: canonicalizeSportDeepLink(session.deepLink, session.sport),
    });
  };

  // 1. Fieldwork (`/api/sync/state/fieldwork`)
  const fw = payloads.fieldworkState;
  if (fw && typeof fw === 'object') {
    const pushFieldworkItem = (
      item: any,
      fallbackDate: string,
      opts: {
        defaultStatus: SharedCalendarSession['acceptanceStatus'];
        proposalId?: string;
        decisions?: Record<string, unknown>;
        defaultOrchestratedBy?: string;
      },
    ) => {
      if (!item || typeof item !== 'object') return;
      const date = extractIsoDate(item.date ?? item.sessionDate ?? fallbackDate);
      if (!date) return;
      const id = String(
        item.id ||
          (item.trackId
            ? `sztab-fw-${date}-${item.trackId}`
            : `fw-${date}-${item.planId || item.title || 'session'}`),
      );
      const decisionStatus =
        opts.decisions && typeof opts.decisions === 'object'
          ? (opts.decisions[id] ?? opts.decisions[date])
          : undefined;
      const minutes = Number(item.durationMin ?? item.minutes ?? 45);
      const focus =
        typeof item.focusLabel === 'string' && item.focusLabel
          ? item.focusLabel
          : typeof item.focus === 'string' && item.focus
            ? item.focus
            : typeof item.dayFocus === 'string' && item.dayFocus
              ? item.dayFocus
              : typeof item.planId === 'string'
                ? item.planId
                : undefined;
      const intensity =
        typeof item.intensity === 'string' && item.intensity
          ? item.intensity
          : typeof item.effortId === 'string' && item.effortId
            ? item.effortId
            : undefined;
      const status = normalizeAcceptanceStatus(
        item.acceptanceStatus ?? item.status ?? decisionStatus,
        opts.defaultStatus,
      );
      pushRemote({
        id,
        proposalId:
          typeof item.proposalId === 'string' ? item.proposalId : opts.proposalId,
        sport: 'fieldwork',
        trackId: typeof item.trackId === 'string' ? item.trackId : undefined,
        date,
        slot: typeof item.slot === 'string' ? item.slot : undefined,
        startTime: typeof item.startTime === 'string' ? item.startTime : undefined,
        durationMin: Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : 45,
        title: String(
          item.title ||
            item.name ||
            (item.planId ? `Fieldwork ${String(item.planId).toUpperCase()}` : 'Fieldwork Session'),
        ),
        focusLabel: focus,
        intensity,
        specSummary:
          typeof item.specSummary === 'string' && item.specSummary
            ? item.specSummary
            : typeof item.rationale === 'string' && item.rationale
              ? item.rationale
              : undefined,
        orchestratedBy:
          typeof item.orchestratedBy === 'string'
            ? item.orchestratedBy
            : opts.defaultOrchestratedBy,
        acceptanceStatus: status,
        status,
        completed: Boolean(item.completed),
        deepLink: SPORT_META.fieldwork.deepLink,
      });
    };

    const fwOrchestrated = fw.adaptive?.orchestratedPlan;
    if (fwOrchestrated && typeof fwOrchestrated === 'object') {
      const opts = {
        defaultStatus: 'accepted' as const,
        proposalId:
          typeof fwOrchestrated.proposalId === 'string'
            ? fwOrchestrated.proposalId
            : typeof fwOrchestrated.directiveId === 'string'
              ? fwOrchestrated.directiveId
              : undefined,
        defaultOrchestratedBy: 'sztab',
      };
      if (Array.isArray(fwOrchestrated.sessions)) {
        for (const s of fwOrchestrated.sessions) pushFieldworkItem(s, '', opts);
      }
      if (Array.isArray(fwOrchestrated.scheduleSessions)) {
        for (const s of fwOrchestrated.scheduleSessions) pushFieldworkItem(s, '', opts);
      }
      if (fwOrchestrated.schedule && typeof fwOrchestrated.schedule === 'object' && !Array.isArray(fwOrchestrated.schedule)) {
        for (const [keyDate, val] of Object.entries(fwOrchestrated.schedule)) {
          pushFieldworkItem(val, keyDate, opts);
        }
      }
    }

    const fwPending = fw.adaptive?.pendingSztabProposal;
    if (fwPending && typeof fwPending === 'object') {
      const opts = {
        defaultStatus: normalizeAcceptanceStatus(fwPending.acceptanceStatus ?? fwPending.status, 'pending'),
        proposalId: typeof fwPending.proposalId === 'string' ? fwPending.proposalId : undefined,
        decisions:
          fwPending.decisions && typeof fwPending.decisions === 'object'
            ? (fwPending.decisions as Record<string, unknown>)
            : undefined,
        defaultOrchestratedBy: 'sztab',
      };
      if (Array.isArray(fwPending.sessions)) {
        for (const s of fwPending.sessions) pushFieldworkItem(s, '', opts);
      }
      if (Array.isArray(fwPending.scheduleSessions)) {
        for (const s of fwPending.scheduleSessions) pushFieldworkItem(s, '', opts);
      }
      if (fwPending.schedule && typeof fwPending.schedule === 'object' && !Array.isArray(fwPending.schedule)) {
        for (const [keyDate, val] of Object.entries(fwPending.schedule)) {
          pushFieldworkItem(val, keyDate, opts);
        }
      }
    }

    if (Array.isArray(fw.schedule)) {
      for (const s of fw.schedule) {
        pushFieldworkItem(s, '', { defaultStatus: 'active' });
      }
    } else if (fw.schedule && typeof fw.schedule === 'object') {
      for (const [keyDate, val] of Object.entries(fw.schedule)) {
        pushFieldworkItem(val, keyDate, { defaultStatus: 'active' });
      }
    }
  }

  // 2. BiegaTak (`/api/sync/state/biegatak`)
  const bt = payloads.biegatakState;
  if (bt && typeof bt === 'object') {
    const pushBiegatakItem = (
      item: any,
      opts: {
        defaultStatus: SharedCalendarSession['acceptanceStatus'];
        proposalId?: string;
        decisions?: Record<string, unknown>;
      },
    ) => {
      if (!item || typeof item !== 'object') return;
      const date = extractIsoDate(item.date ?? item.sessionDate);
      if (!date) return;
      const id = String(item.id || `bt-${date}-${item.name || item.title || 'run'}`);
      const durationMin = Number(item.durationMin ?? 45);
      const cleanDuration = Number.isFinite(durationMin) && durationMin > 0 ? Math.round(durationMin) : 45;
      const decisionStatus =
        opts.decisions && typeof opts.decisions === 'object' ? opts.decisions[id] : undefined;
      const status = normalizeAcceptanceStatus(
        item.acceptanceStatus ?? item.status ?? decisionStatus,
        opts.defaultStatus,
      );
      const specSummary =
        typeof item.specSummary === 'string' && item.specSummary
          ? item.specSummary
          : item.distanceKm
            ? `${item.distanceKm} km · ${cleanDuration}m`
            : undefined;
      pushRemote({
        id,
        proposalId:
          typeof item.proposalId === 'string' ? item.proposalId : opts.proposalId,
        sport: 'biegatak',
        trackId: typeof item.trackId === 'string' ? item.trackId : undefined,
        date,
        slot: typeof item.slot === 'string' ? item.slot : undefined,
        startTime: typeof item.startTime === 'string' ? item.startTime : undefined,
        durationMin: cleanDuration,
        title: String(item.title || item.name || 'Running Session'),
        focusLabel:
          typeof item.focusLabel === 'string' && item.focusLabel
            ? item.focusLabel
            : typeof item.modality === 'string'
              ? item.modality
              : undefined,
        intensity: typeof item.intensity === 'string' ? item.intensity : undefined,
        specSummary,
        orchestratedBy:
          typeof item.orchestratedBy === 'string' ? item.orchestratedBy : 'sztab',
        acceptanceStatus: status,
        status,
        completed: Boolean(item.completed ?? item.committedToIntervals),
        deepLink: SPORT_META.biegatak.deepLink,
      });
    };

    const btOrchestrated = bt.coachStore?.orchestratedPlan;
    if (btOrchestrated && Array.isArray(btOrchestrated.sessions)) {
      const proposalId =
        typeof btOrchestrated.directiveId === 'string'
          ? btOrchestrated.directiveId
          : typeof btOrchestrated.id === 'string'
            ? btOrchestrated.id
            : undefined;
      for (const s of btOrchestrated.sessions) {
        pushBiegatakItem(s, { defaultStatus: 'accepted', proposalId });
      }
    }

    const btPending = bt.coachStore?.pendingSztabPlan;
    if (btPending && Array.isArray(btPending.sessions)) {
      const proposalId =
        typeof btPending.proposalId === 'string'
          ? btPending.proposalId
          : typeof btPending.id === 'string'
            ? btPending.id
            : undefined;
      const decisions =
        btPending.decisions && typeof btPending.decisions === 'object'
          ? (btPending.decisions as Record<string, unknown>)
          : undefined;
      for (const s of btPending.sessions) {
        pushBiegatakItem(s, { defaultStatus: 'pending', proposalId, decisions });
      }
    }
  }

  // 3. SZTAB (`/api/sync/state/sztab`)
  const sz = payloads.sztabState;
  if (sz && typeof sz === 'object') {
    const activeSessions = Array.isArray(sz.activePlan?.sessions) ? sz.activePlan.sessions : [];
    const fallbackSessions = Array.isArray(sz.sessions) ? sz.sessions : [];
    const szSessions = activeSessions.length > 0 ? activeSessions : fallbackSessions;
    for (const s of szSessions) {
      if (!s || typeof s !== 'object') continue;
      const sport = s.sport;
      if (sport !== 'biegatak' && sport !== 'fieldwork' && sport !== 'cruxlab') continue;
      const date = extractIsoDate(s.date ?? s.sessionDate);
      if (!date) continue;
      const minutes = Number(s.durationMin ?? s.minutes ?? 45);
      const status = normalizeAcceptanceStatus(s.acceptanceStatus ?? s.status, 'active');
      pushRemote({
        id: String(s.id || `sztab-${sport}-${date}-${s.title || 'session'}`),
        proposalId:
          typeof s.proposalId === 'string'
            ? s.proposalId
            : typeof sz.activePlan?.proposalId === 'string'
              ? sz.activePlan.proposalId
              : typeof sz.activeProposalId === 'string'
                ? sz.activeProposalId
                : undefined,
        sport,
        trackId: typeof s.trackId === 'string' ? s.trackId : undefined,
        date,
        slot: typeof s.slot === 'string' ? s.slot : undefined,
        startTime: typeof s.startTime === 'string' ? s.startTime : undefined,
        durationMin: Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : 45,
        title: String(s.title || s.name || SPORT_META[sport as SharedCalendarSession['sport']].label),
        focusLabel:
          typeof s.focusLabel === 'string' && s.focusLabel
            ? s.focusLabel
            : typeof s.category === 'string'
              ? s.category
              : undefined,
        intensity: typeof s.intensity === 'string' ? s.intensity : undefined,
        specSummary:
          typeof s.specSummary === 'string' && s.specSummary
            ? s.specSummary
            : typeof s.rationale === 'string' && s.rationale
              ? s.rationale
              : undefined,
        orchestratedBy: 'sztab',
        acceptanceStatus: status,
        status,
        completed: Boolean(s.completed),
        deepLink: SPORT_META[sport as SharedCalendarSession['sport']].deepLink,
      });
    }
  }

  return out;
}

export function CrossAppCalendarModal({
  open,
  onClose,
  crossAppContext,
  onNavigatePlan,
}: CrossAppCalendarModalProps) {
  const store = useClimbingStore();
  const [horizonDays, setHorizonDays] = useState<7 | 14>(7);
  const [remoteSessions, setRemoteSessions] = useState<SharedCalendarSession[]>([]);
  const [loadingRemote, setLoadingRemote] = useState(false);

  const todayIso = getLocalTodayIso();

  useEffect(() => {
    if (!open) return;
    if (!cloudSync.getStatus().user) {
      setRemoteSessions([]);
      setLoadingRemote(false);
      return;
    }

    let cancelled = false;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    setLoadingRemote(true);

    const fetchState = (appId: 'sztab' | 'fieldwork' | 'biegatak') =>
      fetch(`/api/sync/state/${appId}`, {
        credentials: 'same-origin',
        ...(controller ? { signal: controller.signal } : {}),
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);

    void Promise.all([fetchState('sztab'), fetchState('fieldwork'), fetchState('biegatak')])
      .then(([sztabRes, fieldworkRes, biegatakRes]) => {
        if (cancelled) return;
        const extracted = extractRemoteCalendarSessions({
          sztabState: sztabRes?.state,
          fieldworkState: fieldworkRes?.state,
          biegatakState: biegatakRes?.state,
        });
        setRemoteSessions(extracted);
      })
      .finally(() => {
        if (!cancelled) setLoadingRemote(false);
      });

    return () => {
      cancelled = true;
      controller?.abort();
    };
  }, [open]);

  const days = useMemo(() => {
    const list: string[] = [];
    for (let i = 0; i < horizonDays; i++) {
      list.push(addDaysIso(todayIso, i));
    }
    return list;
  }, [todayIso, horizonDays]);

  const sessionsByDate = useMemo(() => {
    const map = new Map<string, SharedCalendarSession[]>();
    const seenIds = new Set<string>();
    const seenSemantic = new Set<string>();
    const ledger = readSztabAcceptanceLedger();
    const sharedCal = readSharedCalendarSnapshot();

    const pushSession = (s: SharedCalendarSession, checkSemantic = true) => {
      if (!s?.date) return;
      const d = extractIsoDate(s.date);
      if (!d) return;
      if (s.id && seenIds.has(s.id)) return;
      const semanticKey = `${s.sport}|${d}|${(s.trackId || '').toLowerCase()}|${String(s.title || '').trim().toLowerCase()}`;
      if (checkSemantic && seenSemantic.has(semanticKey)) return;
      if (s.id) seenIds.add(s.id);
      if (checkSemantic) seenSemantic.add(semanticKey);

      const ledgerEntry = s.id ? ledger[s.id] : undefined;
      const normalizedStatus = s.acceptanceStatus ?? s.status ?? 'pending';
      const deepLink = canonicalizeSportDeepLink(s.deepLink, s.sport);
      const merged: SharedCalendarSession = ledgerEntry
        ? { ...s, date: d, deepLink, acceptanceStatus: ledgerEntry.status, status: ledgerEntry.status }
        : { ...s, date: d, deepLink, acceptanceStatus: normalizedStatus, status: normalizedStatus };
      const arr = map.get(d) ?? [];
      arr.push(merged);
      map.set(d, arr);
    };

    // 1. CruxLab pending SZTAB proposal sessions
    if (store.pendingSztabProposal) {
      for (const s of store.pendingSztabProposal.sessions) {
        pushSession({
          id: s.id,
          proposalId: store.pendingSztabProposal.proposalId,
          sport: 'cruxlab',
          trackId: 'wall_climbing',
          date: s.sessionDate,
          durationMin: s.targetDurationMin,
          title: s.title,
          focusLabel: s.focus,
          intensity: `RPE ${s.targetRpe}`,
          specSummary: `${s.targetDurationMin}m · RPE ${s.targetRpe} · Finger ${s.estimatedFingerLoad}`,
          orchestratedBy: 'sztab',
          acceptanceStatus: s.acceptanceStatus || 'pending',
          completed: Boolean(s.completed),
          deepLink: '/cruxlab/dist/index.html#plan',
        });
      }
    }

    // 2. Active CruxLab plan sessions (weeks 1-2)
    if (store.activePlan?.weeks) {
      for (const week of store.activePlan.weeks.slice(0, 2)) {
        for (const s of week.sessions ?? []) {
          const date =
            s.orchestratedMeta?.sessionDate?.slice(0, 10) ||
            (week.startDate ? addDaysIso(week.startDate, s.dayOfWeek) : '');
          if (!date) continue;
          pushSession({
            id: s.id,
            proposalId: s.orchestratedMeta?.proposalId,
            sport: 'cruxlab',
            trackId: 'wall_climbing',
            date,
            durationMin: s.targetDurationMin,
            title: s.title,
            focusLabel: s.focus,
            intensity: `RPE ${s.targetRpe}`,
            specSummary: `${s.targetDurationMin}m · RPE ${s.targetRpe}`,
            orchestratedBy: s.orchestratedMeta?.orchestratedBy,
            acceptanceStatus: s.orchestratedMeta?.orchestratedBy === 'sztab' ? 'accepted' : 'active',
            completed: Boolean(s.completed),
            deepLink: '/cruxlab/dist/index.html#plan',
          });
        }
      }
    }

    // 3. Remote synced sessions from /api/sync/state/{sztab,fieldwork,biegatak}
    for (const s of remoteSessions) {
      pushSession(s);
    }

    // 4. Shared calendar snapshot (Running, Fieldwork with day focus, CruxLab)
    if (sharedCal?.sessions) {
      for (const s of sharedCal.sessions) {
        pushSession(s);
      }
    }

    // 5. Recent/upcoming peer load events if not already present
    for (const ev of crossAppContext?.peerLoad ?? []) {
      const d = (ev.localDate ?? ev.local_date ?? ev.occurredAt ?? ev.occurred_at ?? '').slice(0, 10);
      if (!d) continue;
      const source = ev.sourceApp ?? ev.source_app;
      const sport = source === 'biegatak' ? 'biegatak' : 'fieldwork';
      const id = ev.id || ev.externalEventId || ev.external_event_id || `${sport}-${d}-${ev.modality}`;
      pushSession(
        {
          id,
          sport,
          date: d,
          durationMin: ev.durationMin ?? ev.duration_min ?? 45,
          title: ev.summary || ev.modality,
          focusLabel: ev.modality,
          intensity: ev.rpe ? `RPE ${ev.rpe}` : undefined,
          acceptanceStatus: 'active',
          completed: true,
          deepLink: SPORT_META[sport].deepLink,
        },
        false,
      );
    }

    return map;
  }, [store.pendingSztabProposal, store.activePlan, remoteSessions, crossAppContext]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Cross-App Quick-Review Calendar"
    >
      <div className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <CalendarDays className="h-5 w-5 text-[var(--accent-boulder)]" aria-hidden="true" />
            <div>
              <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                PAWEL-DOS Multi-Sport Calendar
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Running (BiegaTak), Strength/Fingerboard (Fieldwork), and Climbing (CruxLab)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {loadingRemote && (
              <span
                role="status"
                data-testid="calendar-remote-loading"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2.5 py-1 text-xs text-[var(--text-secondary)]"
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>Syncing labs…</span>
              </span>
            )}
            <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-0.5 text-xs">
              {([7, 14] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setHorizonDays(d)}
                  className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
                    horizonDays === d
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {d} Days
                </button>
              ))}
            </div>
            <a
              href="/sztab/dist/index.html"
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent-boulder-border)] bg-[var(--accent-boulder-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--accent-boulder)] hover:opacity-90"
            >
              <span>SZTAB</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close calendar modal"
              className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {days.map((dateIso) => {
            const items = sessionsByDate.get(dateIso) ?? [];
            const isToday = dateIso === todayIso;
            return (
              <div
                key={dateIso}
                className={`rounded-xl border p-3 ${
                  isToday
                    ? 'border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)]/20'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono-telemetry text-xs font-bold text-[var(--text-primary)]">
                      {formatDayHeading(dateIso)}
                    </span>
                    <span className="font-mono-telemetry text-[11px] text-[var(--text-muted)]">
                      {dateIso}
                    </span>
                    {isToday && (
                      <span className="rounded-full bg-[var(--accent-lead)] px-2 py-0.5 text-[10px] font-semibold text-white">
                        Today
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {items.length} session{items.length === 1 ? '' : 's'}
                  </span>
                </div>

                {items.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] italic">Rest / unscheduled day</p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {items.map((item) => {
                      const meta = SPORT_META[item.sport];
                      const Icon = meta.Icon;
                      const isCruxlabPending =
                        item.sport === 'cruxlab' && item.acceptanceStatus === 'pending';

                      return (
                        <div
                          key={item.id}
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 text-xs space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono-telemetry text-[10px] font-semibold ${meta.badgeClass}`}
                              >
                                <Icon className="h-3 w-3" aria-hidden="true" />
                                {meta.label}
                              </span>
                              {item.orchestratedBy === 'sztab' && (
                                <span className="rounded border border-[var(--accent-boulder-border)] bg-[var(--accent-boulder-soft)] px-1.5 py-0.5 font-mono-telemetry text-[10px] font-semibold text-[var(--accent-boulder)]">
                                  SZTAB
                                </span>
                              )}
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono-telemetry text-[10px] font-semibold uppercase ${
                                  item.completed
                                    ? 'bg-emerald-500/15 text-emerald-400'
                                    : item.acceptanceStatus === 'pending'
                                      ? 'bg-amber-500/15 text-amber-400'
                                      : item.acceptanceStatus === 'rejected'
                                        ? 'bg-rose-500/15 text-rose-400'
                                        : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]'
                                }`}
                              >
                                {item.completed
                                  ? 'Completed'
                                  : item.acceptanceStatus === 'rejected'
                                    ? 'Skipped'
                                    : item.acceptanceStatus}
                              </span>
                            </div>

                            {item.sport === 'cruxlab' && onNavigatePlan ? (
                              <button
                                type="button"
                                onClick={() => {
                                  onNavigatePlan();
                                  onClose();
                                }}
                                className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[var(--accent-lead)] hover:underline cursor-pointer"
                              >
                                Open <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                              </button>
                            ) : (
                              <a
                                href={item.deepLink || meta.deepLink}
                                className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[var(--accent-lead)] hover:underline"
                              >
                                Open <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                              </a>
                            )}
                          </div>

                          <div className="font-semibold text-[var(--text-primary)]">
                            {item.title}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                            {item.focusLabel && (
                              <span className="rounded bg-[var(--bg-surface-muted)] px-1.5 py-0.5">
                                {item.focusLabel}
                              </span>
                            )}
                            <span>{item.durationMin} min</span>
                            {item.intensity && <span>· {item.intensity}</span>}
                            {item.specSummary && <span>· {item.specSummary}</span>}
                          </div>

                          {isCruxlabPending && (
                            <div className="flex items-center gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => store.acceptPendingSztabSessions([item.id])}
                                className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-optimal)] px-2 py-1 text-[11px] font-semibold text-white hover:opacity-90 cursor-pointer"
                              >
                                <Check className="h-3 w-3" aria-hidden="true" />
                                Accept
                              </button>
                              <button
                                type="button"
                                onClick={() => store.rejectPendingSztabProposal([item.id])}
                                className="inline-flex items-center gap-1 rounded-md border border-[var(--accent-risk-border)] bg-[var(--accent-risk-soft)] px-2 py-1 text-[11px] font-semibold text-[var(--accent-risk)] hover:opacity-90 cursor-pointer"
                              >
                                <X className="h-3 w-3" aria-hidden="true" />
                                Skip
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
