import { ArrowUpRight, Layers, ShieldCheck } from 'lucide-react';
import { cloudSync } from '../lib/cloudSync';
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
  const meta = cloudSync.getOrchestratedMeta(plan);
  const isSynced = meta?.orchestratedBy === 'sztab';

  return (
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
        href="/sztab/"
        className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent-boulder-border)] bg-[var(--accent-boulder-soft)] px-2.5 py-1 font-mono-telemetry font-semibold text-[var(--accent-boulder)] transition-colors hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-boulder)]"
      >
        <span>Open SZTAB</span>
        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
      </a>
    </aside>
  );
}
