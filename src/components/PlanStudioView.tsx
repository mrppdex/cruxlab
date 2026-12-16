import { useEffect, useId, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Circle,
  Download,
  Flame,
  Plus,
  Printer,
  ShieldAlert,
  Sparkles,
  Target,
  Trash2,
  Trophy,
} from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useClimbingStore } from '../store/useClimbingStore';
import { formatBoulderAndLead } from '../engine/grades';
import { formatBlockTiming, formatBoardBadge } from '../engine/sessionLibrary';
import {
  addDaysIsoStr,
  formatLocalIsoDate,
  resolvePlannedSessionDate,
} from '../lib/crossAppCoach';
import { CitationBadge } from './CitationBadge';
import { CoachPlanStatusBar, isMcpCoachPlan, resolvePlanOriginKind } from './CoachPlanStatusBar';
import { TermTooltip } from './TermTooltip';
import type {
  ClimbingBoardType,
  Discipline,
  MacrocyclePhase,
  PeriodizationModel,
  PhaseType,
  PlannedSession,
  TrainingGoal,
} from '../types/climbing';

const PHASE_COLORS: Record<PhaseType, { bg: string; border: string; text: string }> = {
  anatomical_adaptation: {
    bg: 'var(--accent-optimal-soft)',
    border: 'var(--accent-optimal-border)',
    text: 'var(--accent-optimal)',
  },
  max_strength: {
    bg: 'var(--accent-boulder-soft)',
    border: 'var(--accent-boulder-border)',
    text: 'var(--accent-boulder)',
  },
  power_rfd: {
    bg: 'var(--accent-risk-soft)',
    border: 'var(--accent-risk-border)',
    text: 'var(--accent-risk)',
  },
  strength_endurance: {
    bg: 'var(--accent-lead-soft)',
    border: 'var(--accent-lead-border)',
    text: 'var(--accent-lead)',
  },
  peaking_taper: {
    bg: 'var(--accent-warning-soft)',
    border: 'var(--accent-warning-border)',
    text: 'var(--accent-warning)',
  },
  competition: {
    bg: 'var(--accent-primary-soft)',
    border: 'var(--border-strong)',
    text: 'var(--text-primary)',
  },
};

const WEEKDAY_OPTIONS = [
  { index: 0, short: 'Mon' },
  { index: 1, short: 'Tue' },
  { index: 2, short: 'Wed' },
  { index: 3, short: 'Thu' },
  { index: 4, short: 'Fri' },
  { index: 5, short: 'Sat' },
  { index: 6, short: 'Sun' },
] as const;

const DEFAULT_TRAINING_DAYS = [0, 1, 2, 3, 4, 5];

function formatGripLabel(grip?: string): string {
  if (!grip) return '';
  return grip.replace('_', ' ');
}

function formatDisciplineLabel(discipline: Discipline): string {
  if (discipline === 'boulder') return 'Boulder Only';
  if (discipline === 'lead') return 'Lead Only';
  return 'Boulder + Lead';
}

function getSessionDisciplineClass(discipline: PlannedSession['discipline']): string {
  if (discipline === 'boulder') {
    return 'border border-[var(--accent-boulder-border)] bg-[var(--accent-boulder-soft)] text-[var(--accent-boulder)]';
  }
  if (discipline === 'lead') {
    return 'border border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] text-[var(--accent-lead)]';
  }
  if (discipline === 'strength') {
    return 'border border-[var(--accent-optimal-border)] bg-[var(--accent-optimal-soft)] text-[var(--accent-optimal)]';
  }
  if (discipline === 'competition') {
    return 'border border-[var(--accent-warning-border)] bg-[var(--accent-warning-soft)] text-[var(--accent-warning)]';
  }
  return 'border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]';
}

