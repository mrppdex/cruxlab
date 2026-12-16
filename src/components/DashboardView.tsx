import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CalendarCheck2,
  CheckCircle2,
  Flame,
  Gauge,
  HeartPulse,
  MessageSquare,
  ShieldAlert,
  Sparkles,
  Target,
} from 'lucide-react';
import {
  Legend,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import { ircraToGradeLabel } from '../engine/grades';
import { computeBanisterForecast, computeEwmaAcwrSeries } from '../engine/loadModel';
import { computeGapAnalysis, computePillarScores } from '../engine/profiler';
import { assessYouthAndFemaleSafety, computeReadinessScore } from '../engine/safetyGuardrails';
import { formatBlockTiming, formatBoardBadge } from '../engine/sessionLibrary';
import {
  applyCrossAppToSafety,
  formatLocalIsoDate,
  resolveCrossLabOptions,
  resolvePlannedSessionDate,
  summarizeCrossAppForCruxlab,
} from '../lib/crossAppCoach';
import type {
  ClimbingStoreState,
  CrossAppContextSummary,
  DailyReadiness,
  Discipline,
  PlannedSession,
} from '../types/climbing';
import { CitationBadge } from './CitationBadge';
import { CoachPlanStatusBar, isMcpCoachPlan, resolvePlanOriginKind } from './CoachPlanStatusBar';
import type { AppTabId } from './Layout';
import { TermTooltip } from './TermTooltip';

export interface DashboardViewProps {
  store: ClimbingStoreState;
  onNavigate: (tab: AppTabId) => void;
  crossAppContext?: CrossAppContextSummary | null;
}

type ReadinessZone = 'green' | 'amber' | 'red';

const READINESS_METRICS: {
  key: keyof Omit<DailyReadiness, 'date' | 'score' | 'readinessZone' | 'updatedAt'>;
  label: string;
  lowHint: string;
  highHint: string;
}[] = [
  { key: 'sleepQuality', label: 'Sleep Quality', lowHint: 'Poor', highHint: 'Restorative' },
  { key: 'fingerStiffness', label: 'Finger Freshness', lowHint: 'Stiff / Sore', highHint: 'Zero Stiffness' },
  { key: 'skinCondition', label: 'Skin Condition', lowHint: 'Raw / Split', highHint: 'Thick / Fresh' },
  { key: 'motivation', label: 'Motivation', lowHint: 'Flat', highHint: 'High Drive' },
  { key: 'soreness', label: 'Muscle Freshness', lowHint: 'Very Sore', highHint: 'Fresh' },
];

function getAcwrStatus(acwr: number): {
  label: string;
  colorClass: string;
  barColor: string;
} {
  if (acwr > 1.5) {
    return {
      label: 'Spike Risk (>1.5)',
      colorClass: 'text-[var(--accent-risk)]',
      barColor: 'var(--accent-risk)',
    };
  }
  if (acwr >= 1.3) {
    return {
      label: 'Caution (1.3–1.5)',
      colorClass: 'text-[var(--accent-warning)]',
      barColor: 'var(--accent-warning)',
    };
  }
  if (acwr >= 0.8) {
    return {
      label: 'Sweet Spot (0.8–1.3)',
      colorClass: 'text-[var(--accent-optimal)]',
      barColor: 'var(--accent-optimal)',
    };
  }
  return {
    label: 'Underloading (<0.8)',
    colorClass: 'text-[var(--accent-lead)]',
    barColor: 'var(--accent-lead)',
  };
}

function getDisciplineLabel(discipline: Discipline): string {
  if (discipline === 'boulder') return 'Boulder Only';
  if (discipline === 'lead') return 'Lead Only';
  return 'Boulder + Lead';
}

function getZoneStyles(zone: ReadinessZone): {
  badge: string;
  border: string;
  label: string;
  summary: string;
} {
  if (zone === 'red') {
    return {
      badge: 'bg-[var(--accent-risk-soft)] text-[var(--accent-risk)] border-[var(--accent-risk-border)]',
      border: 'border-[var(--accent-risk-border)]',
      label: 'RED — Easy Recovery Only',
      summary:
        'Your fingers feel stiff or you are pretty tired today. Swap hard climbing for 30 minutes of easy stretching, gentle movement, and rest.',
    };
  }
  if (zone === 'amber') {
    return {
      badge: 'bg-[var(--accent-warning-soft)] text-[var(--accent-warning)] border-[var(--accent-warning-border)]',
      border: 'border-[var(--accent-warning-border)]',
      label: 'AMBER — Lighter Session (-25%)',
      summary:
        'You have a bit of fatigue or mild finger stiffness. Cut your sets by about 25%, keep finger effort at 80% or less, and skip hard full-crimp moves.',
    };
  }
  return {
    badge: 'bg-[var(--accent-optimal-soft)] text-[var(--accent-optimal)] border-[var(--accent-optimal-border)]',
    border: 'border-[var(--accent-optimal-border)]',
    label: 'GREEN — Good to Go',
    summary:
      'You are well-rested and your fingers feel fresh! Follow today’s full plan as written.',
  };
}

export function DashboardView({
  store,
  onNavigate,
  crossAppContext = null,
}: DashboardViewProps) {
  const {
    athlete,
    benchmarks,
    sessionLogs,
    readinessLogs,
    activeGoal,
    activePlan,
    gradeScale,
    logReadiness,
    togglePlannedSessionCompleted,
  } = store;

  const [completionPrompt, setCompletionPrompt] = useState<{
    weekNumber: number;
    sessionId: string;
    durationMin: string;
    rpe: string;
  } | null>(null);

  const latestBenchmark = benchmarks[benchmarks.length - 1];
  const latestReadiness = readinessLogs[readinessLogs.length - 1];
  const hasSessionLogs = sessionLogs.length > 0;
  const hasReadinessLogs = readinessLogs.length > 0;

  const activeDiscipline: Discipline =
    activeGoal.discipline ?? athlete.primaryDiscipline ?? 'combined';
  const disciplineLabel = getDisciplineLabel(activeDiscipline);

  const loadSeries = useMemo(() => computeEwmaAcwrSeries(sessionLogs), [sessionLogs]);
  const latestLoad = loadSeries[loadSeries.length - 1];

  const crossSummary = useMemo(
    () =>
      summarizeCrossAppForCruxlab(
        crossAppContext,
        Date.now(),
        resolveCrossLabOptions(store.crossLabSettings),
      ),
    [crossAppContext, store.crossLabSettings],
  );

  const safety = useMemo(
    () => applyCrossAppToSafety(assessYouthAndFemaleSafety(athlete, loadSeries, latestReadiness), crossSummary),
    [athlete, loadSeries, latestReadiness, crossSummary],
  );

  const banisterSeries = useMemo(() => {
    if (loadSeries.length === 0) return [];
    const dailyLoads = loadSeries.map((pt) => pt.srpe);
    const startDate = loadSeries[0].date;
    return computeBanisterForecast({
      dailyLoads,
      startDate,
    });
  }, [loadSeries]);
  const latestBanister = banisterSeries[banisterSeries.length - 1];

  const targetIrcra = useMemo(() => {
    if (activeDiscipline === 'lead') {
      return activeGoal.targetLeadIrcra ?? athlete.currentLeadIrcra + 2;
    }
    if (activeDiscipline === 'boulder') {
      return activeGoal.targetBoulderIrcra ?? athlete.currentBoulderIrcra + 2;
    }
    return Math.round(
      ((activeGoal.targetBoulderIrcra ?? athlete.currentBoulderIrcra + 2) +
        (activeGoal.targetLeadIrcra ?? athlete.currentLeadIrcra + 2)) /
        2,
    );
  }, [activeDiscipline, activeGoal, athlete]);

  const pillarScores = useMemo(() => {
    if (!latestBenchmark) return [];
    return computePillarScores(athlete, latestBenchmark, targetIrcra, activeDiscipline);
  }, [athlete, latestBenchmark, targetIrcra, activeDiscipline]);

  const gapAnalysis = useMemo(() => {
    if (!latestBenchmark) return null;
    return computeGapAnalysis(athlete, latestBenchmark, targetIrcra, activeDiscipline);
  }, [athlete, latestBenchmark, targetIrcra, activeDiscipline]);

  const radarData = useMemo(() => {
    return pillarScores.map((p) => {
      const pctOfNorm =
        p.targetNormValue > 0 && Number.isFinite(p.athleteValue)
          ? Math.round((p.athleteValue / p.targetNormValue) * 100)
          : 100;
      return {
        ...p,
        athletePct: Math.min(140, Math.max(20, pctOfNorm)),
        normPct: 100,
      };
    });
  }, [pillarScores]);

  // Next planned session: prioritize today's uncompleted session, then first uncompleted
  const nextPlanned = useMemo<{ weekNumber: number; phaseName: string; session: PlannedSession } | null>(() => {
    if (!activePlan) return null;
    const todayIso = formatLocalIsoDate();

    for (const week of activePlan.weeks) {
      const todayUncompleted = week.sessions.find(
        (s) => !s.completed && resolvePlannedSessionDate(week.startDate, s) === todayIso,
      );
      if (todayUncompleted) {
        return {
          weekNumber: week.weekNumber,
          phaseName: week.phaseName,
          session: todayUncompleted,
        };
      }
    }

    for (const week of activePlan.weeks) {
      const uncompleted = week.sessions.find((s) => !s.completed);
      if (uncompleted) {
        return {
          weekNumber: week.weekNumber,
          phaseName: week.phaseName,
          session: uncompleted,
        };
      }
    }

    for (const week of activePlan.weeks) {
      const todaySession = week.sessions.find(
        (s) => resolvePlannedSessionDate(week.startDate, s) === todayIso,
      );
      if (todaySession) {
        return {
          weekNumber: week.weekNumber,
          phaseName: week.phaseName,
          session: todaySession,
        };
      }
    }

    const firstWeek = activePlan.weeks[0];
    const firstSession = firstWeek?.sessions[0];
    if (firstWeek && firstSession) {
      return {
        weekNumber: firstWeek.weekNumber,
        phaseName: firstWeek.phaseName,
        session: firstSession,
      };
    }
    return null;
  }, [activePlan]);

  // Daily readiness interactive form state
  const [readinessDraft, setReadinessDraft] = useState({
    sleepQuality: latestReadiness?.sleepQuality ?? (4 as 1 | 2 | 3 | 4 | 5),
    fingerStiffness: latestReadiness?.fingerStiffness ?? (4 as 1 | 2 | 3 | 4 | 5),
    skinCondition: latestReadiness?.skinCondition ?? (4 as 1 | 2 | 3 | 4 | 5),
    motivation: latestReadiness?.motivation ?? (4 as 1 | 2 | 3 | 4 | 5),
    soreness: latestReadiness?.soreness ?? (4 as 1 | 2 | 3 | 4 | 5),
  });
  const [readinessSavedMsg, setReadinessSavedMsg] = useState(false);

  const previewReadiness = useMemo(
    () =>
      computeReadinessScore({
        date: formatLocalIsoDate(),
        ...readinessDraft,
      }),
    [readinessDraft],
  );

  // One-click Green/Amber/Red auto-regulation override
  const [zoneOverride, setZoneOverride] = useState<ReadinessZone | null>(null);
  const baseZone: ReadinessZone =
    zoneOverride ?? latestReadiness?.readinessZone ?? previewReadiness.readinessZone;
  const activeZone: ReadinessZone =
    !zoneOverride && baseZone === 'green' && crossSummary.recommendedZoneFloor === 'amber'
      ? 'amber'
      : baseZone;
  const zoneStyles = getZoneStyles(activeZone);

  const totalAcwr = latestLoad?.totalAcwr ?? null;
  const fingerAcwr = latestLoad?.fingerAcwr ?? null;
  const totalAcwrMeta = totalAcwr !== null ? getAcwrStatus(totalAcwr) : null;
  const fingerAcwrMeta = fingerAcwr !== null ? getAcwrStatus(fingerAcwr) : null;

  const daysToTarget = useMemo(() => {
    const targetTs = new Date(activeGoal.targetDate).getTime();
    if (!Number.isFinite(targetTs)) return 0;
    const diff = targetTs - Date.now();
    return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
  }, [activeGoal.targetDate]);

  const handleOpenCoach = () => {
    window.location.hash = '#coach';
  };

  const handleSaveReadiness = () => {
    logReadiness({
      date: formatLocalIsoDate(),
      ...readinessDraft,
    });
    setZoneOverride(null);
    setReadinessSavedMsg(true);
    setTimeout(() => setReadinessSavedMsg(false), 2500);
  };

  return (
    <div className="space-y-6">
      <CoachPlanStatusBar plan={store.activePlan} />
      {/* 1. Athlete Telemetry Hero */}
      <section className="telemetry-card telemetry-grid-bg p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] font-mono-telemetry uppercase tracking-wider text-[var(--text-secondary)]">
                <Activity className="h-3.5 w-3.5 text-[var(--accent-lead)]" aria-hidden="true" />
                Command Center
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${
                  safety.epiphysealRiskLevel === 'high'
                    ? 'bg-[var(--accent-risk-soft)] text-[var(--accent-risk)] border-[var(--accent-risk-border)]'
                    : safety.epiphysealRiskLevel === 'moderate'
                      ? 'bg-[var(--accent-warning-soft)] text-[var(--accent-warning)] border-[var(--accent-warning-border)]'
                      : 'bg-[var(--accent-optimal-soft)] text-[var(--accent-optimal)] border-[var(--accent-optimal-border)]'
                }`}
              >
                <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                {safety.isYouth ? (
                  <>
                    {safety.phvStatus.replace('_', '-')} ({safety.maturityOffsetYears >= 0 ? '+' : ''}
                    {safety.maturityOffsetYears.toFixed(1)}y{' '}
                    <TermTooltip termId="phv">PHV</TermTooltip>)
                  </>
                ) : safety.isMasters ? (
                  <>Masters ({athlete.age}y) · Tendon Longevity</>
                ) : (
                  <>Adult ({athlete.age}y) · Load Guardrails</>
                )}
              </span>
              {safety.redsGuardrailActive && (
                <span className="inline-flex items-center rounded-full border border-[var(--accent-optimal-border)] bg-[var(--accent-optimal-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-optimal)]">
                  IOC 2023 <TermTooltip termId="reds" className="mx-1">REDs</TermTooltip> Guardrail Active
                </span>
              )}
              <button
                type="button"
                onClick={handleOpenCoach}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-lead)] transition hover:opacity-90 cursor-pointer"
              >
                <MessageSquare className="h-3 w-3" aria-hidden="true" />
                <span>Ask AI Coach</span>
              </button>
            </div>

            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
              {athlete.name}
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--text-secondary)]">
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${
                  activeDiscipline === 'boulder'
                    ? 'border-[var(--accent-boulder-border)] bg-[var(--accent-boulder-soft)] text-[var(--accent-boulder)]'
                    : activeDiscipline === 'lead'
                      ? 'border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] text-[var(--accent-lead)]'
                      : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                }`}
              >
                {disciplineLabel}
              </span>
              <span>
                {athlete.age} yrs · {athlete.sex === 'female' ? 'Female' : 'Male'} ·{' '}
                {athlete.yearsClimbing} yrs climbing · {athlete.trainingHoursPerWeek} hrs/wk ·{' '}
                {(athlete.preferredTrainingDays?.length ?? 6)} days/wk
              </span>
            </div>
          </div>

          {/* Current vs Target Goal Telemetry */}
          <div
            className={`grid gap-3 ${
              activeDiscipline === 'combined' ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2'
            }`}
          >
            {activeDiscipline !== 'lead' && (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
                <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  Current Boulder
                </div>
                <div className="mt-1 font-mono-telemetry text-xl font-bold text-[var(--accent-boulder)]">
                  {ircraToGradeLabel(athlete.currentBoulderIrcra, gradeScale)}
                </div>
                <div className="text-[11px] font-mono-telemetry text-[var(--text-muted)]">
                  <TermTooltip termId="flash_onsight_rp">Flash</TermTooltip>: {ircraToGradeLabel(athlete.flashBoulderIrcra, gradeScale)}
                </div>
              </div>
            )}

            {activeDiscipline !== 'boulder' && (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
                <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  Current Lead
                </div>
                <div className="mt-1 font-mono-telemetry text-xl font-bold text-[var(--accent-lead)]">
                  {ircraToGradeLabel(athlete.currentLeadIrcra, gradeScale)}
                </div>
                <div className="text-[11px] font-mono-telemetry text-[var(--text-muted)]">
                  <TermTooltip termId="flash_onsight_rp">Onsight</TermTooltip>: {ircraToGradeLabel(athlete.onsightLeadIrcra, gradeScale)}
                </div>
              </div>
            )}

            <div
              className={`${
                activeDiscipline === 'combined' ? 'col-span-2 sm:col-span-1' : ''
              } rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3`}
            >
              <div className="flex items-center justify-between gap-1 text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                <span>Active Goal</span>
                <Target className="h-3.5 w-3.5 text-[var(--accent-optimal)]" aria-hidden="true" />
              </div>
              <div className="mt-1 font-mono-telemetry text-base font-bold text-[var(--text-primary)] truncate">
                {activeGoal.type === 'competition'
                  ? activeGoal.competitionName ?? 'IFSC Comp'
                  : `Target ${ircraToGradeLabel(targetIrcra, gradeScale)}`}
              </div>
              <div className="text-[11px] font-mono-telemetry text-[var(--text-muted)]">
                {daysToTarget}d to {activeGoal.targetDate}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. EWMA ACWR Gauges & Banister Readiness */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Total Load EWMA ACWR */}
        <div className="telemetry-card p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              <Gauge className="h-4 w-4 text-[var(--accent-lead)]" aria-hidden="true" />
              <TermTooltip termId="acwr" showIcon>
                <span>Total EWMA ACWR</span>
              </TermTooltip>
            </div>
            <CitationBadge studyId="williams_2017" compact />
          </div>

          {hasSessionLogs && totalAcwr !== null && totalAcwrMeta ? (
            <>
              <div className="flex items-baseline justify-between">
                <span className={`font-mono-telemetry text-3xl font-bold ${totalAcwrMeta.colorClass}`}>
                  {totalAcwr.toFixed(2)}
                </span>
                <span className={`text-xs font-semibold ${totalAcwrMeta.colorClass}`}>
                  {totalAcwrMeta.label}
                </span>
              </div>

              {/* Gauge bar 0.0 - 2.0 */}
              <div className="space-y-1.5">
                <div className="relative h-2.5 w-full rounded-full bg-[var(--bg-surface-muted)] overflow-hidden">
                  {/* Sweet spot highlight 0.8 - 1.3 => 40% to 65% */}
                  <div
                    className="absolute inset-y-0 bg-[var(--accent-optimal-soft)] border-x border-[var(--accent-optimal-border)]"
                    style={{ left: '40%', width: '25%' }}
                    title="Sweet spot: 0.8 - 1.3"
                  />
                  <div
                    className="absolute inset-y-0 left-0 rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.min(100, Math.max(4, (totalAcwr / 2.0) * 100))}%`,
                      backgroundColor: totalAcwrMeta.barColor,
                    }}
                  />
                </div>
                <div className="flex justify-between text-[10px] font-mono-telemetry text-[var(--text-muted)]">
                  <span>0.0</span>
                  <span>0.8–1.3 Sweet Spot</span>
                  <span>1.5+</span>
                  <span>2.0</span>
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5 text-xs text-[var(--text-secondary)]">
                <span><TermTooltip termId="acute_chronic">Acute (7d)</TermTooltip>: <strong className="font-mono-telemetry text-[var(--text-primary)]">{Math.round(latestLoad?.totalAcute ?? 0)}</strong></span>
                <span><TermTooltip termId="acute_chronic">Chronic (28d)</TermTooltip>: <strong className="font-mono-telemetry text-[var(--text-primary)]">{Math.round(latestLoad?.totalChronic ?? 0)}</strong></span>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div className="flex items-baseline justify-between">
                <span className="font-mono-telemetry text-3xl font-bold text-[var(--text-muted)]">—</span>
                <span className="text-xs font-semibold text-[var(--text-muted)]">Awaiting first session</span>
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                No sessions logged yet — complete your first planned session or log one with AI Coach to track total EWMA load.
              </p>
              <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5 text-xs">
                <button
                  type="button"
                  onClick={handleOpenCoach}
                  className="inline-flex items-center gap-1 font-semibold text-[var(--accent-lead)] hover:underline cursor-pointer"
                >
                  <span>Log with AI Coach</span>
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('analytics')}
                  className="text-[var(--text-secondary)] hover:underline cursor-pointer"
                >
                  Quick Logger
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Finger Load EWMA ACWR */}
        <div className="telemetry-card p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              <Flame className="h-4 w-4 text-[var(--accent-boulder)]" aria-hidden="true" />
              <TermTooltip termId="fli" showIcon>
                <span>Finger EWMA ACWR</span>
              </TermTooltip>
            </div>
            <CitationBadge studyId="foster_2001" compact />
          </div>

          {hasSessionLogs && fingerAcwr !== null && fingerAcwrMeta ? (
            <>
              <div className="flex items-baseline justify-between">
                <span className={`font-mono-telemetry text-3xl font-bold ${fingerAcwrMeta.colorClass}`}>
                  {fingerAcwr.toFixed(2)}
                </span>
                <span className={`text-xs font-semibold ${fingerAcwrMeta.colorClass}`}>
                  {fingerAcwrMeta.label}
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="relative h-2.5 w-full rounded-full bg-[var(--bg-surface-muted)] overflow-hidden">
                  <div
                    className="absolute inset-y-0 bg-[var(--accent-optimal-soft)] border-x border-[var(--accent-optimal-border)]"
                    style={{ left: '40%', width: '25%' }}
                  />
                  <div
                    className="absolute inset-y-0 left-0 rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.min(100, Math.max(4, (fingerAcwr / 2.0) * 100))}%`,
                      backgroundColor: fingerAcwrMeta.barColor,
                    }}
                  />
                </div>
                <div className="flex justify-between text-[10px] font-mono-telemetry text-[var(--text-muted)]">
                  <span>0.0</span>
                  <span>0.8–1.3 Sweet Spot</span>
                  <span>1.5+</span>
                  <span>2.0</span>
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5 text-xs text-[var(--text-secondary)]">
                <span><TermTooltip termId="acute_chronic">Finger Acute</TermTooltip>: <strong className="font-mono-telemetry text-[var(--text-primary)]">{Math.round(latestLoad?.fingerAcute ?? 0)}</strong></span>
                <span><TermTooltip termId="acute_chronic">Chronic</TermTooltip>: <strong className="font-mono-telemetry text-[var(--text-primary)]">{Math.round(latestLoad?.fingerChronic ?? 0)}</strong></span>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div className="flex items-baseline justify-between">
                <span className="font-mono-telemetry text-3xl font-bold text-[var(--text-muted)]">—</span>
                <span className="text-xs font-semibold text-[var(--text-muted)]">No finger load yet</span>
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Finger Load Index tracks crimp &amp; edge-depth stress separately from total session fatigue once you log your first climb.
              </p>
              <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5 text-xs text-[var(--text-muted)]">
                <span>Acute: —</span>
                <span>Chronic: —</span>
              </div>
            </div>
          )}
        </div>

        {/* Banister Readiness & Performance */}
        <div className="telemetry-card p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              <HeartPulse className="h-4 w-4 text-[var(--accent-optimal)]" aria-hidden="true" />
              <TermTooltip termId="banister" showIcon>
                <span>Banister Readiness</span>
              </TermTooltip>
            </div>
            <CitationBadge studyId="banister_1975" compact />
          </div>

          <div className="flex items-baseline justify-between">
            <span className="font-mono-telemetry text-3xl font-bold text-[var(--text-primary)]">
              {hasReadinessLogs && latestReadiness ? (
                <>
                  {latestReadiness.score}
                  <span className="text-sm font-normal text-[var(--text-muted)]">/100</span>
                </>
              ) : (
                <span className="text-[var(--text-muted)]">—</span>
              )}
            </span>
            <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase ${zoneStyles.badge}`}>
              {hasReadinessLogs ? `${activeZone} zone` : 'Pending check-in'}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-1">
            <div className="rounded-lg bg-[var(--bg-surface-muted)] px-2.5 py-2">
              <div className="text-[10px] uppercase text-[var(--text-muted)]">
                <TermTooltip termId="ctl">Fitness</TermTooltip>
              </div>
              <div className="font-mono-telemetry text-sm font-bold text-[var(--accent-lead)]">
                {latestBanister ? latestBanister.fitness.toFixed(1) : '—'}
              </div>
            </div>
            <div className="rounded-lg bg-[var(--bg-surface-muted)] px-2.5 py-2">
              <div className="text-[10px] uppercase text-[var(--text-muted)]">
                <TermTooltip termId="atl">Fatigue</TermTooltip>
              </div>
              <div className="font-mono-telemetry text-sm font-bold text-[var(--accent-warning)]">
                {latestBanister ? latestBanister.fatigue.toFixed(1) : '—'}
              </div>
            </div>
            <div className="rounded-lg bg-[var(--bg-surface-muted)] px-2.5 py-2">
              <div className="text-[10px] uppercase text-[var(--text-muted)]">
                <TermTooltip termId="perf_index">Perf Index</TermTooltip>
              </div>
              <div className="font-mono-telemetry text-sm font-bold text-[var(--accent-optimal)]">
                {latestBanister ? latestBanister.performance.toFixed(1) : '—'}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5 text-xs text-[var(--text-secondary)]">
            <span>
              {hasReadinessLogs && latestReadiness
                ? `Last check-in: ${latestReadiness.date}`
                : 'Log daily readiness below to personalize today'}
            </span>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="inline-flex items-center gap-1 font-semibold text-[var(--accent-lead)] hover:underline cursor-pointer"
            >
              <span>Load Curves</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>

      {/* 3. Today's Session + Daily Readiness Auto-Regulation */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Today's Session Card */}
        <div className={`telemetry-card lg:col-span-7 p-5 sm:p-6 space-y-4 border ${zoneStyles.border}`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono-telemetry uppercase tracking-wider text-[var(--text-muted)]">
                <CalendarCheck2 className="h-4 w-4 text-[var(--accent-lead)]" aria-hidden="true" />
                <span>
                  {nextPlanned
                    ? `Week ${nextPlanned.weekNumber} · ${nextPlanned.phaseName}`
                    : "Today's Session"}
                </span>
                {(isMcpCoachPlan(activePlan) ||
                  nextPlanned?.session.orchestratedMeta?.origin === 'coach' ||
                  nextPlanned?.session.orchestratedMeta?.orchestratedBy === 'climbing' ||
                  nextPlanned?.session.orchestratedMeta?.orchestratedBy === 'coach') && (
                  <span className="rounded-full border border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--accent-lead)]">
                    MCP Coach
                  </span>
                )}
                {resolvePlanOriginKind(activePlan) === 'prior_plan' && (
                  <span className="rounded-full border border-[var(--accent-warning-border)] bg-[var(--accent-warning-soft)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--accent-warning)]">
                    Prior Plan
                  </span>
                )}
                {nextPlanned?.session.orchestratedMeta?.sessionDate && (
                  <span className="text-[11px] text-[var(--text-secondary)]">
                    · {nextPlanned.session.orchestratedMeta.sessionDate}
                  </span>
                )}
              </div>
              <h2 className="mt-1 font-display text-xl font-bold">
                {nextPlanned ? nextPlanned.session.title : 'No Active Training Plan'}
              </h2>
              {nextPlanned && (
                <p className="text-sm text-[var(--text-secondary)] mt-0.5">
                  {nextPlanned.session.focus}
                </p>
              )}
            </div>

            {/* One-Click Green/Amber/Red Auto-Regulation */}
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] text-right">
                <TermTooltip termId="auto_regulation" showIcon>Auto-Regulation Mode</TermTooltip>
              </div>
              <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-0.5">
                {(['green', 'amber', 'red'] as ReadinessZone[]).map((z) => {
                  const selected = activeZone === z;
                  return (
                    <button
                      key={z}
                      type="button"
                      onClick={() => setZoneOverride(z)}
                      aria-pressed={selected}
                      className={`rounded-md px-2.5 py-1 text-xs font-semibold uppercase transition-colors cursor-pointer ${
                        selected
                          ? z === 'green'
                            ? 'bg-[var(--accent-optimal)] text-white'
                            : z === 'amber'
                              ? 'bg-[var(--accent-warning)] text-white'
                              : 'bg-[var(--accent-risk)] text-white'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {z}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Auto-regulation callout */}
          <div className={`rounded-xl border p-3.5 text-xs leading-relaxed ${zoneStyles.badge}`}>
            <div className="font-semibold uppercase tracking-wider mb-0.5">{zoneStyles.label}</div>
            <p className="text-[var(--text-primary)]">{zoneStyles.summary}</p>
          </div>

          {nextPlanned ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-lg bg-[var(--bg-surface-muted)] px-3 py-2">
                  <div className="text-[10px] uppercase text-[var(--text-muted)]">Duration</div>
                  <div className="font-mono-telemetry text-sm font-bold">
                    {activeZone === 'red'
                      ? '30 min'
                      : activeZone === 'amber'
                        ? `${Math.round(nextPlanned.session.targetDurationMin * 0.75)} min`
                        : `${nextPlanned.session.targetDurationMin} min`}
                  </div>
                </div>
                <div className="rounded-lg bg-[var(--bg-surface-muted)] px-3 py-2">
                  <div className="text-[10px] uppercase text-[var(--text-muted)]">
                    <TermTooltip termId="rpe">Target RPE</TermTooltip>
                  </div>
                  <div className="font-mono-telemetry text-sm font-bold">
                    {activeZone === 'red'
                      ? '3 / 10'
                      : activeZone === 'amber'
                        ? `${Math.max(4, nextPlanned.session.targetRpe - 1.5).toFixed(1)} / 10`
                        : `${nextPlanned.session.targetRpe} / 10`}
                  </div>
                </div>
                <div className="rounded-lg bg-[var(--bg-surface-muted)] px-3 py-2">
                  <div className="text-[10px] uppercase text-[var(--text-muted)]">
                    <TermTooltip termId="srpe">Est. sRPE</TermTooltip>
                  </div>
                  <div className="font-mono-telemetry text-sm font-bold">
                    {activeZone === 'red'
                      ? 90
                      : activeZone === 'amber'
                        ? Math.round(nextPlanned.session.estimatedSrpe * 0.65)
                        : nextPlanned.session.estimatedSrpe}
                  </div>
                </div>
                <div className="rounded-lg bg-[var(--bg-surface-muted)] px-3 py-2">
                  <div className="text-[10px] uppercase text-[var(--text-muted)]">
                    <TermTooltip termId="fli">Finger Load</TermTooltip>
                  </div>
                  <div className="font-mono-telemetry text-sm font-bold">
                    {activeZone === 'red'
                      ? 0
                      : activeZone === 'amber'
                        ? Math.round(nextPlanned.session.estimatedFingerLoad * 0.6)
                        : nextPlanned.session.estimatedFingerLoad}
                  </div>
                </div>
              </div>

              {/* Session Blocks */}
              {activeZone === 'red' ? (
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 text-sm text-[var(--text-secondary)]">
                  <strong className="text-[var(--text-primary)]">Today’s Easy Recovery Plan:</strong>{' '}
                  15 min of shoulder, hip, and back stretching + 15 min easy walk or light spin +
                  gentle forearm massage. Skip hangboarding and hard bouldering today.
                </div>
              ) : nextPlanned.session.blocks.length === 0 ? (
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-4 py-3 space-y-2">
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    {nextPlanned.session.focus || nextPlanned.session.title}
                  </div>
                  {(nextPlanned.session.orchestratedMeta?.rationale ||
                    activePlan?.orchestratedMeta?.rationale) && (
                    <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                      {nextPlanned.session.orchestratedMeta?.rationale ??
                        activePlan?.orchestratedMeta?.rationale}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-3 text-xs font-mono-telemetry text-[var(--text-muted)]">
                    <span>Duration: {nextPlanned.session.targetDurationMin} min</span>
                    <span>Target RPE: {nextPlanned.session.targetRpe} / 10</span>
                  </div>
                </div>
              ) : (
                <ul className="space-y-2">
                  {nextPlanned.session.blocks.map((block) => {
                    const adjustedSets =
                      activeZone === 'amber' ? Math.max(1, Math.round(block.sets * 0.75)) : block.sets;
                    const adjustedMvc =
                      activeZone === 'amber' && block.intensityPctMvc
                        ? Math.min(80, block.intensityPctMvc)
                        : block.intensityPctMvc;

                    return (
                      <li
                        key={block.id}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 py-2.5 flex flex-col gap-1.5"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                          <div>
                            <div className="text-sm font-semibold text-[var(--text-primary)]">
                              {block.name}
                            </div>
                            <div className="text-xs text-[var(--text-secondary)]">
                              {formatBlockTiming(block, adjustedSets)}
                              {adjustedMvc ? (
                                <>
                                  {' '}· {adjustedMvc}
                                  <TermTooltip termId="mvc">% MVC</TermTooltip>
                                </>
                              ) : (
                                ''
                              )}
                              {block.edgeMm ? ` · ${block.edgeMm}mm` : ''}
                              {block.boardType ? ` · ${formatBoardBadge(block.boardType, block.boardAngleDeg, block.boardAngleFixed)}` : ''}
                              {block.targetGradeRange ? ` · ${block.targetGradeRange}` : ''}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {block.studyIds.slice(0, 1).map((id) => (
                              <CitationBadge key={id} studyId={id} compact />
                            ))}
                          </div>
                        </div>
                        <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                          {block.instructions}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}

              {nextPlanned.session.safetyNotes.length > 0 && (
                <div className="flex items-start gap-2 rounded-xl bg-[var(--bg-surface-muted)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--accent-warning)] mt-0.5" aria-hidden="true" />
                  <span>{nextPlanned.session.safetyNotes[0]}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                {completionPrompt &&
                completionPrompt.weekNumber === nextPlanned.weekNumber &&
                completionPrompt.sessionId === nextPlanned.session.id ? (
                  <form
                    className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 py-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const actualDurationMin = Number(completionPrompt.durationMin);
                      const actualRpe = Number(completionPrompt.rpe);
                      togglePlannedSessionCompleted(
                        nextPlanned.weekNumber,
                        nextPlanned.session.id,
                        undefined,
                        {
                          ...(Number.isFinite(actualDurationMin) && actualDurationMin >= 1
                            ? { actualDurationMin }
                            : {}),
                          ...(Number.isFinite(actualRpe) && actualRpe >= 1 && actualRpe <= 10
                            ? { actualRpe, rpeSource: 'athlete' }
                            : {}),
                        },
                      );
                      setCompletionPrompt(null);
                    }}
                  >
                    <label className="flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                      <span>Min</span>
                      <input
                        type="number"
                        min={1}
                        max={600}
                        value={completionPrompt.durationMin}
                        onChange={(e) =>
                          setCompletionPrompt((p) => (p ? { ...p, durationMin: e.target.value } : p))
                        }
                        className="w-16 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-xs font-mono-telemetry text-[var(--text-primary)]"
                      />
                    </label>
                    <label className="flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                      <span>RPE</span>
                      <input
                        type="number"
                        min={1}
                        max={10}
                        step={0.5}
                        value={completionPrompt.rpe}
                        onChange={(e) =>
                          setCompletionPrompt((p) => (p ? { ...p, rpe: e.target.value } : p))
                        }
                        className="w-16 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-xs font-mono-telemetry text-[var(--text-primary)]"
                      />
                    </label>
                    <button
                      type="submit"
                      className="rounded-lg bg-[var(--accent-optimal)] px-2.5 py-1 text-xs font-semibold text-white cursor-pointer"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompletionPrompt(null)}
                      className="rounded-lg px-2 py-1 text-xs text-[var(--text-muted)] hover:underline cursor-pointer"
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (nextPlanned.session.completed) {
                        togglePlannedSessionCompleted(nextPlanned.weekNumber, nextPlanned.session.id);
                      } else {
                        setCompletionPrompt({
                          weekNumber: nextPlanned.weekNumber,
                          sessionId: nextPlanned.session.id,
                          durationMin: String(nextPlanned.session.targetDurationMin ?? 60),
                          rpe: String(nextPlanned.session.targetRpe ?? 7),
                        });
                      }
                    }}
                    className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                      nextPlanned.session.completed
                        ? 'bg-[var(--accent-optimal)] text-white'
                        : 'bg-[var(--accent-primary)] text-[var(--text-inverse)] hover:opacity-90'
                    }`}
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {nextPlanned.session.completed ? 'Completed' : 'Mark Session Completed'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onNavigate('plan')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-lead)] hover:underline cursor-pointer"
                >
                  <span>Open Full Plan Studio</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </>
          ) : (
            <div className="py-6 text-center space-y-3">
              <p className="text-sm text-[var(--text-secondary)]">
                Generate a periodized macrocycle in Plan Studio to populate daily sessions.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('plan')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-lead)] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                <span>Go to Plan Studio</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {/* Daily Readiness Check-In */}
        <div className="telemetry-card lg:col-span-5 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold">
                Daily <TermTooltip termId="readiness_score" showIcon>Readiness</TermTooltip> Check-In
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                1 = worst / severe stiffness · 5 = optimal / fresh
              </p>
            </div>
            <div className="text-right">
              <div className="font-mono-telemetry text-xl font-bold text-[var(--text-primary)]">
                {previewReadiness.score}
                <span className="text-xs font-normal text-[var(--text-muted)]">/100</span>
              </div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {previewReadiness.readinessZone}
              </div>
            </div>
          </div>

          <div className="space-y-3">
            {READINESS_METRICS.map((metric) => {
              const value = readinessDraft[metric.key];
              return (
                <div key={metric.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--text-primary)]">{metric.label}</span>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {metric.lowHint} → {metric.highHint}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5" role="group" aria-label={metric.label}>
                    {([1, 2, 3, 4, 5] as const).map((rating) => {
                      const active = value === rating;
                      return (
                        <button
                          key={rating}
                          type="button"
                          onClick={() =>
                            setReadinessDraft((prev) => ({ ...prev, [metric.key]: rating }))
                          }
                          aria-pressed={active}
                          className={`rounded-lg border py-1.5 font-mono-telemetry text-xs font-semibold transition-colors cursor-pointer ${
                            active
                              ? 'border-[var(--accent-lead)] bg-[var(--accent-lead)] text-white'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                          }`}
                        >
                          {rating}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={handleSaveReadiness}
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent-lead)] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 transition-opacity cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Log Readiness &amp; Update Zone</span>
            </button>
            {readinessSavedMsg && (
              <span className="text-xs font-semibold text-[var(--accent-optimal)]">
                Saved!
              </span>
            )}
          </div>
        </div>
      </section>

      {/* 4. 6-Pillar Radar Chart vs Target Grade Norms + Limiters */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="telemetry-card lg:col-span-7 p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold">
                <TermTooltip termId="six_pillars" showIcon>6-Pillar Profile</TermTooltip> vs. Target Norm ({ircraToGradeLabel(targetIrcra, gradeScale)})
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Normalized to 100% of empirical {athlete.sex}{' '}
                {safety.isYouth ? 'youth' : safety.isMasters ? 'masters' : 'adult'}{' '}
                {activeDiscipline === 'combined' ? 'combined' : activeDiscipline} benchmark at target{' '}
                <TermTooltip termId="ircra">IRCRA</TermTooltip> {targetIrcra}
              </p>
            </div>
            <CitationBadge studyId="draper_2015" compact />
          </div>

          {radarData.length > 0 ? (
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart cx="50%" cy="50%" outerRadius="72%" data={radarData}>
                  <PolarGrid stroke="var(--chart-grid)" />
                  <PolarAngleAxis
                    dataKey="label"
                    tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
                  />
                  <PolarRadiusAxis
                    angle={30}
                    domain={[0, 140]}
                    tick={{ fill: 'var(--chart-axis)', fontSize: 10 }}
                  />
                  <Radar
                    name="Target Norm (100%)"
                    dataKey="normPct"
                    stroke="var(--text-muted)"
                    strokeDasharray="4 4"
                    fill="var(--text-muted)"
                    fillOpacity={0.08}
                  />
                  <Radar
                    name={athlete.name}
                    dataKey="athletePct"
                    stroke="var(--accent-lead)"
                    strokeWidth={2.5}
                    fill="var(--accent-lead)"
                    fillOpacity={0.22}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-strong)',
                      borderRadius: '0.75rem',
                      fontSize: '12px',
                    }}
                    formatter={(_value, _name, item) => {
                      const payload = item?.payload as (typeof radarData)[number] | undefined;
                      if (!payload) return ['', ''];
                      return [
                        `${payload.athleteValue.toFixed(1)} vs ${payload.targetNormValue.toFixed(1)} ${payload.unit} (${payload.athletePct}% of norm, P${Math.round(payload.percentile)})`,
                        payload.label,
                      ];
                    }}
                  />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-5 py-10 text-center space-y-3">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Add a benchmark in Profile &amp; Safety to unlock pillar radar
              </p>
              <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
                Log your 7s max hang, pull-up strength, and mobility scores to compare your 6 climbing pillars against {disciplineLabel.toLowerCase()} target-grade norms.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('profile')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-lead)] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 transition-opacity cursor-pointer"
              >
                <span>Add Benchmark in Profile &amp; Safety</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {/* Limiter & ROI Diagnostics */}
        <div className="telemetry-card lg:col-span-5 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold">
                <TermTooltip termId="roi_limiter" showIcon>Priority Limiters &amp; ROI</TermTooltip>
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Multivariate regression sensitivity vs. current {activeDiscipline === 'combined' ? 'grades' : `${activeDiscipline} grade`}
              </p>
            </div>
            <CitationBadge studyId="balas_2012" compact />
          </div>

          {gapAnalysis ? (
            <div className="space-y-3">
              <div
                className={`grid gap-2.5 ${
                  activeDiscipline === 'combined' ? 'grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {activeDiscipline !== 'lead' && (
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
                    <div className="text-[10px] uppercase text-[var(--text-muted)]">
                      Model Predicted Boulder
                    </div>
                    <div className="font-mono-telemetry text-lg font-bold text-[var(--accent-boulder)]">
                      {ircraToGradeLabel(gapAnalysis.predictedBoulderIrcra, gradeScale)}
                    </div>
                  </div>
                )}
                {activeDiscipline !== 'boulder' && (
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
                    <div className="text-[10px] uppercase text-[var(--text-muted)]">
                      Model Predicted Lead
                    </div>
                    <div className="font-mono-telemetry text-lg font-bold text-[var(--accent-lead)]">
                      {ircraToGradeLabel(gapAnalysis.predictedLeadIrcra, gradeScale)}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                {gapAnalysis.limiters.slice(0, 3).map((limiter, idx) => (
                  <div
                    key={limiter.pillar}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--text-primary)]">
                        #{idx + 1} {limiter.pillar}
                      </span>
                      <span className="font-mono-telemetry text-[11px] font-semibold text-[var(--accent-optimal)]">
                        +{limiter.roiGradeGainPer10Pct.toFixed(2)} IRCRA / +10%
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      {limiter.recommendation}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-4 py-8 text-center space-y-2.5">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                No benchmark recorded yet
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Record a baseline test in Profile &amp; Safety or ask AI Coach to estimate starting numbers to rank your highest-ROI limiters.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('profile')}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                >
                  <span>Profile &amp; Safety</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenCoach}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-lead)] hover:opacity-90 cursor-pointer"
                >
                  <span>Ask AI Coach</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

export default DashboardView;
