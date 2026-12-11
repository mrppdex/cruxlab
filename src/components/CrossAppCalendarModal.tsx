import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CalendarDays,
  Check,
  Dumbbell,
  Footprints,
  Mountain,
  X,
} from 'lucide-react';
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

function addDaysIso(baseIso: string, delta: number): string {
  const dt = new Date(`${baseIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return baseIso.slice(0, 10);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

function formatDayHeading(iso: string): string {
  try {
    const dt = new Date(`${iso}T00:00:00Z`);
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

const SPORT_META: Record<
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
    deepLink: '/strength/',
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

export function CrossAppCalendarModal({
  open,
  onClose,
  crossAppContext,
  onNavigatePlan,
}: CrossAppCalendarModalProps) {
  const store = useClimbingStore();
  const [horizonDays, setHorizonDays] = useState<7 | 14>(7);

  const todayIso = new Date().toISOString().slice(0, 10);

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
    const ledger = readSztabAcceptanceLedger();
    const sharedCal = readSharedCalendarSnapshot();

    const pushSession = (s: SharedCalendarSession) => {
      if (!s?.date) return;
      const d = s.date.slice(0, 10);
      if (s.id && seenIds.has(s.id)) return;
      if (s.id) seenIds.add(s.id);
      const ledgerEntry = s.id ? ledger[s.id] : undefined;
      const normalizedStatus = s.acceptanceStatus ?? s.status ?? 'pending';
      const merged: SharedCalendarSession = ledgerEntry
        ? { ...s, acceptanceStatus: ledgerEntry.status, status: ledgerEntry.status }
        : { ...s, acceptanceStatus: normalizedStatus, status: normalizedStatus };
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

    // 2. Shared calendar snapshot (Running, Fieldwork with day focus, CruxLab)
    if (sharedCal?.sessions) {
      for (const s of sharedCal.sessions) {
        pushSession(s);
      }
    }

    // 3. Active CruxLab plan sessions (weeks 1-2)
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

    // 4. Recent/upcoming peer load events if not already present
    for (const ev of crossAppContext?.peerLoad ?? []) {
      const d = (ev.localDate ?? ev.occurredAt ?? '').slice(0, 10);
      if (!d) continue;
      const sport = ev.sourceApp === 'biegatak' ? 'biegatak' : 'fieldwork';
      const id = ev.id || `${sport}-${d}-${ev.modality}`;
      pushSession({
        id,
        sport,
        date: d,
        durationMin: ev.durationMin ?? 45,
        title: ev.summary || ev.modality,
        focusLabel: ev.modality,
        intensity: ev.rpe ? `RPE ${ev.rpe}` : undefined,
        acceptanceStatus: 'active',
        completed: true,
        deepLink: SPORT_META[sport].deepLink,
      });
    }

    return map;
  }, [store.pendingSztabProposal, store.activePlan, crossAppContext]);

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
              href="/sztab/"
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
