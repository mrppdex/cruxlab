import { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Dumbbell,
  Info,
  Ruler,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  User,
  X,
} from 'lucide-react';
import { getBenchmarkForIrcra } from '../data/benchmarks';
import {
  analyzeFlashRedpointDelta,
  IRCRA_GRADE_TABLE,
  ircraToGradeLabel,
} from '../engine/grades';
import { computeMaturityOffset } from '../engine/profiler';
import { assessYouthAndFemaleSafety } from '../engine/safetyGuardrails';
import type {
  AthleteProfile,
  BenchmarkTest,
  ClimbingBoardType,
  DailyReadiness,
  Discipline,
  GradeScale,
  LoadDataPoint,
  TrainingGoal,
} from '../types/climbing';
import { TermTooltip } from './TermTooltip';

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

const DISCIPLINE_OPTIONS: {
  id: Discipline;
  label: string;
  badge: string;
  description: string;
}[] = [
  {
    id: 'boulder',
    label: 'Boulder Only',
    badge: 'Boulder',
    description: 'Bouldering progression — no lead sessions scheduled',
  },
  {
    id: 'lead',
    label: 'Lead Only',
    badge: 'Lead',
    description: 'Sport/Lead progression — route endurance & onsight focus',
  },
  {
    id: 'combined',
    label: 'Boulder + Lead Combined',
    badge: 'Combined',
    description: 'Dual-discipline training',
  },
];

const EQUIPMENT_OPTIONS: { id: string; label: string; hint: string }[] = [
  { id: '20mm_hangboard', label: '20mm Hangboard', hint: 'Standard fingerboard edge' },
  { id: '15mm_hangboard', label: '15mm Hangboard', hint: 'Smaller crimp edge' },
  { id: 'loading_pin', label: 'Loading Pin', hint: 'For weighted hangs / pulls' },
  { id: 'force_gauge', label: 'Force Gauge / Tindeq', hint: 'Live kg force & RFD' },
  { id: 'kilter_board', label: 'Kilterboard (Preferred)', hint: 'Angle-adjustable LED board (0–70°)' },
  { id: 'moonboard', label: 'MoonBoard (40° Fixed)', hint: 'Fixed 40° benchmark board' },
  { id: 'spray_wall', label: 'Spray Wall', hint: 'Dense holds for circuits' },
  { id: 'lead_wall', label: 'Lead Wall', hint: 'Roped endurance climbing' },
  { id: 'pullup_bar', label: 'Pull-up Bar', hint: 'Pulling strength & core' },
];

const YOUTH_INJURY_NOTE_CHIPS = [
  'No current pain',
  'Mild A2 pulley sensitivity',
  'Elbow or shoulder tightness',
  'Growth-related joint soreness',
] as const;

const ADULT_INJURY_NOTE_CHIPS = [
  'No current pain',
  'Mild A2 pulley sensitivity',
  'Elbow or shoulder tightness',
  'Finger joint stiffness / tendinopathy',
] as const;

const WIZARD_STEPS = [
  { number: 1, title: 'Biometrics & Age', icon: User },
  { number: 2, title: 'Discipline & Grades', icon: TrendingUp },
  { number: 3, title: 'Schedule & Gear', icon: Calendar },
  { number: 4, title: 'Strength Baseline', icon: Dumbbell },
  { number: 5, title: 'Review & Launch', icon: ShieldCheck },
] as const;

function defaultTargetDateIso(weeks = 12): string {
  const dt = new Date(Date.now() + weeks * 7 * 24 * 60 * 60 * 1000);
  return dt.toISOString().slice(0, 10);
}

export interface WizardCompletionPayload {
  profile: Omit<AthleteProfile, 'id'>;
  goalType: TrainingGoal['type'];
  targetBoulderIrcra?: number;
  targetLeadIrcra?: number;
  competitionName?: string;
  targetDate?: string;
  optionalBenchmark?: Omit<BenchmarkTest, 'id'>;
}

export interface ProfileSetupWizardProps {
  athlete: AthleteProfile;
  activeGoal?: TrainingGoal;
  gradeScale: GradeScale;
  latestBenchmark?: BenchmarkTest;
  loadSeries: LoadDataPoint[];
  latestReadiness?: DailyReadiness;
  onComplete: (payload: WizardCompletionPayload) => void;
  onCancel: () => void;
}

