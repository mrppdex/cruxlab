import { useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Info,
  Plus,
  RotateCcw,
  Ruler,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';
import { ircraToGradeLabel } from '../engine/grades';
import { computeEwmaAcwrSeries } from '../engine/loadModel';
import { computeMaturityOffset } from '../engine/profiler';
import { assessYouthAndFemaleSafety } from '../engine/safetyGuardrails';
import {
  applyCrossAppToSafety,
  resolveCrossLabOptions,
  summarizeCrossAppForCruxlab,
} from '../lib/crossAppCoach';
import type { ExtendedClimbingStoreState } from '../store/useClimbingStore';
import type {
  AthleteProfile,
  ClimbingBoardType,
  CrossAppContextSummary,
  Discipline,
} from '../types/climbing';
import { CitationBadge } from './CitationBadge';
import { isMcpCoachPlan } from './CoachPlanStatusBar';
import { ProfileSetupWizard, type WizardCompletionPayload } from './ProfileSetupWizard';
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

export interface ProfileSafetyViewProps {
  store: ExtendedClimbingStoreState;
  crossAppContext?: CrossAppContextSummary | null;
}

export function ProfileSafetyView({ store, crossAppContext = null }: ProfileSafetyViewProps) {
  const {
    athlete,
    activeGoal,
    benchmarks,
    sessionLogs,
    readinessLogs,
    gradeScale,
    updateAthlete,
    addBenchmarkTest,
    completeWizardSetup,
    resetToDemo,
  } = store;

  const [profileSaved, setProfileSaved] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStatusMessage, setWizardStatusMessage] = useState<string | null>(null);
  const [draft, setDraft] = useState<AthleteProfile>({
    ...athlete,
    primaryDiscipline: athlete.primaryDiscipline ?? activeGoal.discipline ?? 'combined',
  });

  // Sync draft if athlete changes externally (e.g. resetToDemo or wizard completion)
  const effectiveStoreDiscipline: Discipline =
    athlete.primaryDiscipline ?? activeGoal.discipline ?? 'combined';
  const [prevAthleteId, setPrevAthleteId] = useState(
    `${athlete.id}|${athlete.name}|${athlete.age}|${effectiveStoreDiscipline}|${(athlete.preferredTrainingDays ?? DEFAULT_TRAINING_DAYS).join(',')}`,
  );
  const currentKey = `${athlete.id}|${athlete.name}|${athlete.age}|${effectiveStoreDiscipline}|${(athlete.preferredTrainingDays ?? DEFAULT_TRAINING_DAYS).join(',')}`;
  if (currentKey !== prevAthleteId) {
    setPrevAthleteId(currentKey);
    setDraft({
      ...athlete,
      primaryDiscipline: effectiveStoreDiscipline,
    });
  }

  const loadSeries = useMemo(() => computeEwmaAcwrSeries(sessionLogs), [sessionLogs]);
  const latestReadiness = readinessLogs[readinessLogs.length - 1];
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
    () => applyCrossAppToSafety(assessYouthAndFemaleSafety(draft, loadSeries, latestReadiness), crossSummary),
    [draft, loadSeries, latestReadiness, crossSummary],
  );
  const maturityOffset = useMemo(() => computeMaturityOffset(draft), [draft]);

  // Benchmark logger state
  const latestBench = benchmarks[benchmarks.length - 1];
  const [benchForm, setBenchForm] = useState({
    date: new Date().toISOString().slice(0, 10),
    maxHang7sKg: latestBench?.maxHang7sKg ?? Math.round(athlete.weightKg * 1.15),
    maxHangEdgeMm: latestBench?.maxHangEdgeMm ?? 20,
    rfd200msKgPerSec: latestBench?.rfd200msKgPerSec ?? 180,
    pullupMaxAddedKg: latestBench?.pullupMaxAddedKg ?? 10,
    criticalForceKg: latestBench?.criticalForceKg ?? Math.round(athlete.weightKg * 0.42),
    wPrimeKgSec: latestBench?.wPrimeKgSec ?? 1600,
    shoulderMobilityScore: latestBench?.shoulderMobilityScore ?? 8,
    hipMobilityScore: latestBench?.hipMobilityScore ?? 8,
    notes: '',
  });
  const [benchSaved, setBenchSaved] = useState(false);

  const handleSaveProfile = (e: FormEvent) => {
    e.preventDefault();
    const disciplineChanged =
      draft.primaryDiscipline !== undefined &&
      draft.primaryDiscipline !== athlete.primaryDiscipline;
    const daysChanged =
      JSON.stringify([...(draft.preferredTrainingDays ?? DEFAULT_TRAINING_DAYS)].sort()) !==
      JSON.stringify([...(athlete.preferredTrainingDays ?? DEFAULT_TRAINING_DAYS)].sort());
    if (
      (disciplineChanged || daysChanged) &&
      isMcpCoachPlan(store.activePlan) &&
      typeof window !== 'undefined' &&
      typeof window.confirm === 'function' &&
      !window.confirm(
        'You have an active MCP Coach Plan. Changing discipline or training days will rebuild and replace it with a local plan. Continue?',
      )
    ) {
      return;
    }
    updateAthlete(draft);
    setProfileSaved(true);
    setTimeout(() => setProfileSaved(false), 2500);
  };

  const handleAddBenchmark = (e: FormEvent) => {
    e.preventDefault();
    addBenchmarkTest({
      date: benchForm.date,
      maxHang7sKg: Number(benchForm.maxHang7sKg),
      maxHangEdgeMm: Number(benchForm.maxHangEdgeMm),
      rfd200msKgPerSec: Number(benchForm.rfd200msKgPerSec),
      pullupMaxAddedKg: Number(benchForm.pullupMaxAddedKg),
      criticalForceKg: Number(benchForm.criticalForceKg),
      wPrimeKgSec: Number(benchForm.wPrimeKgSec),
      shoulderMobilityScore: Number(benchForm.shoulderMobilityScore),
      hipMobilityScore: Number(benchForm.hipMobilityScore),
      notes: benchForm.notes.trim() || undefined,
    });
    setBenchForm((prev) => ({ ...prev, notes: '' }));
    setBenchSaved(true);
    setTimeout(() => setBenchSaved(false), 2500);
  };

  const selectedDays =
    draft.preferredTrainingDays && draft.preferredTrainingDays.length >= 2
      ? draft.preferredTrainingDays
      : DEFAULT_TRAINING_DAYS;

  const restDayLabels = WEEKDAY_OPTIONS.filter((d) => !selectedDays.includes(d.index)).map(
    (d) => d.short,
  );

  const toggleTrainingDay = (dayIndex: number) => {
    const isSelected = selectedDays.includes(dayIndex);
    if (isSelected) {
      if (selectedDays.length <= 2) return;
      setDraft({
        ...draft,
        preferredTrainingDays: selectedDays.filter((d) => d !== dayIndex),
      });
    } else {
      if (selectedDays.length >= 6) return;
      setDraft({
        ...draft,
        preferredTrainingDays: [...selectedDays, dayIndex].sort((a, b) => a - b),
      });
    }
  };

  // Position on -3.0 to +3.0 PHV timeline (0% to 100%)
  const phvPct = Math.min(100, Math.max(0, ((maturityOffset + 3) / 6) * 100));

  const draftDiscipline: Discipline =
    draft.primaryDiscipline ?? activeGoal.discipline ?? 'combined';
  const showDraftBoulder = draftDiscipline !== 'lead';
  const showDraftLead = draftDiscipline !== 'boulder';
  const draftIsYouth = draft.age < 19;

  const latestLoad = loadSeries.length > 0 ? loadSeries[loadSeries.length - 1] : undefined;
  const fingerAcwr = latestLoad?.fingerAcwr ?? null;
  const acwrZoneLabel =
    fingerAcwr === null
      ? 'Baseline'
      : fingerAcwr > 1.5
        ? `${fingerAcwr.toFixed(2)} (High)`
        : fingerAcwr > 1.3
          ? `${fingerAcwr.toFixed(2)} (Caution)`
          : `${fingerAcwr.toFixed(2)} (Optimal)`;
  const acwrZoneColor =
    fingerAcwr === null
      ? 'text-[var(--accent-lead)]'
      : fingerAcwr > 1.5
        ? 'text-[var(--accent-risk)]'
        : fingerAcwr > 1.3
          ? 'text-[var(--accent-warning)]'
          : 'text-[var(--accent-optimal)]';

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="telemetry-card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-mono-telemetry uppercase tracking-wider text-[var(--accent-lead)]">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>
              {safety.isYouth
                ? 'Biometrics, Maturity & Safeguards'
                : safety.isMasters
                  ? 'Biometrics, Masters Longevity & Safeguards'
                  : 'Biometrics, Tendon Recovery & Safeguards'}
            </span>
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight">
            {safety.isYouth ? (
              <>
                Athlete Profile &amp; Youth/<TermTooltip termId="reds" showIcon>REDs</TermTooltip>{' '}
                Safety Engine
              </>
            ) : safety.isMasters ? (
              'Athlete Profile & Masters Tendon Safety Engine'
            ) : (
              'Athlete Profile & Tendon Safety Engine'
            )}
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            {safety.isYouth ? (
              <>
                Live Moore (2015) / Mirwald (2002){' '}
                <TermTooltip termId="phv">Peak Height Velocity</TermTooltip> estimator, IOC 2023{' '}
                <TermTooltip termId="reds">REDs</TermTooltip> safeguards, and longitudinal benchmark
                testing.
              </>
            ) : (
              <>
                Age-stratified tendon recovery windows ({safety.isMasters ? '48–72h Masters' : '≥48h Adult'}),{' '}
                <TermTooltip termId="acwr">EWMA ACWR</TermTooltip> workload protection
                {safety.redsGuardrailActive ? (
                  <>
                    , IOC 2023 <TermTooltip termId="reds">REDs</TermTooltip> safeguards
                  </>
                ) : null}
                , and longitudinal benchmark testing.
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          <button
            type="button"
            onClick={() => setWizardOpen((open) => !open)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-lead)] hover:opacity-90 px-3.5 py-2 text-xs font-semibold text-white transition-opacity cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{wizardOpen ? 'Hide Setup Wizard' : 'Start Guided Setup Wizard'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              resetToDemo();
              setWizardStatusMessage(null);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset Demo Data</span>
          </button>
        </div>
      </section>

      {wizardStatusMessage && (
        <div
          role="status"
          className="rounded-xl border border-[var(--accent-optimal-border)] bg-[var(--accent-optimal-soft)] px-4 py-3 flex items-center gap-2.5 text-xs font-semibold text-[var(--accent-optimal)]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{wizardStatusMessage}</span>
        </div>
      )}

      {wizardOpen && (
        <ProfileSetupWizard
          athlete={draft}
          activeGoal={activeGoal}
          gradeScale={gradeScale}
          latestBenchmark={latestBench}
          loadSeries={loadSeries}
          latestReadiness={latestReadiness}
          onCancel={() => setWizardOpen(false)}
          onComplete={(payload: WizardCompletionPayload) => {
            completeWizardSetup({
              ...payload,
              clearDemoData: true,
            });
            const dayCount = (
              payload.profile.preferredTrainingDays ?? DEFAULT_TRAINING_DAYS
            ).length;
            const discLabel =
              payload.profile.primaryDiscipline === 'boulder'
                ? 'Boulder-only'
                : payload.profile.primaryDiscipline === 'lead'
                  ? 'Lead-only'
                  : 'Combined';
            setWizardOpen(false);
            setWizardStatusMessage(
              `Guided setup complete! Demo logs cleared and your personal ${discLabel} ${dayCount}-day training plan is ready.`,
            );
          }}
        />
      )}

      {/* Age-Aware Safety Profile + Safeguard Rules */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {safety.isYouth ? (
          /* PHV Maturity Offset Panel (Youth <19) */
          <div className="telemetry-card lg:col-span-5 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Ruler className="h-4 w-4 text-[var(--accent-boulder)]" aria-hidden="true" />
                <h2 className="font-display text-lg font-bold">
                  <TermTooltip termId="phv">PHV</TermTooltip>{' '}
                  <TermTooltip termId="maturity_offset" showIcon>
                    Maturity Offset
                  </TermTooltip>
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                <CitationBadge studyId="moore_2015" compact />
                <CitationBadge studyId="mirwald_2002" compact />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Offset</div>
                <div className="font-mono-telemetry text-xl font-bold text-[var(--text-primary)]">
                  {maturityOffset >= 0 ? '+' : ''}
                  {maturityOffset.toFixed(2)}y
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">
                  <TermTooltip termId="phv">PHV Phase</TermTooltip>
                </div>
                <div className="font-mono-telemetry text-sm font-bold uppercase text-[var(--accent-lead)] mt-1">
                  {safety.phvStatus.replace('_', '-')}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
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

            {/* Visual PHV Timeline (-3y to +3y, highlighting -1y to +1y circa-PHV window) */}
            <div className="space-y-1.5 pt-1">
              <div className="flex justify-between text-[11px] text-[var(--text-muted)] font-mono-telemetry">
                <span>-3.0y (Pre-PHV)</span>
                <span className="text-[var(--accent-warning)] font-semibold">
                  <TermTooltip termId="phv">Circa-PHV (-1 to +1y)</TermTooltip>
                </span>
                <span>+3.0y (Post-PHV)</span>
              </div>
              <div className="relative h-3 w-full rounded-full bg-[var(--bg-surface-muted)] overflow-hidden">
                {/* Circa-PHV window: -1 to +1 on [-3, +3] => 33.3% to 66.7% */}
                <div
                  className="absolute inset-y-0 bg-[var(--accent-warning-soft)] border-x border-[var(--accent-warning-border)]"
                  style={{ left: '33.33%', width: '33.33%' }}
                />
                <div
                  className="absolute top-0 bottom-0 w-1.5 -ml-0.5 rounded-full bg-[var(--accent-lead)]"
                  style={{ left: `${phvPct}%` }}
                />
              </div>
            </div>

            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {draft.sittingHeightCm
                ? 'Using Mirwald et al. (2002) leg-length + sitting-height equation.'
                : 'Using Moore et al. (2015) standing-height & age equation (add sitting height below for Mirwald 2002).'}
            </p>

            {safety.blockedModalities.length > 0 && (
              <div className="rounded-xl border border-[var(--accent-risk-border)] bg-[var(--accent-risk-soft)] p-3 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-risk)]">
                  Automatically Blocked Modalities
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {safety.blockedModalities.map((mod) => (
                    <span
                      key={mod}
                      className="rounded-md bg-[var(--bg-surface)] px-2 py-0.5 font-mono-telemetry text-[11px] text-[var(--accent-risk)] border border-[var(--accent-risk-border)]"
                    >
                      {mod}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          /* Adult (19-34) / Masters (35+) Tendon & Recovery Profile Panel */
          <div className="telemetry-card lg:col-span-5 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[var(--accent-optimal)]" aria-hidden="true" />
                <h2 className="font-display text-lg font-bold">
                  {safety.isMasters
                    ? 'Masters Tendon & Recovery Profile'
                    : 'Adult Tendon & Recovery Profile'}
                </h2>
              </div>
              <span className="rounded-md border border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] px-2 py-0.5 text-[11px] font-mono-telemetry font-semibold text-[var(--accent-lead)]">
                {safety.isMasters ? 'Masters 35+' : 'Adult 19–34'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Age Group</div>
                <div className="font-mono-telemetry text-sm font-bold text-[var(--text-primary)] mt-1">
                  {safety.isMasters ? 'Masters (35+)' : 'Adult (19–34)'}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">
                  Tendon Recovery
                </div>
                <div className="font-mono-telemetry text-sm font-bold text-[var(--accent-optimal)] mt-1">
                  {safety.isMasters ? '48–72h' : '≥48h'}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
                <div className="text-[10px] uppercase text-[var(--text-muted)]">
                  <TermTooltip termId="acwr">ACWR Load</TermTooltip>
                </div>
                <div className={`font-mono-telemetry text-xs font-bold mt-1 ${acwrZoneColor}`}>
                  {acwrZoneLabel}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 space-y-1.5 text-xs">
              <div className="font-semibold text-[var(--text-primary)]">
                Injury Prevention &amp; Load Focus
              </div>
              <p className="text-[var(--text-secondary)] leading-relaxed">
                {safety.isMasters
                  ? 'Zero growth-plate restrictions. Prioritize a 15–20 min progressive finger warm-up, 48–72h spacing between max finger sessions, submaximal half-crimp bias on amber readiness days, and joint/tendon collagen recovery.'
                  : 'Zero growth-plate restrictions. Maintain ≥48h recovery between high-intensity finger sessions, use a 10–15 min progressive pulley warm-up, and keep EWMA ACWR within the 0.80–1.30 sweet spot.'}
              </p>
            </div>

            {safety.blockedModalities.length > 0 && (
              <div className="rounded-xl border border-[var(--accent-risk-border)] bg-[var(--accent-risk-soft)] p-3 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-risk)]">
                  Active Safeguard Restrictions
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {safety.blockedModalities.map((mod) => (
                    <span
                      key={mod}
                      className="rounded-md bg-[var(--bg-surface)] px-2 py-0.5 font-mono-telemetry text-[11px] text-[var(--accent-risk)] border border-[var(--accent-risk-border)]"
                    >
                      {mod}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Transparent Safeguard Rules Panel */}
        <div className="telemetry-card lg:col-span-7 p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold">
                {safety.isYouth ? (
                  <>
                    Active Youth &amp; <TermTooltip termId="reds" showIcon>REDs</TermTooltip>{' '}
                    Safeguard Rules
                  </>
                ) : safety.redsGuardrailActive ? (
                  <>
                    Active Tendon &amp; <TermTooltip termId="reds" showIcon>REDs</TermTooltip>{' '}
                    Safeguard Rules
                  </>
                ) : (
                  'Active Tendon & Load Safeguard Rules'
                )}
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Enforced automatically across every generated training plan and daily session.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <CitationBadge studyId="schoffl_2020" compact />
              {safety.redsGuardrailActive && <CitationBadge studyId="mountjoy_2023" compact />}
            </div>
          </div>

          <div className="space-y-2.5">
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
                <div key={rule.id} className={`rounded-xl border p-3.5 flex items-start gap-3 ${style}`}>
                  <Icon className={`h-4 w-4 shrink-0 mt-0.5 ${iconColor}`} aria-hidden="true" />
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[var(--text-primary)]">
                        {rule.title}
                      </span>
                      <span className={`text-[10px] font-mono-telemetry uppercase font-semibold ${iconColor}`}>
                        {rule.severity}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      {rule.detail}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Biometrics Editor + Injury/Stiffness Log */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form
          onSubmit={handleSaveProfile}
          className="telemetry-card lg:col-span-7 p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <User className="h-4 w-4 text-[var(--accent-lead)]" aria-hidden="true" />
              <h2 className="font-display text-lg font-bold">Athlete Biometrics &amp; Grades</h2>
            </div>
            {profileSaved && (
              <span className="text-xs font-semibold text-[var(--accent-optimal)]">
                Profile updated!
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="prof-name" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Athlete Name
              </label>
              <input
                id="prof-name"
                type="text"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm"
                required
              />
            </div>

            <div>
              <label htmlFor="prof-sex" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Sex
              </label>
              <select
                id="prof-sex"
                value={draft.sex}
                onChange={(e) => setDraft({ ...draft, sex: e.target.value as 'female' | 'male' })}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm"
              >
                <option value="female">Female</option>
                <option value="male">Male</option>
              </select>
            </div>

            <div>
              <label htmlFor="prof-age" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Age (years, 8–85)
              </label>
              <input
                id="prof-age"
                type="number"
                step="0.5"
                min={8}
                max={85}
                value={draft.age}
                onChange={(e) => setDraft({ ...draft, age: Number(e.target.value) })}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry"
              />
            </div>

            <div>
              <label htmlFor="prof-height" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Height (cm)
              </label>
              <input
                id="prof-height"
                type="number"
                step="0.5"
                min={100}
                max={220}
                value={draft.heightCm}
                onChange={(e) => setDraft({ ...draft, heightCm: Number(e.target.value) })}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry"
              />
            </div>

            <div>
              <label htmlFor="prof-weight" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Weight (kg)
              </label>
              <input
                id="prof-weight"
                type="number"
                step="0.5"
                min={25}
                max={150}
                value={draft.weightKg}
                onChange={(e) => setDraft({ ...draft, weightKg: Number(e.target.value) })}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry"
              />
            </div>

            <div>
              <label htmlFor="prof-discipline" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Primary Discipline
              </label>
              <select
                id="prof-discipline"
                value={draftDiscipline}
                onChange={(e) =>
                  setDraft({ ...draft, primaryDiscipline: e.target.value as Discipline })
                }
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm"
              >
                <option value="boulder">Boulder Only</option>
                <option value="lead">Lead Only</option>
                <option value="combined">Boulder + Lead Combined</option>
              </select>
            </div>

            {draftIsYouth && (
              <div>
                <label htmlFor="prof-sitting" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Sitting Height (cm, opt)
                </label>
                <input
                  id="prof-sitting"
                  type="number"
                  step="0.5"
                  min={50}
                  max={120}
                  value={draft.sittingHeightCm ?? ''}
                  placeholder="Optional"
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      sittingHeightCm: e.target.value ? Number(e.target.value) : undefined,
                    })
                  }
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry"
                />
              </div>
            )}

            {showDraftBoulder && (
              <div>
                <label htmlFor="prof-boulder" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Boulder <TermTooltip termId="ircra">IRCRA</TermTooltip> ({ircraToGradeLabel(draft.currentBoulderIrcra, gradeScale)})
                </label>
                <input
                  id="prof-boulder"
                  type="number"
                  min={8}
                  max={32}
                  value={draft.currentBoulderIrcra}
                  onChange={(e) =>
                    setDraft({ ...draft, currentBoulderIrcra: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry"
                />
              </div>
            )}

            {showDraftLead && (
              <div>
                <label htmlFor="prof-lead" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Lead <TermTooltip termId="ircra">IRCRA</TermTooltip> ({ircraToGradeLabel(draft.currentLeadIrcra, gradeScale)})
                </label>
                <input
                  id="prof-lead"
                  type="number"
                  min={8}
                  max={32}
                  value={draft.currentLeadIrcra}
                  onChange={(e) =>
                    setDraft({ ...draft, currentLeadIrcra: Number(e.target.value) })
                  }
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry"
                />
              </div>
            )}

            <div>
              <label htmlFor="prof-hours" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Hours / Week
              </label>
              <input
                id="prof-hours"
                type="number"
                min={1}
                max={35}
                step="0.5"
                value={draft.trainingHoursPerWeek}
                onChange={(e) =>
                  setDraft({ ...draft, trainingHoursPerWeek: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm font-mono-telemetry"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="prof-injury" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Injury &amp; Joint History Notes (e.g.{' '}
                <TermTooltip termId="a2_pulley">A2 Pulley</TermTooltip>)
              </label>
              <input
                id="prof-injury"
                type="text"
                value={draft.injuryNotes}
                onChange={(e) => setDraft({ ...draft, injuryNotes: e.target.value })}
                placeholder="e.g., Mild A2 pulley sensitivity on right ring finger"
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm"
              />
            </div>

            {/* Preferred Training Days (Mon-Sun) */}
            <div className="sm:col-span-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Preferred Training Days (Mon–Sun)
                </span>
                <span className="text-[11px] font-mono-telemetry text-[var(--text-muted)]">
                  Select 2–6 days
                </span>
              </div>

              <div className="grid grid-cols-7 gap-1.5" role="group" aria-label="Preferred training days">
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
                {restDayLabels.join(', ')}) — Saving automatically syncs your active Training Plan.
              </p>
            </div>

            {/* Board Setup & Kilterboard Angle */}
            <div className="sm:col-span-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Board Climbing Setup (Kilterboard, MoonBoard &amp; Spray Wall)
                </span>
                <span className="text-[11px] text-[var(--text-muted)]">
                  MoonBoard is fixed at 40°; Kilterboard angle &amp; grades adapt to ability
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                {[
                  { id: 'kilter_board', label: 'Kilterboard (Preferred)' },
                  { id: 'moonboard', label: 'MoonBoard (40° Fixed)' },
                  { id: 'spray_wall', label: 'Spray Wall' },
                ].map((b) => {
                  const access = draft.equipmentAccess ?? [];
                  const active = access.includes(b.id);
                  return (
                    <button
                      key={b.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setDraft({
                          ...draft,
                          equipmentAccess: active
                            ? access.filter((id) => id !== b.id)
                            : [...access, b.id],
                        })
                      }
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'border-[var(--accent-boulder)] bg-[var(--accent-boulder-soft)] text-[var(--text-primary)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                      }`}
                    >
                      {b.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="prof-board" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Preferred Board
                  </label>
                  <select
                    id="prof-board"
                    value={draft.preferredBoard ?? 'auto'}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        preferredBoard: e.target.value as 'auto' | ClimbingBoardType,
                      })
                    }
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm"
                  >
                    <option value="auto">Auto (Kilterboard Preferred)</option>
                    <option value="kilterboard">Kilterboard (Adjustable)</option>
                    <option value="moonboard">MoonBoard (40° Fixed)</option>
                    <option value="spraywall">Spray Wall</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="prof-kilter-angle" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Kilterboard Angle
                  </label>
                  <select
                    id="prof-kilter-angle"
                    value={
                      typeof draft.kilterAngleDeg === 'number' && Number.isFinite(draft.kilterAngleDeg)
                        ? String(draft.kilterAngleDeg)
                        : 'auto'
                    }
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        kilterAngleDeg: e.target.value === 'auto' ? undefined : Number(e.target.value),
                      })
                    }
                    disabled={draft.preferredBoard === 'moonboard' || draft.preferredBoard === 'spraywall'}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm disabled:opacity-50"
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
            </div>
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent-lead)] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 transition-opacity cursor-pointer"
          >
            <span>Save Athlete Profile</span>
          </button>
        </form>

        {/* Injury & Stiffness Trend Log */}
        <div className="telemetry-card lg:col-span-5 p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-[var(--accent-warning)]" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold">
              Finger Stiffness &amp; <TermTooltip termId="readiness_score" showIcon>Readiness</TermTooltip> Log
            </h2>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 text-xs">
            <div className="font-semibold text-[var(--text-secondary)] mb-1">
              Current Injury Notes
            </div>
            <p className="text-[var(--text-primary)]">
              {athlete.injuryNotes || 'No active injuries reported.'}
            </p>
          </div>

          <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
            {readinessLogs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-4 text-center text-xs text-[var(--text-muted)]">
                No readiness check-ins logged yet. Log your first daily check-in from the Dashboard.
              </div>
            ) : (
              [...readinessLogs].reverse().slice(0, 8).map((entry) => (
                <div
                  key={entry.date}
                  className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-xs"
                >
                  <span className="font-mono-telemetry text-[var(--text-secondary)]">
                    {entry.date}
                  </span>
                  <div className="flex items-center gap-3 font-mono-telemetry">
                    <span>Stiff: {entry.fingerStiffness}/5</span>
                    <span>Sleep: {entry.sleepQuality}/5</span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                        entry.readinessZone === 'red'
                          ? 'bg-[var(--accent-risk-soft)] text-[var(--accent-risk)]'
                          : entry.readinessZone === 'amber'
                            ? 'bg-[var(--accent-warning-soft)] text-[var(--accent-warning)]'
                            : 'bg-[var(--accent-optimal-soft)] text-[var(--accent-optimal)]'
                      }`}
                    >
                      {entry.score}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* Benchmark Test History Logger */}
      <section className="telemetry-card p-5 sm:p-6 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-[var(--accent-optimal)]" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold">Benchmark Test History &amp; Logger</h2>
          </div>
          {benchSaved && (
            <span className="text-xs font-semibold text-[var(--accent-optimal)]">
              Benchmark logged!
            </span>
          )}
        </div>

        <form onSubmit={handleAddBenchmark} className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div>
            <label htmlFor="b-date" className="block text-[11px] text-[var(--text-secondary)] mb-1">
              Test Date
            </label>
            <input
              id="b-date"
              type="date"
              value={benchForm.date}
              onChange={(e) => setBenchForm({ ...benchForm, date: e.target.value })}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs font-mono-telemetry"
              required
            />
          </div>
          <div>
            <label htmlFor="b-hang" className="block text-[11px] text-[var(--text-secondary)] mb-1">
              <TermTooltip termId="max_hang">7s Max Hang</TermTooltip> (kg total)
            </label>
            <input
              id="b-hang"
              type="number"
              step="0.5"
              value={benchForm.maxHang7sKg}
              onChange={(e) => setBenchForm({ ...benchForm, maxHang7sKg: Number(e.target.value) })}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs font-mono-telemetry"
              required
            />
          </div>
          <div>
            <label htmlFor="b-edge" className="block text-[11px] text-[var(--text-secondary)] mb-1">
              Edge Depth (mm)
            </label>
            <input
              id="b-edge"
              type="number"
              value={benchForm.maxHangEdgeMm}
              onChange={(e) => setBenchForm({ ...benchForm, maxHangEdgeMm: Number(e.target.value) })}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs font-mono-telemetry"
              required
            />
          </div>
          <div>
            <label htmlFor="b-rfd" className="block text-[11px] text-[var(--text-secondary)] mb-1">
              <TermTooltip termId="rfd">RFD 200ms</TermTooltip> (kg/s)
            </label>
            <input
              id="b-rfd"
              type="number"
              value={benchForm.rfd200msKgPerSec}
              onChange={(e) =>
                setBenchForm({ ...benchForm, rfd200msKgPerSec: Number(e.target.value) })
              }
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs font-mono-telemetry"
              required
            />
          </div>
          <div>
            <label htmlFor="b-cf" className="block text-[11px] text-[var(--text-secondary)] mb-1">
              <TermTooltip termId="critical_force">Critical Force</TermTooltip> (kg)
            </label>
            <input
              id="b-cf"
              type="number"
              step="0.5"
              value={benchForm.criticalForceKg}
              onChange={(e) =>
                setBenchForm({ ...benchForm, criticalForceKg: Number(e.target.value) })
              }
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs font-mono-telemetry"
              required
            />
          </div>
          <div>
            <label htmlFor="b-pull" className="block text-[11px] text-[var(--text-secondary)] mb-1">
              Pull-up Added (kg)
            </label>
            <input
              id="b-pull"
              type="number"
              step="0.5"
              value={benchForm.pullupMaxAddedKg}
              onChange={(e) =>
                setBenchForm({ ...benchForm, pullupMaxAddedKg: Number(e.target.value) })
              }
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs font-mono-telemetry"
            />
          </div>
          <div>
            <label htmlFor="b-wprime" className="block text-[11px] text-[var(--text-secondary)] mb-1">
              <TermTooltip termId="w_prime">W&apos;</TermTooltip> Impulse (kg·s)
            </label>
            <input
              id="b-wprime"
              type="number"
              value={benchForm.wPrimeKgSec}
              onChange={(e) => setBenchForm({ ...benchForm, wPrimeKgSec: Number(e.target.value) })}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs font-mono-telemetry"
            />
          </div>
          <div>
            <label htmlFor="b-sh" className="block text-[11px] text-[var(--text-secondary)] mb-1">
              Shoulder Mob (1-10)
            </label>
            <input
              id="b-sh"
              type="number"
              min={1}
              max={10}
              value={benchForm.shoulderMobilityScore}
              onChange={(e) =>
                setBenchForm({ ...benchForm, shoulderMobilityScore: Number(e.target.value) })
              }
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs font-mono-telemetry"
            />
          </div>
          <div>
            <label htmlFor="b-hip" className="block text-[11px] text-[var(--text-secondary)] mb-1">
              Hip Mob (1-10)
            </label>
            <input
              id="b-hip"
              type="number"
              min={1}
              max={10}
              value={benchForm.hipMobilityScore}
              onChange={(e) =>
                setBenchForm({ ...benchForm, hipMobilityScore: Number(e.target.value) })
              }
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs font-mono-telemetry"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-optimal)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 transition-opacity cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Log Test</span>
            </button>
          </div>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-subtle)] text-[11px] uppercase text-[var(--text-muted)]">
              <tr>
                <th className="py-2 pr-3">Date</th>
                <th className="py-2 px-3">
                  <TermTooltip termId="max_hang">7s Max Hang (% BW)</TermTooltip>
                </th>
                <th className="py-2 px-3">Edge</th>
                <th className="py-2 px-3">
                  <TermTooltip termId="rfd">RFD 200ms</TermTooltip>
                </th>
                <th className="py-2 px-3">
                  <TermTooltip termId="critical_force">Critical Force</TermTooltip>
                </th>
                <th className="py-2 px-3">
                  <TermTooltip termId="w_prime">W&apos;</TermTooltip>
                </th>
                <th className="py-2 px-3">Pull-up +kg</th>
                <th className="py-2 pl-3">Mob (S/H)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] font-mono-telemetry">
              {benchmarks.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="py-5 text-center font-sans text-xs text-[var(--text-muted)]"
                  >
                    No benchmark tests logged yet. Use the form above to record your baseline.
                  </td>
                </tr>
              ) : (
                [...benchmarks].reverse().map((b) => {
                  const hangPct = ((b.maxHang7sKg / athlete.weightKg) * 100).toFixed(0);
                  const cfPct = ((b.criticalForceKg / athlete.weightKg) * 100).toFixed(0);
                  return (
                    <tr key={b.id} className="hover:bg-[var(--bg-surface-elevated)]">
                      <td className="py-2.5 pr-3 text-[var(--text-secondary)]">{b.date}</td>
                      <td className="py-2.5 px-3 font-semibold">
                        {b.maxHang7sKg} kg <span className="text-[var(--text-muted)]">({hangPct}% BW)</span>
                      </td>
                      <td className="py-2.5 px-3">{b.maxHangEdgeMm} mm</td>
                      <td className="py-2.5 px-3">{b.rfd200msKgPerSec} kg/s</td>
                      <td className="py-2.5 px-3 font-semibold">
                        {b.criticalForceKg} kg <span className="text-[var(--text-muted)]">({cfPct}% BW)</span>
                      </td>
                      <td className="py-2.5 px-3">{b.wPrimeKgSec} kg·s</td>
                      <td className="py-2.5 px-3">+{b.pullupMaxAddedKg} kg</td>
                      <td className="py-2.5 pl-3">
                        {b.shoulderMobilityScore}/{b.hipMobilityScore}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export default ProfileSafetyView;
