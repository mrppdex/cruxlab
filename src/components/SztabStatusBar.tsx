import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Check, Layers, ShieldCheck, X } from 'lucide-react';
import { cloudSync } from '../lib/cloudSync';
import { useClimbingStore } from '../store/useClimbingStore';
import type { SztabPriorityTier, TrainingPlan } from '../types/climbing';

interface SztabStatusBarProps {
  plan: TrainingPlan | null;
}

const TIER_LABELS: Record<SztabPriorityTier, string> = {
  primary_peak: 'Primary Peak',
  secondary_build: 'Secondary Build',
  maintenance: 'Maintenance',
  excluded: 'Excluded',
};

function formatSyncedAt(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function SztabStatusBar({ plan }: SztabStatusBarProps) {
  const store = useClimbingStore();
  const { pendingSztabProposal, acceptPendingSztabSessions, rejectPendingSztabProposal } = store;
  const meta = cloudSync.getOrchestratedMeta(plan);
  const isSynced = meta?.orchestratedBy === 'sztab';

  const pendingSessions = useMemo(
    () =>
      (pendingSztabProposal?.sessions ?? []).filter(
        (s) => !s.acceptanceStatus || s.acceptanceStatus === 'pending',
      ),
    [pendingSztabProposal],
  );

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    setSelectedIds(new Set(pendingSessions.map((s) => s.id)));
  }, [pendingSztabProposal?.proposalId, pendingSessions.length]);

  const toggleId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="space-y-3">
      <aside
        aria-label="SZTAB multi-sport orchestration status"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--accent-boulder-border)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs shadow-sm"
      >
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono-telemetry font-semibold ${
              isSynced
                ? 'border-[var(--accent-optimal-border)] bg-[var(--accent-optimal-soft)] text-[var(--accent-optimal)]'
                : 'border-[var(--accent-boulder-border)] bg-[var(--accent-boulder-soft)] text-[var(--accent-boulder)]'
            }`}
          >
            {isSynced ? (
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{isSynced ? 'Synced with SZTAB' : 'SZTAB Multi-Sport Staff'}</span>
          </span>

          {isSynced && meta.priorityTier && (
            <span className="inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2 py-0.5 font-mono-telemetry text-[11px] text-[var(--text-primary)]">
              {TIER_LABELS[meta.priorityTier] ?? meta.priorityTier}
            </span>
          )}

          {isSynced && meta.syncedAt && (
            <span className="font-mono-telemetry text-[11px] text-[var(--text-secondary)]">
              Updated {formatSyncedAt(meta.syncedAt)}
            </span>
          )}

          {isSynced && meta.rationale ? (
            <span className="truncate max-w-xl text-[var(--text-secondary)]" title={meta.rationale}>
              {meta.rationale}
            </span>
          ) : !isSynced ? (
            <span className="text-[var(--text-secondary)]">
              Coordinate climbing, running, and strength microcycles in SZTAB.
            </span>
          ) : null}
        </div>

        <a
          href="/sztab/dist/index.html"
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent-boulder-border)] bg-[var(--accent-boulder-soft)] px-2.5 py-1 font-mono-telemetry font-semibold text-[var(--accent-boulder)] transition-colors hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-boulder)]"
        >
          <span>Open SZTAB</span>
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </aside>

      {pendingSztabProposal && pendingSessions.length > 0 && (
        <section
          aria-label="Pending SZTAB Plan Inbox"
          className="rounded-xl border border-[var(--accent-warning-border)] bg-[var(--bg-surface)] p-4 shadow-sm space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center rounded-full border border-[var(--accent-warning-border)] bg-[var(--accent-warning-soft)] px-2 py-0.5 font-mono-telemetry text-[11px] font-semibold text-[var(--accent-warning)]">
                  Pending SZTAB Plan
                </span>
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Week of {pendingSztabProposal.weekStartDate} ({pendingSessions.length} session{pendingSessions.length === 1 ? '' : 's'})
                </span>
              </div>
              {pendingSztabProposal.rationale && (
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  {pendingSztabProposal.rationale}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => acceptPendingSztabSessions()}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-optimal)] px-2.5 py-1.5 text-xs font-semibold text-white hover:opacity-90 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Accept All</span>
              </button>
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={() => acceptPendingSztabSessions(Array.from(selectedIds))}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent-boulder-border)] bg-[var(--accent-boulder-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--accent-boulder)] hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Accept Selected ({selectedIds.size})</span>
              </button>
              <button
                type="button"
                onClick={() => rejectPendingSztabProposal()}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent-risk-border)] bg-[var(--accent-risk-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--accent-risk)] hover:opacity-90 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reject All</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
            {pendingSessions.map((session) => {
              const checked = selectedIds.has(session.id);
              return (
                <label
                  key={session.id}
                  className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-xs transition-colors cursor-pointer ${
                    checked
                      ? 'border-[var(--accent-boulder-border)] bg-[var(--accent-boulder-soft)]/40'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleId(session.id)}
                    className="mt-0.5 h-4 w-4 rounded accent-[var(--accent-boulder)]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-telemetry text-[11px] font-semibold text-[var(--text-secondary)]">
                        {session.sessionDate} · {session.dayLabel}
                      </span>
                      <span className="font-mono-telemetry text-[10px] text-[var(--text-muted)]">
                        {session.targetDurationMin}m · RPE {session.targetRpe}
                      </span>
                    </div>
                    <div className="font-semibold text-[var(--text-primary)] truncate">
                      {session.title}
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)] line-clamp-2">
                      {session.focus}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