export function ProfileSetupWizard({
  athlete,
  activeGoal,
  gradeScale,
  latestBenchmark,
  loadSeries,
  latestReadiness,
  onComplete,
  onCancel,
}: ProfileSetupWizardProps) {
  const initialDiscipline: Discipline =
    athlete.primaryDiscipline ?? activeGoal?.discipline ?? 'combined';
  const isDemoAthlete = athlete.id === 'athlete-maya-chen';

  const [step, setStep] = useState<number>(1);
  const [draft, setDraft] = useState<AthleteProfile>({
    ...athlete,
    primaryDiscipline: initialDiscipline,
    preferredTrainingDays:
      athlete.preferredTrainingDays && athlete.preferredTrainingDays.length >= 2
        ? [...athlete.preferredTrainingDays].sort((a, b) => a - b)
        : [...DEFAULT_TRAINING_DAYS],
    equipmentAccess: [...(athlete.equipmentAccess ?? [])],
  });
  const [showSittingTip, setShowSittingTip] = useState(false);

  const [goalType, setGoalType] = useState<TrainingGoal['type']>(
    isDemoAthlete ? 'difficulty_grade' : (activeGoal?.type ?? 'difficulty_grade'),
  );
  const [targetBoulderIrcra, setTargetBoulderIrcra] = useState<number>(() =>
    Math.min(
      32,
      Math.max(
        athlete.currentBoulderIrcra + 1,
        activeGoal?.targetBoulderIrcra ?? athlete.currentBoulderIrcra + 1,
      ),
    ),
  );
  const [targetLeadIrcra, setTargetLeadIrcra] = useState<number>(() =>
    Math.min(
      32,
      Math.max(
        athlete.currentLeadIrcra + 1,
        activeGoal?.targetLeadIrcra ?? athlete.currentLeadIrcra + 1,
      ),
    ),
  );
  const [competitionName, setCompetitionName] = useState<string>(
    isDemoAthlete ? '' : (activeGoal?.competitionName ?? ''),
  );
  const [targetDate, setTargetDate] = useState<string>(
    isDemoAthlete ? defaultTargetDateIso(12) : (activeGoal?.targetDate || defaultTargetDateIso(12)),
  );

  const [benchDraft, setBenchDraft] = useState({
    date: new Date().toISOString().slice(0, 10),
    maxHang7sKg: latestBenchmark?.maxHang7sKg ?? Math.round(athlete.weightKg * 1.15),
    maxHangEdgeMm: latestBenchmark?.maxHangEdgeMm ?? 20,
    criticalForceKg: latestBenchmark?.criticalForceKg ?? Math.round(athlete.weightKg * 0.42),
    rfd200msKgPerSec: latestBenchmark?.rfd200msKgPerSec ?? 180,
    wPrimeKgSec: latestBenchmark?.wPrimeKgSec ?? 1600,
    pullupMaxAddedKg: latestBenchmark?.pullupMaxAddedKg ?? 10,
    shoulderMobilityScore: latestBenchmark?.shoulderMobilityScore ?? 8,
    hipMobilityScore: latestBenchmark?.hipMobilityScore ?? 8,
  });
  const [saveBenchmark, setSaveBenchmark] = useState(false);

  const isYouth = draft.age < 19;
  const isMasters = draft.age >= 35;
  const primaryDiscipline: Discipline = draft.primaryDiscipline ?? 'combined';
  const showBoulder = primaryDiscipline === 'boulder' || primaryDiscipline === 'combined';
  const showLead = primaryDiscipline === 'lead' || primaryDiscipline === 'combined';
  const ageGroupLabel = isYouth
    ? 'Youth (<19)'
    : isMasters
      ? 'Masters (35+)'
      : 'Adult (19–34)';
  const disciplineOption =
    DISCIPLINE_OPTIONS.find((d) => d.id === primaryDiscipline) ?? DISCIPLINE_OPTIONS[2];

  const boulderScale: GradeScale =
    gradeScale === 'v_scale' || gradeScale === 'font' ? gradeScale : 'font';
  const leadScale: GradeScale =
    gradeScale === 'yds' || gradeScale === 'french' ? gradeScale : 'french';

  const maturityOffset = useMemo(() => computeMaturityOffset(draft), [draft]);
  const safety = useMemo(
    () => assessYouthAndFemaleSafety(draft, loadSeries, latestReadiness),
    [draft, loadSeries, latestReadiness],
  );

  const flashAnalysis = useMemo(
    () =>
      analyzeFlashRedpointDelta({
        currentBoulderIrcra: draft.currentBoulderIrcra,
        flashBoulderIrcra: draft.flashBoulderIrcra,
        currentLeadIrcra: draft.currentLeadIrcra,
        onsightLeadIrcra: draft.onsightLeadIrcra,
      }),
    [
      draft.currentBoulderIrcra,
      draft.flashBoulderIrcra,
      draft.currentLeadIrcra,
      draft.onsightLeadIrcra,
    ],
  );

  const selectedDays =
    draft.preferredTrainingDays && draft.preferredTrainingDays.length >= 2
      ? draft.preferredTrainingDays
      : DEFAULT_TRAINING_DAYS;

  const selectedDayLabels = WEEKDAY_OPTIONS.filter((d) => selectedDays.includes(d.index)).map(
    (d) => d.short,
  );
  const restDayLabels = WEEKDAY_OPTIONS.filter((d) => !selectedDays.includes(d.index)).map(
    (d) => d.short,
  );

  const handleSelectDiscipline = (nextDiscipline: Discipline) => {
    setDraft((prev) => {
      let nextEquipment = [...prev.equipmentAccess];
      if (nextDiscipline === 'boulder') {
        nextEquipment = nextEquipment.filter((id) => id !== 'lead_wall');
      } else if (!nextEquipment.includes('lead_wall')) {
        nextEquipment = [...nextEquipment, 'lead_wall'];
      }
      return {
        ...prev,
        primaryDiscipline: nextDiscipline,
        equipmentAccess: nextEquipment,
      };
    });
  };

  const toggleTrainingDay = (dayIndex: number) => {
    const isSelected = selectedDays.includes(dayIndex);
    if (isSelected) {
      if (selectedDays.length <= 2) return;
      setDraft((prev) => ({
        ...prev,
        preferredTrainingDays: selectedDays.filter((d) => d !== dayIndex),
      }));
    } else {
      if (selectedDays.length >= 6) return;
      setDraft((prev) => ({
        ...prev,
        preferredTrainingDays: [...selectedDays, dayIndex].sort((a, b) => a - b),
      }));
    }
  };

  const toggleEquipment = (equipId: string) => {
    setDraft((prev) => {
      const exists = prev.equipmentAccess.includes(equipId);
      return {
        ...prev,
        equipmentAccess: exists
          ? prev.equipmentAccess.filter((id) => id !== equipId)
          : [...prev.equipmentAccess, equipId],
      };
    });
  };

  const handleEstimateBenchmarks = () => {
    const targetIrcra =
      primaryDiscipline === 'boulder'
        ? draft.currentBoulderIrcra
        : primaryDiscipline === 'lead'
          ? draft.currentLeadIrcra
          : Math.round((draft.currentBoulderIrcra + draft.currentLeadIrcra) / 2);
    const norm = getBenchmarkForIrcra(targetIrcra);
    const bw = Math.max(25, draft.weightKg);
    const sexMult = draft.sex === 'male' ? 1.1 : 1.0;

    setBenchDraft((prev) => ({
      ...prev,
      maxHang7sKg: Number((((norm.femaleMaxHangPctBw * sexMult) / 100) * bw).toFixed(1)),
      criticalForceKg: Number((((norm.femaleCfPctBw * sexMult) / 100) * bw).toFixed(1)),
      rfd200msKgPerSec: Math.round(((norm.femaleRfd200PctBw * sexMult) / 100) * bw),
      pullupMaxAddedKg: Math.max(
        0,
        Number((((norm.femalePullupPctBw * sexMult - 100) / 100) * bw).toFixed(1)),
      ),
      wPrimeKgSec: Math.round(((norm.femaleWPrimePctBwSec * sexMult) / 100) * bw),
    }));
    setSaveBenchmark(true);
  };

  const updateBenchField = <K extends keyof typeof benchDraft>(
    key: K,
    value: (typeof benchDraft)[K],
  ) => {
    setBenchDraft((prev) => ({ ...prev, [key]: value }));
    setSaveBenchmark(true);
  };

  const handleInjuryChipClick = (chip: string) => {
    if (chip === 'No current pain') {
      setDraft((prev) => ({ ...prev, injuryNotes: 'No current pain' }));
      return;
    }
    setDraft((prev) => {
      const current = prev.injuryNotes.trim();
      if (!current || current === 'No current pain') {
        return { ...prev, injuryNotes: chip };
      }
      if (current.toLowerCase().includes(chip.toLowerCase())) {
        return prev;
      }
      return { ...prev, injuryNotes: `${current}; ${chip}` };
    });
  };

  const handleFinish = () => {
    const { id: _unusedId, ...restDraft } = draft;
    const cleanedProfile: Omit<AthleteProfile, 'id'> = {
      ...restDraft,
      name: draft.name.trim() || athlete.name,
      primaryDiscipline,
      sittingHeightCm: isYouth ? draft.sittingHeightCm : undefined,
      preferredTrainingDays: selectedDays,
      injuryNotes: draft.injuryNotes.trim(),
    };

    const optionalBenchmark: Omit<BenchmarkTest, 'id'> | undefined = saveBenchmark
      ? {
          date: benchDraft.date,
          maxHang7sKg: Number(benchDraft.maxHang7sKg),
          maxHangEdgeMm: Number(benchDraft.maxHangEdgeMm),
          rfd200msKgPerSec: Number(benchDraft.rfd200msKgPerSec),
          pullupMaxAddedKg: Number(benchDraft.pullupMaxAddedKg),
          criticalForceKg: Number(benchDraft.criticalForceKg),
          wPrimeKgSec: Number(benchDraft.wPrimeKgSec),
          shoulderMobilityScore: Number(benchDraft.shoulderMobilityScore),
          hipMobilityScore: Number(benchDraft.hipMobilityScore),
          notes: 'Baseline set via Guided Setup Wizard',
        }
      : undefined;

    onComplete({
      profile: cleanedProfile,
      goalType,
      targetBoulderIrcra: showBoulder ? targetBoulderIrcra : undefined,
      targetLeadIrcra: showLead ? targetLeadIrcra : undefined,
      competitionName: goalType === 'competition' ? competitionName.trim() || undefined : undefined,
      targetDate: targetDate || undefined,
      optionalBenchmark,
    });
  };

  const phvPhaseLabel =
    safety.phvStatus === 'pre_phv'
      ? 'Pre-PHV (Before Growth Spurt)'
      : safety.phvStatus === 'circa_phv'
        ? 'Circa-PHV (Peak Growth Spurt)'
        : 'Post-PHV (Past Peak Growth)';

  const phvTeenSummary =
    safety.phvStatus === 'circa_phv'
      ? 'Your bones are growing fast right now, so growth plates in your fingers need extra care. We automatically skip heavy full-crimp hangs and double-dyno campus moves.'
      : safety.phvStatus === 'pre_phv'
        ? 'You are ahead of your main growth spurt. We focus on movement skill, open-hand strength, and safe progression with plenty of rest.'
        : 'You are past your peak growth spurt, so your tendons and bones can handle more structured strength work while keeping >=48h finger recovery.';

  const injuryChips = isYouth ? YOUTH_INJURY_NOTE_CHIPS : ADULT_INJURY_NOTE_CHIPS;
  const progressPct = (step / WIZARD_STEPS.length) * 100;

  return (
    <section
      aria-label="Guided Athlete Setup Wizard"
      className="telemetry-card p-5 sm:p-6 space-y-5 border-2 border-[var(--accent-lead-border)]"
    >
      {/* Wizard Top Bar + Progress */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-mono-telemetry uppercase tracking-wider text-[var(--accent-lead)]">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Step {step} of 5 · Guided Profile Setup</span>
            </div>
            <h2 className="font-display text-xl font-bold text-[var(--text-primary)]">
              {WIZARD_STEPS[step - 1].title}
            </h2>
          </div>

          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cancel</span>
          </button>
        </div>

        {/* Visual Progress Bar */}
        <div className="h-2 w-full rounded-full bg-[var(--bg-surface-muted)] overflow-hidden">
          <div
            className="h-full rounded-full bg-[var(--accent-lead)] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Clickable Step Pills */}
        <nav aria-label="Setup steps" className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {WIZARD_STEPS.map((s) => {
            const Icon = s.icon;
            const isActive = step === s.number;
            const isCompleted = step > s.number;
            return (
              <button
                key={s.number}
                type="button"
                onClick={() => setStep(s.number)}
                aria-current={isActive ? 'step' : undefined}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors cursor-pointer ${
                  isActive
                    ? 'border-[var(--accent-lead)] bg-[var(--accent-lead-soft)] text-[var(--accent-lead)]'
                    : isCompleted
                      ? 'border-[var(--accent-optimal-border)] bg-[var(--accent-optimal-soft)] text-[var(--accent-optimal)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-mono-telemetry ${
                    isActive
                      ? 'bg-[var(--accent-lead)] text-white'
                      : isCompleted
                        ? 'bg-[var(--accent-optimal)] text-white'
                        : 'bg-[var(--bg-surface-muted)] text-[var(--text-muted)]'
                  }`}
                >
                  {isCompleted ? <Check className="h-3 w-3" aria-hidden="true" /> : s.number}
                </span>
                <span className="truncate flex items-center gap-1">
                  <Icon className="h-3.5 w-3.5 shrink-0 hidden md:inline" aria-hidden="true" />
                  {s.title}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* STEP 1: Biometrics & Age */}
      {step === 1 && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] p-3.5 text-xs text-[var(--text-primary)] leading-relaxed">
            {isYouth ? (
              <>
                <strong>Why we ask this:</strong> Age and height let us estimate your{' '}
                <TermTooltip termId="phv" showIcon>
                  PHV growth stage
                </TermTooltip>{' '}
                so we protect developing finger growth plates. Weight is used{' '}
                <strong>only</strong> to calculate strength-to-bodyweight percentages—never for
                weight loss.
              </>
            ) : (
              <>
                <strong>Why we ask this:</strong> Age calibrates your{' '}
                <strong>{ageGroupLabel}</strong> tendon recovery spacing and warm-up progression
                with zero growth-plate restrictions. Weight is used <strong>only</strong> to
                calculate strength-to-bodyweight percentages—never for weight loss.
              </>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="wiz-name"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                >
                  Your Name
                </label>
                <input
                  id="wiz-name"
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="wiz-sex"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                >
                  {isYouth ? 'Sex (for PHV growth formula)' : 'Sex (for norms & REDs)'}
                </label>
                <select
                  id="wiz-sex"
                  value={draft.sex}
                  onChange={(e) =>
                    setDraft({ ...draft, sex: e.target.value as 'female' | 'male' })
                  }
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="wiz-age"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                >
                  Age (years, 8–85)
                </label>
                <input
                  id="wiz-age"
                  type="number"
                  step="0.5"
                  min={8}
                  max={85}
                  value={draft.age}
                  onChange={(e) => setDraft({ ...draft, age: Number(e.target.value) })}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry text-[var(--text-primary)]"
                />
              </div>

              <div>
                <label
                  htmlFor="wiz-height"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                >
                  Standing Height (cm)
                </label>
                <input
                  id="wiz-height"
                  type="number"
                  step="0.5"
                  min={100}
                  max={220}
                  value={draft.heightCm}
                  onChange={(e) => setDraft({ ...draft, heightCm: Number(e.target.value) })}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry text-[var(--text-primary)]"
                />
              </div>

              <div>
                <label
                  htmlFor="wiz-weight"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                >
                  Body Weight (kg)
                </label>
                <input
                  id="wiz-weight"
                  type="number"
                  step="0.5"
                  min={25}
                  max={150}
                  value={draft.weightKg}
                  onChange={(e) => setDraft({ ...draft, weightKg: Number(e.target.value) })}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry text-[var(--text-primary)]"
                />
              </div>

              {isYouth && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label
                      htmlFor="wiz-sitting"
                      className="block text-xs font-medium text-[var(--text-secondary)]"
                    >
                      Sitting Height (cm, optional)
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowSittingTip((v) => !v)}
                      className="text-[11px] font-semibold text-[var(--accent-lead)] hover:underline cursor-pointer"
                    >
                      {showSittingTip ? 'Hide tip' : 'How to measure sitting height'}
                    </button>
                  </div>
                  <input
                    id="wiz-sitting"
                    type="number"
                    step="0.5"
                    min={50}
                    max={120}
                    value={draft.sittingHeightCm ?? ''}
                    placeholder="Optional (improves PHV accuracy)"
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        sittingHeightCm: e.target.value ? Number(e.target.value) : undefined,
                      })
                    }
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry text-[var(--text-primary)]"
                  />
                </div>
              )}

              {isYouth && showSittingTip && (
                <div className="sm:col-span-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3 text-xs text-[var(--text-secondary)] leading-relaxed">
                  <strong>How to measure sitting height:</strong> Sit upright on a flat chair or
                  box with your back and hips flat against a wall, feet resting on the floor. Have
                  someone measure straight up from the seat surface to the very top of your head.
                </div>
              )}
            </div>

            {/* Right Card: Live PHV Preview (Youth) OR Adult/Masters Tendon & Recovery Profile */}
            {isYouth ? (
              <div className="lg:col-span-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <Ruler className="h-4 w-4 text-[var(--accent-boulder)]" aria-hidden="true" />
                  <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                    Live <TermTooltip termId="phv">PHV</TermTooltip> Growth Preview
                  </h3>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                    <div className="text-[10px] uppercase text-[var(--text-muted)]">
                      <TermTooltip termId="maturity_offset">Maturity Offset</TermTooltip>
                    </div>
                    <div className="font-mono-telemetry text-lg font-bold text-[var(--text-primary)]">
                      {maturityOffset >= 0 ? '+' : ''}
                      {maturityOffset.toFixed(2)} yrs
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                    <div className="text-[10px] uppercase text-[var(--text-muted)]">
                      <TermTooltip termId="epiphyseal_risk">Growth-Plate Risk</TermTooltip>
                    </div>
                    <div
                      className={`font-mono-telemetry text-sm font-bold uppercase mt-1 ${
                        safety.epiphysealRiskLevel === 'high'
                          ? 'text-[var(--accent-risk)]'
                          : safety.epiphysealRiskLevel === 'moderate'
                            ? 'text-[var(--accent-warning)]'
                            : 'text-[var(--accent-optimal)]'
                      }`}
                    >
                      {safety.epiphysealRiskLevel}
                    </div>
                  </div>
                </div>

                <div className="text-xs font-semibold text-[var(--accent-lead)]">
                  {phvPhaseLabel}
                </div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {phvTeenSummary}
                </p>
              </div>
            ) : (
              <div className="lg:col-span-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-[var(--accent-optimal)]" aria-hidden="true" />
                  <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                    {isMasters
                      ? 'Masters Tendon & Recovery Profile'
                      : 'Adult Tendon & Recovery Profile'}
                  </h3>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                    <div className="text-[10px] uppercase text-[var(--text-muted)]">Age Group</div>
                    <div className="font-mono-telemetry text-sm font-bold text-[var(--accent-lead)] mt-0.5">
                      {ageGroupLabel}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                    <div className="text-[10px] uppercase text-[var(--text-muted)]">
                      Finger Tendon Spacing
                    </div>
                    <div className="font-mono-telemetry text-sm font-bold text-[var(--accent-optimal)] mt-0.5">
                      {isMasters ? '48–72h' : '≥48h'}
                    </div>
                  </div>
                </div>

                <ul className="space-y-1.5 text-xs text-[var(--text-secondary)] leading-relaxed list-disc pl-4">
                  <li>
                    <strong className="text-[var(--text-primary)]">Zero growth-plate blocks:</strong>{' '}
                    Full access to structured adult finger-strength and power progressions.
                  </li>
                  <li>
                    <strong className="text-[var(--text-primary)]">Warm-up &amp; tendon care:</strong>{' '}
                    {isMasters
                      ? '15–20 min progressive finger warm-up, 48–72h between max finger sessions, and tendon collagen longevity bias.'
                      : '10–15 min progressive finger warm-up and ≥48h spacing between maximal finger sessions to protect A2/A4 pulleys.'}
                  </li>
                  {(draft.sex === 'female' || draft.trainingHoursPerWeek >= 14) && (
                    <li>
                      <strong className="text-[var(--text-primary)]">
                        IOC 2023 <TermTooltip termId="reds">REDs</TermTooltip> active:
                      </strong>{' '}
                      Zero weight-loss or caloric-deficit prescriptions; fueling prioritized around
                      high-intensity sessions.
                    </li>
                  )}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      {/* STEP 2: Discipline & Grades */}
      {step === 2 && (
        <div className="space-y-4">
          {/* Primary Discipline Selector */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <Compass className="h-3.5 w-3.5 text-[var(--accent-lead)]" aria-hidden="true" />
              <span>Primary Discipline</span>
            </div>
            <div
              className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
              role="radiogroup"
              aria-label="Primary climbing discipline"
            >
              {DISCIPLINE_OPTIONS.map((opt) => {
                const active = primaryDiscipline === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => handleSelectDiscipline(opt.id)}
                    className={`rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--accent-lead)] bg-[var(--accent-lead-soft)] text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[var(--text-primary)]">
                        {opt.label}
                      </span>
                      {active && (
                        <Check
                          className="h-3.5 w-3.5 shrink-0 text-[var(--accent-lead)]"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-1 leading-snug">
                      {opt.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Compact Goal Target Selector */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                <Target className="h-3.5 w-3.5 text-[var(--accent-boulder)]" aria-hidden="true" />
                <span>Goal Focus &amp; Target Grade</span>
              </div>
              <div className="inline-flex rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-0.5">
                <button
                  type="button"
                  onClick={() => setGoalType('difficulty_grade')}
                  aria-pressed={goalType === 'difficulty_grade'}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                    goalType === 'difficulty_grade'
                      ? 'bg-[var(--accent-lead)] text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Grade Progression
                </button>
                <button
                  type="button"
                  onClick={() => setGoalType('competition')}
                  aria-pressed={goalType === 'competition'}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                    goalType === 'competition'
                      ? 'bg-[var(--accent-lead)] text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Competition Prep
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {showBoulder && (
                <div>
                  <label
                    htmlFor="wiz-target-boulder"
                    className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1"
                  >
                    Target Boulder Grade
                  </label>
                  <select
                    id="wiz-target-boulder"
                    value={targetBoulderIrcra}
                    onChange={(e) => setTargetBoulderIrcra(Number(e.target.value))}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-mono-telemetry text-[var(--text-primary)]"
                  >
                    {IRCRA_GRADE_TABLE.map((g) => (
                      <option key={g.ircra} value={g.ircra}>
                        {ircraToGradeLabel(g.ircra, boulderScale)} (IRCRA {g.ircra})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {showLead && (
                <div>
                  <label
                    htmlFor="wiz-target-lead"
                    className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1"
                  >
                    Target Lead Grade
                  </label>
                  <select
                    id="wiz-target-lead"
                    value={targetLeadIrcra}
                    onChange={(e) => setTargetLeadIrcra(Number(e.target.value))}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-mono-telemetry text-[var(--text-primary)]"
                  >
                    {IRCRA_GRADE_TABLE.map((g) => (
                      <option key={g.ircra} value={g.ircra}>
                        {ircraToGradeLabel(g.ircra, leadScale)} (IRCRA {g.ircra})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {goalType === 'competition' && (
                <>
                  <div>
                    <label
                      htmlFor="wiz-comp-name"
                      className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1"
                    >
                      Competition Name
                    </label>
                    <input
                      id="wiz-comp-name"
                      type="text"
                      value={competitionName}
                      onChange={(e) => setCompetitionName(e.target.value)}
                      placeholder="e.g. Regional Boulder Open"
                      className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="wiz-target-date"
                      className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1"
                    >
                      Target Date
                    </label>
                    <input
                      id="wiz-target-date"
                      type="date"
                      value={targetDate}
                      onChange={(e) => setTargetDate(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-mono-telemetry text-[var(--text-primary)]"
                    />
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--accent-boulder-border)] bg-[var(--accent-boulder-soft)] p-3.5 text-xs text-[var(--text-primary)] leading-relaxed">
            <strong>Redpoint vs. Flash/Onsight:</strong> Your{' '}
            <TermTooltip termId="flash_onsight_rp" showIcon>
              Redpoint
            </TermTooltip>{' '}
            is the hardest grade you&apos;ve climbed after working the moves. Your{' '}
            <strong>{primaryDiscipline === 'boulder' ? 'Flash' : primaryDiscipline === 'lead' ? 'Onsight' : 'Flash / Onsight'}</strong>{' '}
            is what you can climb on your very first try. Comparing the two helps us balance
            strength vs. route-reading skill.
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {showBoulder && (
              <>
                <div>
                  <label
                    htmlFor="wiz-boulder-rp"
                    className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                  >
                    Hardest Indoor Boulder (Redpoint)
                  </label>
                  <select
                    id="wiz-boulder-rp"
                    value={draft.currentBoulderIrcra}
                    onChange={(e) => {
                      const nextVal = Number(e.target.value);
                      setDraft({ ...draft, currentBoulderIrcra: nextVal });
                      if (targetBoulderIrcra <= nextVal) {
                        setTargetBoulderIrcra(Math.min(32, nextVal + 1));
                      }
                    }}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry text-[var(--text-primary)]"
                  >
                    {IRCRA_GRADE_TABLE.map((g) => (
                      <option key={g.ircra} value={g.ircra}>
                        {ircraToGradeLabel(g.ircra, boulderScale)} (IRCRA {g.ircra})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="wiz-boulder-flash"
                    className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                  >
                    First-Try Indoor Boulder (Flash)
                  </label>
                  <select
                    id="wiz-boulder-flash"
                    value={draft.flashBoulderIrcra}
                    onChange={(e) =>
                      setDraft({ ...draft, flashBoulderIrcra: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry text-[var(--text-primary)]"
                  >
                    {IRCRA_GRADE_TABLE.map((g) => (
                      <option key={g.ircra} value={g.ircra}>
                        {ircraToGradeLabel(g.ircra, boulderScale)} (IRCRA {g.ircra})
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            {showLead && (
              <>
                <div>
                  <label
                    htmlFor="wiz-lead-rp"
                    className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                  >
                    Hardest Indoor Lead Route (Redpoint)
                  </label>
                  <select
                    id="wiz-lead-rp"
                    value={draft.currentLeadIrcra}
                    onChange={(e) => {
                      const nextVal = Number(e.target.value);
                      setDraft({ ...draft, currentLeadIrcra: nextVal });
                      if (targetLeadIrcra <= nextVal) {
                        setTargetLeadIrcra(Math.min(32, nextVal + 1));
                      }
                    }}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry text-[var(--text-primary)]"
                  >
                    {IRCRA_GRADE_TABLE.map((g) => (
                      <option key={g.ircra} value={g.ircra}>
                        {ircraToGradeLabel(g.ircra, leadScale)} (IRCRA {g.ircra})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="wiz-lead-os"
                    className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                  >
                    First-Try Indoor Lead Route (Onsight)
                  </label>
                  <select
                    id="wiz-lead-os"
                    value={draft.onsightLeadIrcra}
                    onChange={(e) =>
                      setDraft({ ...draft, onsightLeadIrcra: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry text-[var(--text-primary)]"
                  >
                    {IRCRA_GRADE_TABLE.map((g) => (
                      <option key={g.ircra} value={g.ircra}>
                        {ircraToGradeLabel(g.ircra, leadScale)} (IRCRA {g.ircra})
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            <div>
              <label
                htmlFor="wiz-years"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
              >
                Years Climbing
              </label>
              <input
                id="wiz-years"
                type="number"
                step="0.5"
                min={0}
                max={60}
                value={draft.yearsClimbing}
                onChange={(e) => setDraft({ ...draft, yearsClimbing: Number(e.target.value) })}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry text-[var(--text-primary)]"
              />
            </div>
          </div>

          {/* Live Flash vs Redpoint Feedback */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 text-xs space-y-1">
            <div className="font-semibold text-[var(--text-primary)]">
              Flash vs. Redpoint Check (<TermTooltip termId="ircra">IRCRA</TermTooltip> gap:{' '}
              {showBoulder && `Boulder ${flashAnalysis.boulderDeltaIrcra}`}
              {showBoulder && showLead && ', '}
              {showLead && `Lead ${flashAnalysis.leadDeltaIrcra}`})
            </div>
            <p className="text-[var(--text-secondary)] leading-relaxed">{flashAnalysis.summary}</p>
          </div>
        </div>
      )}

      {/* STEP 3: Weekly Schedule & Gym Equipment */}
      {step === 3 && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--accent-optimal-border)] bg-[var(--accent-optimal-soft)] p-3.5 text-xs text-[var(--text-primary)] leading-relaxed">
            <strong>Smart Finger-Safe Scheduling:</strong> Pick the days you actually climb. Your
            Training Plan automatically matches these days and spaces hard finger sessions at least{' '}
            <strong>{isMasters ? '48–72 hours apart' : '48 hours apart'}</strong> so tendons
            recover stronger.
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Preferred Training Days (Mon–Sun)
                </span>
                <span className="text-[11px] font-mono-telemetry text-[var(--text-muted)]">
                  Pick 2–6 days
                </span>
              </div>

              <div
                className="grid grid-cols-7 gap-1.5"
                role="group"
                aria-label="Wizard preferred training days"
              >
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
                      className={`rounded-lg border py-2 text-xs font-semibold transition-colors ${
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
                  {selectedDays.length} days/wk
                </span>{' '}
                · Rest {restDayLabels.length === 1 ? 'day' : 'days'}:{' '}
                <span className="font-semibold text-[var(--text-primary)]">
                  {restDayLabels.join(', ')}
                </span>{' '}
                · High/Low/Prehab finger-safe rhythm
              </p>
            </div>

            <div className="lg:col-span-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 space-y-2">
              <label
                htmlFor="wiz-hours"
                className="block text-xs font-semibold text-[var(--text-primary)]"
              >
                Total Climbing &amp; Training Hours / Week
              </label>
              <input
                id="wiz-hours"
                type="number"
                step="0.5"
                min={1}
                max={35}
                value={draft.trainingHoursPerWeek}
                onChange={(e) =>
                  setDraft({ ...draft, trainingHoursPerWeek: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm font-mono-telemetry text-[var(--text-primary)]"
              />
              <p className="text-[11px] text-[var(--text-muted)]">
                Includes gym sessions, warm-ups, and hangboard/strength work.
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              Gym &amp; Home Equipment Access (tap all that you have)
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {EQUIPMENT_OPTIONS.map((item) => {
                const active = draft.equipmentAccess.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => toggleEquipment(item.id)}
                    aria-pressed={active}
                    className={`rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--accent-boulder)] bg-[var(--accent-boulder-soft)] text-[var(--text-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold">{item.label}</span>
                      {active && (
                        <Check
                          className="h-3.5 w-3.5 shrink-0 text-[var(--accent-boulder)]"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] mt-0.5">{item.hint}</div>
                  </button>
                );
              })}
            </div>

            {draft.primaryDiscipline !== 'lead' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <div>
                  <label htmlFor="wiz-preferred-board" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Preferred Board
                  </label>
                  <select
                    id="wiz-preferred-board"
                    value={draft.preferredBoard ?? 'auto'}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        preferredBoard: e.target.value as 'auto' | ClimbingBoardType,
                      }))
                    }
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  >
                    <option value="auto">Auto (Kilterboard Preferred)</option>
                    <option value="kilterboard">Kilterboard (Adjustable)</option>
                    <option value="moonboard">MoonBoard (40° Fixed)</option>
                    <option value="spraywall">Spray Wall</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="wiz-kilter-angle" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Kilterboard Angle
                  </label>
                  <select
                    id="wiz-kilter-angle"
                    value={
                      typeof draft.kilterAngleDeg === 'number' && Number.isFinite(draft.kilterAngleDeg)
                        ? String(draft.kilterAngleDeg)
                        : 'auto'
                    }
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        kilterAngleDeg: e.target.value === 'auto' ? undefined : Number(e.target.value),
                      }))
                    }
                    disabled={draft.preferredBoard === 'moonboard' || draft.preferredBoard === 'spraywall'}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] disabled:opacity-50"
                  >
                    <option value="auto">Auto (by climber ability)</option>
                    {[15, 20, 25, 30, 35, 40, 45, 50, 55, 60].map((deg) => (
                      <option key={deg} value={String(deg)}>
                        {deg}°
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* STEP 4: Strength & Mobility Baseline */}
      {step === 4 && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] p-3.5">
            <div className="text-xs text-[var(--text-primary)] leading-relaxed">
              <strong>Don&apos;t have force-gauge or hangboard test numbers yet?</strong> No worries!
              Click the estimator button to fill realistic starting numbers from your{' '}
              <strong>{disciplineOption.label}</strong> grade, sex, and body weight, then tweak
              anything you already know.
            </div>
            <button
              type="button"
              onClick={handleEstimateBenchmarks}
              className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-boulder)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90 transition-opacity cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Estimate Starting Numbers from My Grades</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label
                htmlFor="wiz-hang"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
              >
                <TermTooltip termId="max_hang">7s Max Hang</TermTooltip> (total kg)
              </label>
              <input
                id="wiz-hang"
                type="number"
                step="0.5"
                value={benchDraft.maxHang7sKg}
                onChange={(e) => updateBenchField('maxHang7sKg', Number(e.target.value))}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry text-[var(--text-primary)]"
              />
              <span className="text-[10px] text-[var(--text-muted)]">
                Bodyweight + added weight held 7s
              </span>
            </div>

            <div>
              <label
                htmlFor="wiz-edge"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
              >
                Edge Depth (mm)
              </label>
              <input
                id="wiz-edge"
                type="number"
                min={8}
                max={35}
                value={benchDraft.maxHangEdgeMm}
                onChange={(e) => updateBenchField('maxHangEdgeMm', Number(e.target.value))}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry text-[var(--text-primary)]"
              />
              <span className="text-[10px] text-[var(--text-muted)]">
                Standard is 20mm half-crimp
              </span>
            </div>

            <div>
              <label
                htmlFor="wiz-cf"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
              >
                <TermTooltip termId="critical_force">Critical Force</TermTooltip> (kg)
              </label>
              <input
                id="wiz-cf"
                type="number"
                step="0.5"
                value={benchDraft.criticalForceKg}
                onChange={(e) => updateBenchField('criticalForceKg', Number(e.target.value))}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry text-[var(--text-primary)]"
              />
              <span className="text-[10px] text-[var(--text-muted)]">
                Sustainable forearm endurance force
              </span>
            </div>

            <div>
              <label
                htmlFor="wiz-rfd"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
              >
                <TermTooltip termId="rfd">RFD 200ms</TermTooltip> (kg/s)
              </label>
              <input
                id="wiz-rfd"
                type="number"
                value={benchDraft.rfd200msKgPerSec}
                onChange={(e) => updateBenchField('rfd200msKgPerSec', Number(e.target.value))}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry text-[var(--text-primary)]"
              />
              <span className="text-[10px] text-[var(--text-muted)]">
                Explosive finger snap speed
              </span>
            </div>

            <div>
              <label
                htmlFor="wiz-wprime"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
              >
                <TermTooltip termId="w_prime">W&apos;</TermTooltip> Impulse (kg·s)
              </label>
              <input
                id="wiz-wprime"
                type="number"
                value={benchDraft.wPrimeKgSec}
                onChange={(e) => updateBenchField('wPrimeKgSec', Number(e.target.value))}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry text-[var(--text-primary)]"
              />
              <span className="text-[10px] text-[var(--text-muted)]">
                Anaerobic reserve above Critical Force
              </span>
            </div>

            <div>
              <label
                htmlFor="wiz-pullup"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
              >
                Pull-up Added Weight (kg)
              </label>
              <input
                id="wiz-pullup"
                type="number"
                step="0.5"
                value={benchDraft.pullupMaxAddedKg}
                onChange={(e) => updateBenchField('pullupMaxAddedKg', Number(e.target.value))}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry text-[var(--text-primary)]"
              />
              <span className="text-[10px] text-[var(--text-muted)]">
                Extra kg added for 1–2 rep max
              </span>
            </div>

            <div>
              <label
                htmlFor="wiz-sh-mob"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
              >
                Shoulder Mobility (1–10)
              </label>
              <input
                id="wiz-sh-mob"
                type="number"
                min={1}
                max={10}
                value={benchDraft.shoulderMobilityScore}
                onChange={(e) =>
                  updateBenchField('shoulderMobilityScore', Number(e.target.value))
                }
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry text-[var(--text-primary)]"
              />
              <span className="text-[10px] text-[var(--text-muted)]">
                Overhead reach &amp; scapular control
              </span>
            </div>

            <div>
              <label
                htmlFor="wiz-hip-mob"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
              >
                Hip Mobility (1–10)
              </label>
              <input
                id="wiz-hip-mob"
                type="number"
                min={1}
                max={10}
                value={benchDraft.hipMobilityScore}
                onChange={(e) => updateBenchField('hipMobilityScore', Number(e.target.value))}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry text-[var(--text-primary)]"
              />
              <span className="text-[10px] text-[var(--text-muted)]">
                High-step &amp; turnout range
              </span>
            </div>
          </div>

          <label className="inline-flex items-center gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)] cursor-pointer">
            <input
              type="checkbox"
              checked={saveBenchmark}
              onChange={(e) => setSaveBenchmark(e.target.checked)}
              className="h-4 w-4 rounded accent-[var(--accent-optimal)]"
            />
            <span>Save these numbers as my starting Benchmark Test</span>
          </label>
        </div>
      )}

      {/* STEP 5: Review & Launch */}
      {step === 5 && (
        <div className="space-y-4">
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              Quick-Add Injury &amp; Joint Notes (e.g.{' '}
              <TermTooltip termId="a2_pulley">A2 Pulley</TermTooltip>)
            </div>
            <div className="flex flex-wrap gap-2">
              {injuryChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => handleInjuryChipClick(chip)}
                  className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  + {chip}
                </button>
              ))}
            </div>
            <input
              id="wiz-injury-notes"
              type="text"
              value={draft.injuryNotes}
              onChange={(e) => setDraft({ ...draft, injuryNotes: e.target.value })}
              placeholder={
                isYouth
                  ? 'Any finger, elbow, shoulder, or growth-plate notes...'
                  : 'Any finger pulley, elbow, shoulder, or tendon notes...'
              }
              aria-label="Injury and joint history notes"
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm text-[var(--text-primary)]"
            />
          </div>

          {/* Review Summary */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono-telemetry uppercase text-[var(--text-muted)]">
                  {isYouth ? 'Athlete & PHV Stage' : 'Athlete & Recovery Profile'}
                </span>
                <span className="rounded-md border border-[var(--accent-boulder-border)] bg-[var(--accent-boulder-soft)] px-2 py-0.5 text-[10px] font-mono-telemetry font-semibold uppercase text-[var(--accent-boulder)]">
                  {disciplineOption.label}
                </span>
              </div>
              <div className="text-sm font-bold text-[var(--text-primary)]">
                {draft.name || 'Athlete'} · Age {draft.age}
              </div>
              <div className="text-xs text-[var(--accent-lead)] font-semibold">
                {isYouth
                  ? `${phvPhaseLabel} (${maturityOffset >= 0 ? '+' : ''}${maturityOffset.toFixed(2)}y)`
                  : `${ageGroupLabel} · ${isMasters ? '48–72h' : '≥48h'} tendon spacing`}
              </div>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 space-y-1">
              <div className="text-[10px] font-mono-telemetry uppercase text-[var(--text-muted)]">
                Grades &amp; Target ({goalType === 'competition' ? 'Competition' : 'Grade Goal'})
              </div>
              {showBoulder && (
                <div className="text-xs text-[var(--text-primary)]">
                  Boulder:{' '}
                  <strong className="font-mono-telemetry">
                    {ircraToGradeLabel(draft.currentBoulderIrcra, boulderScale)}
                  </strong>{' '}
                  (Flash {ircraToGradeLabel(draft.flashBoulderIrcra, boulderScale)}) →{' '}
                  <strong className="font-mono-telemetry text-[var(--accent-boulder)]">
                    {ircraToGradeLabel(targetBoulderIrcra, boulderScale)}
                  </strong>
                </div>
              )}
              {showLead && (
                <div className="text-xs text-[var(--text-primary)]">
                  Lead:{' '}
                  <strong className="font-mono-telemetry">
                    {ircraToGradeLabel(draft.currentLeadIrcra, leadScale)}
                  </strong>{' '}
                  (Onsight {ircraToGradeLabel(draft.onsightLeadIrcra, leadScale)}) →{' '}
                  <strong className="font-mono-telemetry text-[var(--accent-lead)]">
                    {ircraToGradeLabel(targetLeadIrcra, leadScale)}
                  </strong>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 space-y-1">
              <div className="text-[10px] font-mono-telemetry uppercase text-[var(--text-muted)]">
                Agreed Schedule
              </div>
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                {selectedDayLabels.join(', ')} ({selectedDays.length} days/wk ·{' '}
                {draft.trainingHoursPerWeek}h)
              </div>
              <div className="text-xs text-[var(--text-secondary)]">
                Rest: {restDayLabels.join(', ')}
              </div>
            </div>
          </div>

          {/* Live Active Safety Guardrails */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              {isYouth ? (
                <>
                  Active Youth &amp; <TermTooltip termId="reds">REDs</TermTooltip> Safety Guardrails
                </>
              ) : (
                'Active Safety Guardrails'
              )}
            </div>
            <div className="space-y-2">
              {safety.activeRules.map((rule) => {
                const isCrit = rule.severity === 'critical';
                const isWarn = rule.severity === 'warning';
                const Icon = isCrit ? AlertOctagon : isWarn ? AlertTriangle : Info;
                const style = isCrit
                  ? 'border-[var(--accent-risk-border)] bg-[var(--accent-risk-soft)]'
                  : isWarn
                    ? 'border-[var(--accent-warning-border)] bg-[var(--accent-warning-soft)]'
                    : 'border-[var(--accent-optimal-border)] bg-[var(--accent-optimal-soft)]';
                const iconColor = isCrit
                  ? 'text-[var(--accent-risk)]'
                  : isWarn
                    ? 'text-[var(--accent-warning)]'
                    : 'text-[var(--accent-optimal)]';

                return (
                  <div
                    key={rule.id}
                    className={`rounded-xl border p-3 flex items-start gap-2.5 ${style}`}
                  >
                    <Icon className={`h-4 w-4 shrink-0 mt-0.5 ${iconColor}`} aria-hidden="true" />
                    <div className="space-y-0.5">
                      <div className="text-xs font-bold text-[var(--text-primary)]">{rule.title}</div>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        {rule.detail}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Starting Fresh Callout */}
          <div className="rounded-xl border-2 border-[var(--accent-warning-border)] bg-[var(--accent-warning-soft)] p-3.5 flex items-start gap-2.5 text-xs text-[var(--text-primary)] leading-relaxed">
            <AlertTriangle
              className="h-4 w-4 shrink-0 mt-0.5 text-[var(--accent-warning)]"
              aria-hidden="true"
            />
            <div>
              <strong>Starting Fresh:</strong> Completing setup erases all Maya Chen demo session
              logs, readiness check-ins, and demo benchmarks, and builds your personal training
              plan.
            </div>
          </div>
        </div>
      )}

      {/* Wizard Footer Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back</span>
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl px-3 py-2 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            Cancel
          </button>
        </div>

        {step < 5 ? (
          <button
            type="button"
            onClick={() => setStep((s) => Math.min(5, s + 1))}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-lead)] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 transition-opacity cursor-pointer"
          >
            <span>Next</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            onClick={handleFinish}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-optimal)] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Finish &amp; Launch Personal Plan</span>
          </button>
        )}
      </div>
    </section>
  );
}

export default ProfileSetupWizard;