export function PlanStudioView() {
  const {
    athlete,
    gradeScale,
    activeGoal,
    activePlan,
    updateAthlete,
    updateGoal,
    regeneratePlan,
    syncPreferredTrainingDays,
    togglePlannedSessionCompleted,
  } = useClimbingStore();

  const [completionPrompt, setCompletionPrompt] = useState<{
    weekNumber: number;
    sessionId: string;
    durationMin: string;
    rpe: string;
  } | null>(null);

  const isYouth = athlete.age < 19;
  const isMasters = athlete.age >= 35;

  const formId = useId();
  const goalHeadingId = useId();

  const [goalType, setGoalType] = useState<TrainingGoal['type']>(activeGoal.type);
  const [discipline, setDiscipline] = useState<Discipline>(
    activeGoal.discipline ?? athlete.primaryDiscipline ?? 'combined'
  );
  const [targetBoulderIrcra, setTargetBoulderIrcra] = useState<number>(
    activeGoal.targetBoulderIrcra ?? Math.min(30, athlete.currentBoulderIrcra + 1)
  );
  const [targetLeadIrcra, setTargetLeadIrcra] = useState<number>(
    activeGoal.targetLeadIrcra ?? Math.min(30, athlete.currentLeadIrcra + 1)
  );
  const [competitionName, setCompetitionName] = useState<string>(
    activeGoal.competitionName ??
      (isYouth
        ? 'National Youth Championship'
        : isMasters
          ? 'Masters Open Championship'
          : 'National Open Championship')
  );
  const [competitionLevel, setCompetitionLevel] = useState<
    NonNullable<TrainingGoal['competitionLevel']>
  >(activeGoal.competitionLevel ?? 'national');
  const [targetDate, setTargetDate] = useState<string>(activeGoal.targetDate);
  const [weeksAvailable, setWeeksAvailable] = useState<number>(activeGoal.weeksAvailable);
  const [selectedDays, setSelectedDays] = useState<number[]>(() => {
    const initial =
      activeGoal.preferredTrainingDays ?? athlete.preferredTrainingDays ?? DEFAULT_TRAINING_DAYS;
    return [...initial].sort((a, b) => a - b);
  });
  const [syncWithProfile, setSyncWithProfile] = useState<boolean>(true);
  const [preferredModel, setPreferredModel] = useState<'auto' | PeriodizationModel>(
    activeGoal.preferredModel
  );
  const [preferredBoard, setPreferredBoard] = useState<'auto' | ClimbingBoardType>(
    activeGoal.preferredBoard ?? athlete.preferredBoard ?? 'auto'
  );
  const [kilterAngleDeg, setKilterAngleDeg] = useState<string>(() => {
    const val = activeGoal.kilterAngleDeg ?? athlete.kilterAngleDeg;
    return typeof val === 'number' && Number.isFinite(val) ? String(val) : 'auto';
  });
  const [tuneUpDates, setTuneUpDates] = useState<string[]>(activeGoal.tuneUpCompDates ?? []);
  const [newTuneUpDate, setNewTuneUpDate] = useState<string>('');
  const [selectedWeekNum, setSelectedWeekNum] = useState<number>(() => {
    if (!activePlan || activePlan.weeks.length === 0) return 1;
    const todayIso = formatLocalIsoDate();
    for (const week of activePlan.weeks) {
      if (week.sessions.some((s) => resolvePlannedSessionDate(week.startDate, s) === todayIso)) {
        return week.weekNumber;
      }
    }
    for (const week of activePlan.weeks) {
      if (week.startDate) {
        const start = week.startDate.slice(0, 10);
        const end = addDaysIsoStr(start, 6);
        if (todayIso >= start && todayIso <= end) {
          return week.weekNumber;
        }
      }
    }
    return activePlan.weeks[0].weekNumber;
  });
  const [planNotice, setPlanNotice] = useState<string>('');

  useEffect(() => {
    const next =
      activeGoal.preferredTrainingDays ?? athlete.preferredTrainingDays ?? DEFAULT_TRAINING_DAYS;
    setSelectedDays([...next].sort((a, b) => a - b));
  }, [activeGoal.preferredTrainingDays, athlete.preferredTrainingDays]);

  useEffect(() => {
    setDiscipline(activeGoal.discipline ?? athlete.primaryDiscipline ?? 'combined');
  }, [activeGoal.discipline, athlete.primaryDiscipline]);

  useEffect(() => {
    setGoalType(activeGoal.type);
  }, [activeGoal.type]);

  useEffect(() => {
    if (activeGoal.targetBoulderIrcra !== undefined) {
      setTargetBoulderIrcra(activeGoal.targetBoulderIrcra);
    }
  }, [activeGoal.targetBoulderIrcra]);

  useEffect(() => {
    if (activeGoal.targetLeadIrcra !== undefined) {
      setTargetLeadIrcra(activeGoal.targetLeadIrcra);
    }
  }, [activeGoal.targetLeadIrcra]);

  useEffect(() => {
    setTargetDate(activeGoal.targetDate);
  }, [activeGoal.targetDate]);

  useEffect(() => {
    setWeeksAvailable(activeGoal.weeksAvailable);
  }, [activeGoal.weeksAvailable]);

  useEffect(() => {
    setPreferredModel(activeGoal.preferredModel);
  }, [activeGoal.preferredModel]);

  useEffect(() => {
    setPreferredBoard(activeGoal.preferredBoard ?? athlete.preferredBoard ?? 'auto');
  }, [activeGoal.preferredBoard, athlete.preferredBoard]);

  useEffect(() => {
    const val = activeGoal.kilterAngleDeg ?? athlete.kilterAngleDeg;
    setKilterAngleDeg(typeof val === 'number' && Number.isFinite(val) ? String(val) : 'auto');
  }, [activeGoal.kilterAngleDeg, athlete.kilterAngleDeg]);

  const handleDisciplineChange = (nextDisc: Discipline) => {
    if (
      isMcpCoachPlan(activePlan) &&
      activePlan?.goal.discipline !== nextDisc &&
      typeof window !== 'undefined' &&
      typeof window.confirm === 'function' &&
      !window.confirm(
        'You have an active MCP Coach Plan. Changing discipline will rebuild and replace it with a local plan. Continue?',
      )
    ) {
      return;
    }
    setDiscipline(nextDisc);
    updateAthlete({ primaryDiscipline: nextDisc });
    if (activePlan && activePlan.goal.discipline !== nextDisc) {
      regeneratePlan();
    }
    setSelectedWeekNum(1);
    setPlanNotice(
      `Switched to ${formatDisciplineLabel(nextDisc)} — synced Athlete Profile & regenerated macrocycle.`
    );
  };

  const athleteDaysSorted = useMemo(
    () => [...(athlete.preferredTrainingDays ?? DEFAULT_TRAINING_DAYS)].sort((a, b) => a - b),
    [athlete.preferredTrainingDays]
  );
  const goalDaysSorted = useMemo(
    () => [...(activeGoal.preferredTrainingDays ?? athleteDaysSorted)].sort((a, b) => a - b),
    [activeGoal.preferredTrainingDays, athleteDaysSorted]
  );
  const daysDifferFromProfile =
    activeGoal.preferredTrainingDays !== undefined &&
    (goalDaysSorted.length !== athleteDaysSorted.length ||
      goalDaysSorted.some((d, i) => d !== athleteDaysSorted[i]));

  const restDayLabels = WEEKDAY_OPTIONS.filter((d) => !selectedDays.includes(d.index)).map(
    (d) => d.short
  );

  const toggleTrainingDay = (dayIndex: number) => {
    const isSelected = selectedDays.includes(dayIndex);
    if (isSelected) {
      if (selectedDays.length <= 2) return;
      setSelectedDays((prev) => prev.filter((d) => d !== dayIndex));
    } else {
      if (selectedDays.length >= 6) return;
      setSelectedDays((prev) => [...prev, dayIndex].sort((a, b) => a - b));
    }
  };

  const handleGoalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (
      isMcpCoachPlan(activePlan) &&
      typeof window !== 'undefined' &&
      typeof window.confirm === 'function' &&
      !window.confirm(
        'You have an active MCP Coach Plan. Generating a new local periodized plan will replace it. Continue?',
      )
    ) {
      return;
    }
    const patch: Partial<TrainingGoal> = {
      type: goalType,
      discipline,
      targetDate,
      weeksAvailable,
      sessionsPerWeek: selectedDays.length,
      preferredTrainingDays: selectedDays,
      preferredModel,
      preferredBoard,
      kilterAngleDeg: kilterAngleDeg === 'auto' ? undefined : Number(kilterAngleDeg),
      targetBoulderIrcra:
        goalType === 'difficulty_grade' && (discipline === 'boulder' || discipline === 'combined')
          ? targetBoulderIrcra
          : undefined,
      targetLeadIrcra:
        goalType === 'difficulty_grade' && (discipline === 'lead' || discipline === 'combined')
          ? targetLeadIrcra
          : undefined,
      competitionName: goalType === 'competition' ? competitionName.trim() || 'Target Comp' : undefined,
      competitionLevel: goalType === 'competition' ? competitionLevel : undefined,
      tuneUpCompDates: goalType === 'competition' ? tuneUpDates : [],
    };
    updateGoal(patch);
    if (athlete.primaryDiscipline !== discipline) {
      updateAthlete({ primaryDiscipline: discipline });
    }
    syncPreferredTrainingDays(selectedDays, syncWithProfile);
    setSelectedWeekNum(1);
    setPlanNotice(
      `Generated ${weeksAvailable}-week (${selectedDays.length} days/wk) ${formatDisciplineLabel(
        discipline
      )} ${goalType === 'competition' ? 'Competition' : 'Difficulty Grade'} macrocycle targeting ${targetDate}.`
    );
  };

  const handleAddTuneUp = () => {
    if (!newTuneUpDate || tuneUpDates.includes(newTuneUpDate)) return;
    setTuneUpDates((prev) => [...prev, newTuneUpDate].sort());
    setNewTuneUpDate('');
  };

  const handleRemoveTuneUp = (dateToRemove: string) => {
    setTuneUpDates((prev) => prev.filter((d) => d !== dateToRemove));
  };

  const handleExportJson = () => {
    if (!activePlan) return;
    const blob = new Blob([JSON.stringify(activePlan, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cruxlab-plan-${activePlan.goal.targetDate}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectedWeek = useMemo(() => {
    if (!activePlan || activePlan.weeks.length === 0) return null;
    return (
      activePlan.weeks.find((w) => w.weekNumber === selectedWeekNum) ?? activePlan.weeks[0]
    );
  }, [activePlan, selectedWeekNum]);

  const banisterStats = useMemo(() => {
    if (!activePlan || activePlan.banisterForecast.length === 0) {
      return { taperStartDate: undefined, taperEndDate: undefined, peakPoint: undefined };
    }
    const pts = activePlan.banisterForecast;
    const taperPts = pts.filter((p) => p.isTaper);
    const taperStartDate = taperPts[0]?.date;
    const taperEndDate = taperPts[taperPts.length - 1]?.date;
    let peakPoint = pts[0];
    for (const p of pts) {
      if (p.performance > peakPoint.performance) {
        peakPoint = p;
      }
    }
    return { taperStartDate, taperEndDate, peakPoint };
  }, [activePlan]);

  const targetGradePreview = formatBoulderAndLead(targetBoulderIrcra, targetLeadIrcra, gradeScale);

  return (
    <div className="space-y-6">
      <CoachPlanStatusBar plan={activePlan} />

      {/* Header & Export Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            <TermTooltip termId="periodization">Periodization</TermTooltip> &amp; Plan Studio
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Goal-driven <TermTooltip termId="macrocycle">macrocycle</TermTooltip> builder with{' '}
            <TermTooltip termId="banister">Banister</TermTooltip>{' '}
            <TermTooltip termId="taper">taper</TermTooltip> modeling,{' '}
            {isYouth ? (
              <>
                <TermTooltip termId="phv">PHV</TermTooltip> guardrails
              </>
            ) : isMasters ? (
              'masters tendon-longevity guardrails'
            ) : (
              'load & tendon guardrails'
            )}
            , and exact prescription blocks.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportJson}
            disabled={!activePlan}
            className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)] disabled:opacity-50"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            disabled={!activePlan}
            className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)] disabled:opacity-50"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print Plan
          </button>
        </div>
      </div>

      {/* Goal Builder Form */}
      <section className="telemetry-card p-5" aria-labelledby={goalHeadingId}>
        <div className="mb-4 flex items-center gap-2">
          <Target className="h-5 w-5 text-[var(--accent-boulder)]" aria-hidden="true" />
          <h3 id={goalHeadingId} className="font-display text-base font-semibold">
            Goal Builder &amp; <TermTooltip termId="macrocycle">Macrocycle</TermTooltip> Parameters
          </h3>
        </div>

        <form onSubmit={handleGoalSubmit} aria-labelledby={goalHeadingId} className="space-y-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            {/* Goal Type */}
            <fieldset className="space-y-1.5">
              <legend className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Goal Type
              </legend>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { value: 'difficulty_grade', label: 'Grade Goal' },
                    { value: 'competition', label: 'Competition' },
                  ] as const
                ).map((opt) => (
                  <label
                    key={opt.value}
                    className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                      goalType === opt.value
                        ? 'border-[var(--accent-boulder)] bg-[var(--accent-boulder-soft)] text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <input
                      type="radio"
                      name={`${formId}-goalType`}
                      value={opt.value}
                      checked={goalType === opt.value}
                      onChange={() => setGoalType(opt.value)}
                      className="sr-only"
                    />
                    {opt.value === 'competition' ? (
                      <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Target className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {opt.label}
                  </label>
                ))}
              </div>
            </fieldset>

            {/* Discipline */}
            <fieldset className="space-y-1.5">
              <legend className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Discipline
              </legend>
              <div className="grid grid-cols-3 gap-1.5">
                {(['boulder', 'lead', 'combined'] as const).map((d) => (
                  <label
                    key={d}
                    className={`flex cursor-pointer items-center justify-center rounded-lg border px-2 py-2 text-xs font-semibold capitalize transition ${
                      discipline === d
                        ? 'border-[var(--accent-lead)] bg-[var(--accent-lead-soft)] text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <input
                      type="radio"
                      name={`${formId}-discipline`}
                      value={d}
                      checked={discipline === d}
                      onChange={() => handleDisciplineChange(d)}
                      className="sr-only"
                    />
                    {d}
                  </label>
                ))}
              </div>
            </fieldset>

            {/* Target Date */}
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor={`${formId}-targetDate`}
                className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]"
              >
                Target Peak Date
              </label>
              <input
                id={`${formId}-targetDate`}
                name="targetDate"
                type="date"
                required
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry text-[var(--text-primary)]"
              />
            </div>

            {/* Periodization Model */}
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor={`${formId}-model`}
                className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]"
              >
                <TermTooltip termId="periodization">Periodization</TermTooltip> Model (
                <TermTooltip termId="periodization">Block / Conjugate / Linear</TermTooltip>)
              </label>
              <select
                id={`${formId}-model`}
                name="preferredModel"
                value={preferredModel}
                onChange={(e) => setPreferredModel(e.target.value as 'auto' | PeriodizationModel)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm text-[var(--text-primary)]"
              >
                <option value="auto">Auto-Select (Science Engine)</option>
                <option value="block">Block Periodization</option>
                <option value="conjugate">Conjugate / Undulating</option>
                <option value="linear">Linear Peaking</option>
              </select>
            </div>
          </div>

          {/* Conditional Goal Specifics */}
          <div className="grid grid-cols-1 gap-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 md:grid-cols-2 lg:grid-cols-4">
            {goalType === 'difficulty_grade' ? (
              <>
                {(discipline === 'boulder' || discipline === 'combined') && (
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor={`${formId}-boulderIrcra`}
                      className="text-xs font-semibold text-[var(--text-secondary)]"
                    >
                      Target Boulder <TermTooltip termId="ircra">IRCRA</TermTooltip> ({targetGradePreview.boulder})
                    </label>
                    <input
                      id={`${formId}-boulderIrcra`}
                      name="targetBoulderIrcra"
                      type="number"
                      min={10}
                      max={32}
                      value={targetBoulderIrcra}
                      onChange={(e) => setTargetBoulderIrcra(Number(e.target.value))}
                      className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm font-mono-telemetry"
                    />
                  </div>
                )}
                {(discipline === 'lead' || discipline === 'combined') && (
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor={`${formId}-leadIrcra`}
                      className="text-xs font-semibold text-[var(--text-secondary)]"
                    >
                      Target Lead <TermTooltip termId="ircra">IRCRA</TermTooltip> ({targetGradePreview.lead})
                    </label>
                    <input
                      id={`${formId}-leadIrcra`}
                      name="targetLeadIrcra"
                      type="number"
                      min={10}
                      max={32}
                      value={targetLeadIrcra}
                      onChange={(e) => setTargetLeadIrcra(Number(e.target.value))}
                      className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm font-mono-telemetry"
                    />
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor={`${formId}-compName`}
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Competition Name
                  </label>
                  <input
                    id={`${formId}-compName`}
                    name="competitionName"
                    type="text"
                    required
                    value={competitionName}
                    onChange={(e) => setCompetitionName(e.target.value)}
                    className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor={`${formId}-compLevel`}
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Competition Level
                  </label>
                  <select
                    id={`${formId}-compLevel`}
                    name="competitionLevel"
                    value={competitionLevel}
                    onChange={(e) =>
                      setCompetitionLevel(
                        e.target.value as NonNullable<TrainingGoal['competitionLevel']>
                      )
                    }
                    className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm"
                  >
                    <option value="regional">Regional</option>
                    <option value="national">National</option>
                    <option value="international">International / IFSC</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1.5 md:col-span-2">
                  <label
                    htmlFor={`${formId}-tuneUp`}
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    B-Priority Tune-Up Comp Dates
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      id={`${formId}-tuneUp`}
                      type="date"
                      value={newTuneUpDate}
                      onChange={(e) => setNewTuneUpDate(e.target.value)}
                      className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-mono-telemetry"
                    />
                    <button
                      type="button"
                      onClick={handleAddTuneUp}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-semibold hover:bg-[var(--bg-surface-hover)]"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Add Tune-Up
                    </button>
                    {tuneUpDates.map((d) => (
                      <span
                        key={d}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] px-2 py-1 text-xs font-mono-telemetry"
                      >
                        {d}
                        <button
                          type="button"
                          onClick={() => handleRemoveTuneUp(d)}
                          aria-label={`Remove tune-up date ${d}`}
                          className="text-[var(--text-secondary)] hover:text-[var(--accent-risk)]"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              </>
            )}

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor={`${formId}-weeks`}
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                <TermTooltip termId="macrocycle">Macrocycle</TermTooltip> Weeks ({weeksAvailable}w)
              </label>
              <input
                id={`${formId}-weeks`}
                name="weeksAvailable"
                type="number"
                min={4}
                max={24}
                value={weeksAvailable}
                onChange={(e) => setWeeksAvailable(Math.max(4, Math.min(24, Number(e.target.value))))}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm font-mono-telemetry"
              />
            </div>

            {discipline !== 'lead' && (
              <>
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor={`${formId}-board`}
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Preferred Board
                  </label>
                  <select
                    id={`${formId}-board`}
                    name="preferredBoard"
                    value={preferredBoard}
                    onChange={(e) => setPreferredBoard(e.target.value as 'auto' | ClimbingBoardType)}
                    className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  >
                    <option value="auto">Auto (Kilterboard Preferred)</option>
                    <option value="kilterboard">Kilterboard (Adjustable)</option>
                    <option value="moonboard">MoonBoard (40° Fixed)</option>
                    <option value="spraywall">Spray Wall</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor={`${formId}-kilterAngle`}
                    className="text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Kilterboard Angle
                  </label>
                  <select
                    id={`${formId}-kilterAngle`}
                    name="kilterAngleDeg"
                    value={kilterAngleDeg}
                    onChange={(e) => setKilterAngleDeg(e.target.value)}
                    disabled={preferredBoard === 'moonboard' || preferredBoard === 'spraywall'}
                    className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] disabled:opacity-50"
                  >
                    <option value="auto">Auto (by climber ability)</option>
                    {[15, 20, 25, 30, 35, 40, 45, 50, 55, 60].map((deg) => (
                      <option key={deg} value={String(deg)}>
                        {deg}°
                      </option>
                    ))}
                  </select>
                  {preferredBoard === 'moonboard' && (
                    <span className="text-[11px] text-[var(--text-muted)]">
                      MoonBoard is fixed at 40°.
                    </span>
                  )}
                </div>
              </>
            )}

            <div className="flex flex-col gap-2 md:col-span-2 lg:col-span-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  Preferred Training Days (Mon–Sun, 2–6 days)
                </span>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={syncWithProfile}
                    onChange={(e) => setSyncWithProfile(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-[var(--border-strong)] accent-[var(--accent-lead)]"
                  />
                  Sync days with Athlete Profile
                </label>
              </div>
              <div className="grid grid-cols-7 gap-1.5" role="group" aria-label="Preferred Training Days">
                {WEEKDAY_OPTIONS.map((day) => {
                  const active = selectedDays.includes(day.index);
                  const disabled =
                    (active && selectedDays.length <= 2) || (!active && selectedDays.length >= 6);
                  return (
                    <button
                      key={day.index}
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleTrainingDay(day.index)}
                      aria-pressed={active}
                      className={`rounded-lg border py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-[var(--accent-lead)] bg-[var(--accent-lead)] text-white cursor-pointer'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer'
                      } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      {day.short}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                <span className="font-semibold text-[var(--text-primary)]">
                  {selectedDays.length} training days/wk
                </span>{' '}
                · {restDayLabels.length} full rest {restDayLabels.length === 1 ? 'day' : 'days'} (
                {restDayLabels.join(', ')})
              </p>
            </div>
          </div>

          {daysDifferFromProfile && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs"
            >
              <div className="flex items-center gap-2 text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                <span>
                  This goal uses {goalDaysSorted.length} training days/wk, which differs from your
                  Athlete Profile ({athleteDaysSorted.length} days/wk).
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (
                    isMcpCoachPlan(activePlan) &&
                    typeof window !== 'undefined' &&
                    typeof window.confirm === 'function' &&
                    !window.confirm(
                      'You have an active MCP Coach Plan. Syncing training days will rebuild and replace it with a local plan. Continue?',
                    )
                  ) {
                    return;
                  }
                  syncPreferredTrainingDays(athleteDaysSorted, true);
                }}
                className="rounded-lg border border-amber-400/50 bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-100 transition hover:bg-amber-500/30 cursor-pointer"
              >
                Agree with Athlete Profile ({athleteDaysSorted.length} days)
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div role="status" aria-live="polite" className="text-xs text-[var(--accent-optimal)]">
              {planNotice}
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent-boulder)] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:opacity-95"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              Generate Periodized Plan
            </button>
          </div>
        </form>
      </section>

      {activePlan && (
        <>
          {/* Macrocycle Phase Timeline Bar */}
          <section className="telemetry-card p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-semibold">
                  <TermTooltip termId="macrocycle">Macrocycle</TermTooltip> Phase Timeline (
                  {activePlan.selectedModel.toUpperCase()} Model)
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">{activePlan.modelRationale}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono-telemetry">
                <span
                  className={`rounded-md border px-2.5 py-1 font-semibold ${
                    activePlan.goal.discipline === 'boulder'
                      ? 'border-[var(--accent-boulder-border)] bg-[var(--accent-boulder-soft)] text-[var(--accent-boulder)]'
                      : activePlan.goal.discipline === 'lead'
                        ? 'border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] text-[var(--accent-lead)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)]'
                  }`}
                >
                  {formatDisciplineLabel(activePlan.goal.discipline)}
                </span>
                {activePlan.goal.type === 'difficulty_grade' &&
                  activePlan.goal.discipline !== 'lead' &&
                  activePlan.goal.targetBoulderIrcra !== undefined && (
                    <span className="rounded-md border border-[var(--accent-boulder-border)] bg-[var(--accent-boulder-soft)] px-2.5 py-1 text-[var(--accent-boulder)]">
                      Target Boulder:{' '}
                      {
                        formatBoulderAndLead(
                          activePlan.goal.targetBoulderIrcra,
                          activePlan.goal.targetLeadIrcra ?? athlete.currentLeadIrcra,
                          gradeScale
                        ).boulder
                      }
                    </span>
                  )}
                {activePlan.goal.type === 'difficulty_grade' &&
                  activePlan.goal.discipline !== 'boulder' &&
                  activePlan.goal.targetLeadIrcra !== undefined && (
                    <span className="rounded-md border border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] px-2.5 py-1 text-[var(--accent-lead)]">
                      Target Lead:{' '}
                      {
                        formatBoulderAndLead(
                          activePlan.goal.targetBoulderIrcra ?? athlete.currentBoulderIrcra,
                          activePlan.goal.targetLeadIrcra,
                          gradeScale
                        ).lead
                      }
                    </span>
                  )}
                <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2.5 py-1">
                  {activePlan.weeks.length} Weeks • {activePlan.goal.sessionsPerWeek} Sessions/wk
                </span>
              </div>
            </div>

            <div className="flex w-full flex-col gap-2 sm:flex-row">
              {activePlan.phases.map((phase: MacrocyclePhase) => {
                const spanWeeks = phase.endWeek - phase.startWeek + 1;
                const colors = PHASE_COLORS[phase.phaseType] ?? PHASE_COLORS.anatomical_adaptation;
                return (
                  <div
                    key={phase.id}
                    style={{
                      flexGrow: spanWeeks,
                      backgroundColor: colors.bg,
                      borderColor: colors.border,
                    }}
                    className="min-w-[120px] rounded-lg border p-3"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        style={{ color: colors.text }}
                        className="text-xs font-bold uppercase tracking-wide"
                      >
                        W{phase.startWeek}–W{phase.endWeek}
                      </span>
                      <span className="text-[11px] font-mono-telemetry text-[var(--text-muted)]">
                        {spanWeeks}w
                      </span>
                    </div>
                    <div className="mt-1 text-sm font-semibold text-[var(--text-primary)]">
                      {phase.name}
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--text-secondary)]">
                      {phase.focus}
                    </p>
                    <div className="mt-2 flex gap-2 text-[10px] font-mono-telemetry text-[var(--text-muted)]">
                      <span>Vol {Math.round(phase.volumeMultiplier * 100)}%</span>
                      <span>•</span>
                      <span>Int {Math.round(phase.intensityMultiplier * 100)}%</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Banister Fitness / Fatigue / Performance Taper Forecast Chart */}
          <section className="telemetry-card p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="h-5 w-5 text-[var(--accent-lead)]" aria-hidden="true" />
                <div>
                  <h3 className="font-display text-base font-semibold">
                    <TermTooltip termId="banister">Banister</TermTooltip>{' '}
                    <TermTooltip termId="ctl">Fitness (CTL)</TermTooltip> /{' '}
                    <TermTooltip termId="atl">Fatigue (ATL)</TermTooltip> / Performance{' '}
                    <TermTooltip termId="taper">Taper</TermTooltip> Forecast
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    <TermTooltip termId="tau_decay">τ₁ = 42d, τ₂ = 12d</TermTooltip> (Fitness /
                    Fatigue decay; Banister 1975; Mujika &amp; Padilla 2003 taper).
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <CitationBadge studyId="banister_1975" compact />
                <CitationBadge studyId="mujika_padilla_2003" compact />
                {banisterStats.peakPoint && (
                  <span className="rounded-md border border-[var(--accent-optimal-border)] bg-[var(--accent-optimal-soft)] px-2.5 py-1 text-xs font-mono-telemetry text-[var(--accent-optimal)]">
                    Peak: {banisterStats.peakPoint.performance.toFixed(1)} ({banisterStats.peakPoint.date})
                  </span>
                )}
              </div>
            </div>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={activePlan.banisterForecast}
                  margin={{ top: 10, right: 24, left: 0, bottom: 0 }}
                >
                  <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                    minTickGap={24}
                  />
                  <YAxis tick={{ fill: 'var(--chart-axis)', fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--bg-surface-elevated)',
                      borderColor: 'var(--border-strong)',
                      borderRadius: '0.5rem',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  {banisterStats.taperStartDate && banisterStats.taperEndDate && (
                    <ReferenceArea
                      x1={banisterStats.taperStartDate}
                      x2={banisterStats.taperEndDate}
                      fill="var(--accent-optimal)"
                      fillOpacity={0.12}
                      label={{
                        value: 'Taper Window',
                        position: 'insideTopLeft',
                        fill: 'var(--accent-optimal)',
                        fontSize: 11,
                      }}
                    />
                  )}
                  {banisterStats.peakPoint && (
                    <ReferenceLine
                      x={banisterStats.peakPoint.date}
                      stroke="var(--accent-optimal)"
                      strokeDasharray="4 4"
                      label={{
                        value: 'Target Peak',
                        position: 'insideTopRight',
                        fill: 'var(--accent-optimal)',
                        fontSize: 11,
                      }}
                    />
                  )}
                  <Area
                    type="monotone"
                    dataKey="fitness"
                    name="Fitness (CTL)"
                    stroke="var(--accent-lead)"
                    fill="var(--accent-lead-soft)"
                    strokeWidth={2}
                  />
                  <Line
                    type="monotone"
                    dataKey="fatigue"
                    name="Fatigue (ATL)"
                    stroke="var(--accent-risk)"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="performance"
                    name="Performance (Readiness)"
                    stroke="var(--accent-optimal)"
                    strokeWidth={2.5}
                    dot={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Age-Aware Safety Guardrails Summary Banner */}
          {activePlan.safetySummary.activeRules.length > 0 && (
            <section
              className="rounded-xl border border-[var(--accent-warning-border)] bg-[var(--accent-warning-soft)] p-4"
              aria-label="Active Safety Guardrails"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-5 w-5 text-[var(--accent-warning)]" aria-hidden="true" />
                  <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                    {(activePlan.safetySummary.isYouth ?? isYouth) ? (
                      <>
                        Active Youth &amp; Female Safety Guardrails (
                        <TermTooltip termId="phv">PHV</TermTooltip>:{' '}
                        {activePlan.safetySummary.phvStatus.replace('_', '-')} |{' '}
                        <TermTooltip termId="epiphyseal_risk">Epiphyseal Risk</TermTooltip>:{' '}
                        {activePlan.safetySummary.epiphysealRiskLevel})
                      </>
                    ) : (activePlan.safetySummary.isMasters ?? isMasters) ? (
                      <>
                        Active Masters ({athlete.age}y) Tendon Longevity Guardrails (Tendon Risk:{' '}
                        {activePlan.safetySummary.epiphysealRiskLevel})
                      </>
                    ) : (
                      <>
                        Active Adult ({athlete.age}y) Load &amp; Recovery Guardrails (Load Risk:{' '}
                        {activePlan.safetySummary.epiphysealRiskLevel})
                      </>
                    )}
                  </h3>
                </div>
                <div className="flex gap-1.5">
                  <CitationBadge studyId="schoffl_2020" compact />
                  {activePlan.safetySummary.redsGuardrailActive && (
                    <CitationBadge studyId="mountjoy_2023" compact />
                  )}
                </div>
              </div>
              <ul className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
                {activePlan.safetySummary.activeRules.map((rule) => (
                  <li
                    key={rule.id}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-[var(--text-primary)]">{rule.title}: </span>
                    <span className="text-[var(--text-secondary)]">{rule.detail}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Interactive Week & Day Session Browser */}
          <section className="telemetry-card p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Calendar className="h-5 w-5 text-[var(--accent-boulder)]" aria-hidden="true" />
                <h3 className="font-display text-base font-semibold">
                  Interactive <TermTooltip termId="microcycle">Microcycle</TermTooltip> &amp; Session
                  Browser
                </h3>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${
                    activePlan.goal.discipline === 'boulder'
                      ? 'border-[var(--accent-boulder-border)] bg-[var(--accent-boulder-soft)] text-[var(--accent-boulder)]'
                      : activePlan.goal.discipline === 'lead'
                        ? 'border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] text-[var(--accent-lead)]'
                        : 'border-[var(--border-strong)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]'
                  }`}
                >
                  {formatDisciplineLabel(activePlan.goal.discipline)}
                </span>
              </div>
              {selectedWeek && (
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono-telemetry">
                  <span className="rounded-md bg-[var(--bg-surface-muted)] px-2.5 py-1">
                    {selectedWeek.phaseName}
                  </span>
                  <span className="rounded-md bg-[var(--bg-surface-muted)] px-2.5 py-1">
                    Target <TermTooltip termId="srpe">sRPE</TermTooltip>: {selectedWeek.targetTotalLoad}
                  </span>
                  <span className="rounded-md bg-[var(--bg-surface-muted)] px-2.5 py-1">
                    Target <TermTooltip termId="fli">Finger Load</TermTooltip>:{' '}
                    {selectedWeek.targetFingerLoad}
                  </span>
                </div>
              )}
            </div>

            {/* Week Selector */}
            <div
              className="mb-5 flex gap-2 overflow-x-auto pb-2"
              role="tablist"
              aria-label="Macrocycle Weeks"
            >
              {activePlan.weeks.map((week) => {
                const isSelected = selectedWeek?.weekNumber === week.weekNumber;
                const completedCount = week.sessions.filter((s) => s.completed).length;
                return (
                  <button
                    key={week.weekNumber}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setSelectedWeekNum(week.weekNumber)}
                    className={`flex shrink-0 flex-col items-start rounded-lg border px-3 py-2 text-left transition ${
                      isSelected
                        ? 'border-[var(--accent-boulder)] bg-[var(--accent-boulder-soft)] text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-bold">
                      <span>Week {week.weekNumber}</span>
                      {week.isDeload && (
                        <span className="rounded bg-[var(--accent-optimal-soft)] px-1.5 py-0.5 text-[10px] text-[var(--accent-optimal)]">
                          <TermTooltip termId="deload">Deload</TermTooltip>
                        </span>
                      )}
                      {week.isTaper && (
                        <span className="rounded bg-[var(--accent-warning-soft)] px-1.5 py-0.5 text-[10px] text-[var(--accent-warning)]">
                          <TermTooltip termId="taper">Taper</TermTooltip>
                        </span>
                      )}
                    </div>
                    <span className="mt-0.5 text-[11px] font-mono-telemetry text-[var(--text-muted)]">
                      {completedCount}/{week.sessions.length} done
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Sessions Grid for Selected Week */}
            {selectedWeek && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {selectedWeek.sessions.map((session: PlannedSession) => (
                  <article
                    key={session.id}
                    className={`rounded-xl border p-4 transition ${
                      session.completed
                        ? 'border-[var(--accent-optimal-border)] bg-[var(--accent-optimal-soft)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider ${getSessionDisciplineClass(
                              session.discipline
                            )}`}
                          >
                            {session.dayLabel} • {session.discipline}
                          </span>
                          {(isMcpCoachPlan(activePlan) ||
                            session.orchestratedMeta?.origin === 'coach' ||
                            session.orchestratedMeta?.orchestratedBy === 'climbing' ||
                            session.orchestratedMeta?.orchestratedBy === 'coach') && (
                            <span className="rounded-full border border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] px-2 py-0.5 font-mono-telemetry text-[10px] font-bold uppercase tracking-wider text-[var(--accent-lead)]">
                              MCP Coach
                            </span>
                          )}
                          {resolvePlanOriginKind(activePlan) === 'prior_plan' && (
                            <span className="rounded-full border border-[var(--accent-warning-border)] bg-[var(--accent-warning-soft)] px-2 py-0.5 font-mono-telemetry text-[10px] font-bold uppercase tracking-wider text-[var(--accent-warning)]">
                              Prior Plan
                            </span>
                          )}
                          {session.orchestratedMeta?.sessionDate && (
                            <span className="text-[11px] font-mono-telemetry text-[var(--text-muted)]">
                              {session.orchestratedMeta.sessionDate}
                            </span>
                          )}
                          <span className="text-xs font-mono-telemetry text-[var(--text-muted)]">
                            {session.targetDurationMin} min • <TermTooltip termId="rpe">RPE</TermTooltip>{' '}
                            {session.targetRpe}
                          </span>
                          {session.boardType && (
                            <span className="rounded bg-[var(--accent-boulder-soft)] border border-[var(--accent-boulder-border)] px-2 py-0.5 text-[11px] font-mono-telemetry font-semibold text-[var(--accent-boulder)]">
                              {formatBoardBadge(session.boardType, session.boardAngleDeg, session.boardAngleFixed)}
                            </span>
                          )}
                          {session.targetGradeRange && (
                            <span className="rounded bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[11px] font-mono-telemetry text-[var(--text-secondary)]">
                              Target {session.targetGradeRange}
                            </span>
                          )}
                        </div>
                        <h4 className="mt-1.5 font-display text-base font-bold text-[var(--text-primary)]">
                          {session.title}
                        </h4>
                        <p className="text-xs text-[var(--text-secondary)]">{session.focus}</p>
                      </div>

                      {completionPrompt &&
                      completionPrompt.weekNumber === selectedWeek.weekNumber &&
                      completionPrompt.sessionId === session.id ? (
                        <form
                          className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2.5 py-1.5"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const actualDurationMin = Number(completionPrompt.durationMin);
                            const actualRpe = Number(completionPrompt.rpe);
                            togglePlannedSessionCompleted(
                              selectedWeek.weekNumber,
                              session.id,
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
                          <label className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
                            <span>Min</span>
                            <input
                              type="number"
                              min={1}
                              max={600}
                              value={completionPrompt.durationMin}
                              onChange={(e) =>
                                setCompletionPrompt((p) => (p ? { ...p, durationMin: e.target.value } : p))
                              }
                              className="w-14 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-xs font-mono-telemetry text-[var(--text-primary)]"
                            />
                          </label>
                          <label className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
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
                              className="w-14 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-xs font-mono-telemetry text-[var(--text-primary)]"
                            />
                          </label>
                          <button
                            type="submit"
                            className="rounded bg-[var(--accent-optimal)] px-2 py-0.5 text-xs font-semibold text-white cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setCompletionPrompt(null)}
                            className="rounded px-1.5 py-0.5 text-xs text-[var(--text-muted)] hover:underline cursor-pointer"
                          >
                            Cancel
                          </button>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (session.completed) {
                              togglePlannedSessionCompleted(selectedWeek.weekNumber, session.id);
                            } else {
                              setCompletionPrompt({
                                weekNumber: selectedWeek.weekNumber,
                                sessionId: session.id,
                                durationMin: String(session.targetDurationMin ?? 60),
                                rpe: String(session.targetRpe ?? 7),
                              });
                            }
                          }}
                          aria-pressed={Boolean(session.completed)}
                          className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                            session.completed
                              ? 'border-[var(--accent-optimal)] bg-[var(--accent-optimal)] text-white'
                              : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                          }`}
                        >
                          {session.completed ? (
                            <>
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Completed
                            </>
                          ) : (
                            <>
                              <Circle className="h-3.5 w-3.5" aria-hidden="true" />
                              Mark Done
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {/* Load Telemetry & Safety Notes */}
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] font-mono-telemetry text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1 rounded bg-[var(--bg-surface)] px-2 py-0.5 border border-[var(--border-subtle)]">
                        <Flame className="h-3 w-3 text-[var(--accent-boulder)]" aria-hidden="true" />
                        Est. <TermTooltip termId="srpe">sRPE</TermTooltip>: {session.estimatedSrpe}
                      </span>
                      <span className="rounded bg-[var(--bg-surface)] px-2 py-0.5 border border-[var(--border-subtle)]">
                        <TermTooltip termId="fli">Finger Load</TermTooltip>: {session.estimatedFingerLoad}
                      </span>
                      {session.studyIds.map((sid) => (
                        <CitationBadge key={sid} studyId={sid} compact />
                      ))}
                    </div>

                    {session.safetyNotes.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {session.safetyNotes.map((note, idx) => (
                          <span
                            key={idx}
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--accent-warning-border)] bg-[var(--accent-warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-primary)]"
                          >
                            <ShieldAlert
                              className="h-3 w-3 shrink-0 text-[var(--accent-warning)]"
                              aria-hidden="true"
                            />
                            {note}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Exact Prescription Blocks */}
                    <div className="mt-3 space-y-2 border-t border-[var(--border-subtle)] pt-3">
                      {session.blocks.length === 0 ? (
                        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs space-y-1.5">
                          <div className="font-semibold text-[var(--text-primary)]">
                            {session.focus || session.title}
                          </div>
                          {(session.orchestratedMeta?.rationale ||
                            activePlan?.orchestratedMeta?.rationale) && (
                            <p className="leading-relaxed text-[var(--text-secondary)]">
                              {session.orchestratedMeta?.rationale ??
                                activePlan?.orchestratedMeta?.rationale}
                            </p>
                          )}
                          <div className="flex flex-wrap items-center gap-3 font-mono-telemetry text-[11px] text-[var(--text-muted)]">
                            <span>Duration: {session.targetDurationMin} min</span>
                            <span>Target RPE: {session.targetRpe} / 10</span>
                          </div>
                        </div>
                      ) : (
                        session.blocks.map((block) => (
                        <div
                          key={block.id}
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[var(--text-primary)]">
                              {block.name}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5 font-mono-telemetry text-[11px]">
                              <span className="rounded bg-[var(--bg-surface-muted)] px-1.5 py-0.5">
                                {formatBlockTiming(block)}
                              </span>
                              {block.intensityPctMvc !== undefined && (
                                <span className="rounded bg-[var(--accent-boulder-soft)] px-1.5 py-0.5 text-[var(--accent-boulder)]">
                                  {block.intensityPctMvc}% <TermTooltip termId="mvc">MVC</TermTooltip>
                                </span>
                              )}
                              {block.edgeMm !== undefined && (
                                <span className="rounded bg-[var(--accent-lead-soft)] px-1.5 py-0.5 text-[var(--accent-lead)]">
                                  {block.edgeMm} mm
                                </span>
                              )}
                              {block.boardType && (
                                <span className="rounded bg-[var(--accent-boulder-soft)] px-1.5 py-0.5 text-[var(--accent-boulder)]">
                                  {formatBoardBadge(block.boardType, block.boardAngleDeg, block.boardAngleFixed)}
                                </span>
                              )}
                              {block.targetGradeRange && (
                                <span className="rounded bg-[var(--bg-surface-muted)] px-1.5 py-0.5 text-[var(--text-secondary)]">
                                  {block.targetGradeRange}
                                </span>
                              )}
                              {block.gripType && (
                                <span className="rounded bg-[var(--bg-surface-muted)] px-1.5 py-0.5 capitalize">
                                  <TermTooltip termId="grips">
                                    {formatGripLabel(block.gripType)}
                                  </TermTooltip>
                                </span>
                              )}
                            </div>
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                            {block.instructions}
                          </p>
                          {block.studyIds.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {block.studyIds.map((sid) => (
                                <CitationBadge key={sid} studyId={sid} compact />
                              ))}
                            </div>
                          )}
                        </div>
                      )))}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
