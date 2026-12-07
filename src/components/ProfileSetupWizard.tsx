import { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Dumbbell,
  Info,
  Ruler,
  ShieldCheck,
  Sparkles,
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
  DailyReadiness,
  GradeScale,
  LoadDataPoint,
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

const EQUIPMENT_OPTIONS: { id: string; label: string; hint: string }[] = [
  { id: '20mm_hangboard', label: '20mm Hangboard', hint: 'Standard fingerboard edge' },
  { id: '15mm_hangboard', label: '15mm Hangboard', hint: 'Smaller crimp edge' },
  { id: 'loading_pin', label: 'Loading Pin', hint: 'For weighted hangs / pulls' },
  { id: 'force_gauge', label: 'Force Gauge / Tindeq', hint: 'Live kg force & RFD' },
  { id: 'kilter_board', label: 'Kilter / System Board', hint: 'Angle-adjustable board' },
  { id: 'spray_wall', label: 'Spray Wall', hint: 'Dense holds for circuits' },
  { id: 'lead_wall', label: 'Lead Wall', hint: 'Roped endurance climbing' },
  { id: 'pullup_bar', label: 'Pull-up Bar', hint: 'Pulling strength & core' },
];

const INJURY_NOTE_CHIPS = [
  'No current pain',
  'Mild A2 pulley sensitivity',
  'Elbow or shoulder tightness',
  'Growth-related joint soreness',
] as const;

const WIZARD_STEPS = [
  { number: 1, title: 'About You & Growth', icon: User },
  { number: 2, title: 'Climbing Level', icon: TrendingUp },
  { number: 3, title: 'Schedule & Gear', icon: Calendar },
  { number: 4, title: 'Strength Baseline', icon: Dumbbell },
  { number: 5, title: 'Safety & Sync', icon: ShieldCheck },
] as const;

export interface ProfileSetupWizardProps {
  athlete: AthleteProfile;
  gradeScale: GradeScale;
  latestBenchmark?: BenchmarkTest;
  loadSeries: LoadDataPoint[];
  latestReadiness?: DailyReadiness;
  onComplete: (
    updatedProfile: AthleteProfile,
    optionalNewBenchmark?: Omit<BenchmarkTest, 'id'>,
  ) => void;
  onCancel: () => void;
}

export function ProfileSetupWizard({
  athlete,
  gradeScale,
  latestBenchmark,
  loadSeries,
  latestReadiness,
  onComplete,
  onCancel,
}: ProfileSetupWizardProps) {
  const [step, setStep] = useState<number>(1);
  const [draft, setDraft] = useState<AthleteProfile>({
    ...athlete,
    preferredTrainingDays:
      athlete.preferredTrainingDays && athlete.preferredTrainingDays.length >= 2
        ? [...athlete.preferredTrainingDays].sort((a, b) => a - b)
        : [...DEFAULT_TRAINING_DAYS],
    equipmentAccess: [...(athlete.equipmentAccess ?? [])],
  });
  const [showSittingTip, setShowSittingTip] = useState(false);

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
    const targetIrcra = Math.round((draft.currentBoulderIrcra + draft.currentLeadIrcra) / 2);
    const norm = getBenchmarkForIrcra(targetIrcra);
    const bw = Math.max(25, draft.weightKg);

    setBenchDraft((prev) => ({
      ...prev,
      maxHang7sKg: Number(((norm.femaleMaxHangPctBw / 100) * bw).toFixed(1)),
      criticalForceKg: Number(((norm.femaleCfPctBw / 100) * bw).toFixed(1)),
      rfd200msKgPerSec: Math.round((norm.femaleRfd200PctBw / 100) * bw),
      pullupMaxAddedKg: Math.max(
        0,
        Number((((norm.femalePullupPctBw - 100) / 100) * bw).toFixed(1)),
      ),
      wPrimeKgSec: Math.round((norm.femaleWPrimePctBwSec / 100) * bw),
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
    const cleanedProfile: AthleteProfile = {
      ...draft,
      name: draft.name.trim() || athlete.name,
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

    onComplete(cleanedProfile, optionalBenchmark);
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

      {/* STEP 1: About You & Growth Stage */}
      {step === 1 && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] p-3.5 text-xs text-[var(--text-primary)] leading-relaxed">
            <strong>Why we ask this:</strong> Age and height let us estimate your{' '}
            <TermTooltip termId="phv" showIcon>
              PHV growth stage
            </TermTooltip>{' '}
            so we protect developing finger growth plates. Weight is used{' '}
            <strong>only</strong> to calculate strength-to-bodyweight percentages—never for weight
            loss.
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
                  Sex (for PHV growth formula)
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
                  Age (years)
                </label>
                <input
                  id="wiz-age"
                  type="number"
                  step="0.1"
                  min={8}
                  max={75}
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

              {showSittingTip && (
                <div className="sm:col-span-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3 text-xs text-[var(--text-secondary)] leading-relaxed">
                  <strong>How to measure sitting height:</strong> Sit upright on a flat chair or
                  box with your back and hips flat against a wall, feet resting on the floor. Have
                  someone measure straight up from the seat surface to the very top of your head.
                </div>
              )}
            </div>

            {/* Live PHV Preview Card */}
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
          </div>
        </div>
      )}

      {/* STEP 2: Your Climbing Level */}
      {step === 2 && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--accent-boulder-border)] bg-[var(--accent-boulder-soft)] p-3.5 text-xs text-[var(--text-primary)] leading-relaxed">
            <strong>Redpoint vs. Flash/Onsight:</strong> Your{' '}
            <TermTooltip termId="flash_onsight_rp" showIcon>
              Redpoint
            </TermTooltip>{' '}
            is the hardest grade you&apos;ve climbed after working the moves. Your{' '}
            <strong>Flash / Onsight</strong> is what you can climb on your very first try. Comparing
            the two helps us balance strength vs. route-reading skill!
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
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
                onChange={(e) =>
                  setDraft({ ...draft, currentBoulderIrcra: Number(e.target.value) })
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
                max={50}
                value={draft.yearsClimbing}
                onChange={(e) => setDraft({ ...draft, yearsClimbing: Number(e.target.value) })}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry text-[var(--text-primary)]"
              />
            </div>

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
                onChange={(e) =>
                  setDraft({ ...draft, currentLeadIrcra: Number(e.target.value) })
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
          </div>

          {/* Live Flash vs Redpoint Feedback */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 text-xs space-y-1">
            <div className="font-semibold text-[var(--text-primary)]">
              Flash vs. Redpoint Check (<TermTooltip termId="ircra">IRCRA</TermTooltip> gap: Boulder{' '}
              {flashAnalysis.boulderDeltaIrcra}, Lead {flashAnalysis.leadDeltaIrcra})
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
            <strong>48 hours apart</strong> so tendons recover stronger.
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
          </div>
        </div>
      )}

      {/* STEP 4: Strength & Mobility Baseline */}
      {step === 4 && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] p-3.5">
            <div className="text-xs text-[var(--text-primary)] leading-relaxed">
              <strong>Don&apos;t have force-gauge or hangboard test numbers yet?</strong> No worries!
              Click the estimator button to fill realistic starting numbers from your grades and body
              weight, then tweak anything you already know.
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
            <span>Save these numbers as a new Benchmark Test</span>
          </label>
        </div>
      )}

      {/* STEP 5: Injury History, Safety Check & Apply */}
      {step === 5 && (
        <div className="space-y-4">
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              Quick-Add Injury &amp; Joint Notes (e.g.{' '}
              <TermTooltip termId="a2_pulley">A2 Pulley</TermTooltip>)
            </div>
            <div className="flex flex-wrap gap-2">
              {INJURY_NOTE_CHIPS.map((chip) => (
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
              placeholder="Any finger, elbow, shoulder, or growth-plate notes..."
              aria-label="Injury and joint history notes"
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm text-[var(--text-primary)]"
            />
          </div>

          {/* Review Summary */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 space-y-1">
              <div className="text-[10px] font-mono-telemetry uppercase text-[var(--text-muted)]">
                Athlete &amp; PHV Stage
              </div>
              <div className="text-sm font-bold text-[var(--text-primary)]">
                {draft.name || 'Athlete'} · Age {draft.age}
              </div>
              <div className="text-xs text-[var(--accent-lead)] font-semibold">
                {phvPhaseLabel} ({maturityOffset >= 0 ? '+' : ''}
                {maturityOffset.toFixed(2)}y)
              </div>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 space-y-1">
              <div className="text-[10px] font-mono-telemetry uppercase text-[var(--text-muted)]">
                Current Grades
              </div>
              <div className="text-xs text-[var(--text-primary)]">
                Boulder:{' '}
                <strong className="font-mono-telemetry">
                  {ircraToGradeLabel(draft.currentBoulderIrcra, boulderScale)}
                </strong>{' '}
                (Flash {ircraToGradeLabel(draft.flashBoulderIrcra, boulderScale)})
              </div>
              <div className="text-xs text-[var(--text-primary)]">
                Lead:{' '}
                <strong className="font-mono-telemetry">
                  {ircraToGradeLabel(draft.currentLeadIrcra, leadScale)}
                </strong>{' '}
                (Onsight {ircraToGradeLabel(draft.onsightLeadIrcra, leadScale)})
              </div>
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

          {/* Live Active Youth & REDs Safety Guardrails */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              Active Youth &amp; <TermTooltip termId="reds">REDs</TermTooltip> Safety Guardrails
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
            <span>Finish &amp; Sync Profile + Training Plan</span>
          </button>
        )}
      </div>
    </section>
  );
}

export default ProfileSetupWizard;
