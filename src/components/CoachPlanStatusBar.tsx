import { Bot, Compass, History } from 'lucide-react';
import type { TrainingPlan } from '../types/climbing';

export interface CoachPlanStatusBarProps {
  plan: TrainingPlan | null;
}

export type PlanOriginKind = 'mcp_coach' | 'prior_plan' | 'local';

export function resolvePlanOriginKind(plan: TrainingPlan | null): PlanOriginKind {
  const meta = plan?.orchestratedMeta;
  if (!meta) return 'local';
  if (meta.origin === 'prior_plan') return 'prior_plan';
  if (
    meta.origin === 'coach' ||
    meta.orchestratedBy === 'climbing' ||
    meta.orchestratedBy === 'coach'
  ) {
    return 'mcp_coach';
  }
  return 'local';
}

export function isMcpCoachPlan(plan: TrainingPlan | null): boolean {
  return resolvePlanOriginKind(plan) === 'mcp_coach';
}

export function CoachPlanStatusBar({ plan }: CoachPlanStatusBarProps) {
  if (!plan) return null;

  const kind = resolvePlanOriginKind(plan);
  const meta = plan.orchestratedMeta;

  const badgeConfig =
    kind === 'mcp_coach'
      ? {
          label: 'MCP Coach Plan',
          Icon: Bot,
          badgeClass:
            'border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] text-[var(--accent-lead)]',
        }
      : kind === 'prior_plan'
        ? {
            label: 'Prior Plan',
            Icon: History,
            badgeClass:
              'border-[var(--accent-warning-border)] bg-[var(--accent-warning-soft)] text-[var(--accent-warning)]',
          }
        : {
            label: 'Local Plan',
            Icon: Compass,
            badgeClass:
              'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)]',
          };

  const { label, Icon, badgeClass } = badgeConfig;

  return (
    <div
      data-testid="coach-plan-status-bar"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3.5 py-2 text-xs"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${badgeClass}`}
        >
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          {label}
        </span>
        {meta?.rationale && (
          <span className="text-[var(--text-secondary)] line-clamp-1">{meta.rationale}</span>
        )}
      </div>
      {meta?.syncedAt && (
        <span className="font-mono-telemetry text-[11px] text-[var(--text-muted)]">
          Synced {meta.syncedAt.slice(0, 10)}
        </span>
      )}
    </div>
  );
}

export default CoachPlanStatusBar;
