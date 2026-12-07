import { useId, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRightLeft,
  BarChart3,
  Flame,
  Gauge,
  Plus,
  PlusCircle,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useClimbingStore } from '../store/useClimbingStore';
import {
  computeCriticalForceGiles73,
  computeCriticalForceMultiTrial,
  predictTimeToExhaustion,
} from '../engine/criticalForce';
import { computeBanisterForecast, computeEwmaAcwrSeries } from '../engine/loadModel';
import { computeGapAnalysis, computePillarScores } from '../engine/profiler';
import { gradeLabelToIrcra, ircraToGradeLabel } from '../engine/grades';
import { CitationBadge } from './CitationBadge';
import { TermTooltip } from './TermTooltip';
import type {
  CriticalForceTrial,
  Discipline,
  GradeScale,
  GripType,
  SessionLog,
} from '../types/climbing';

const DEFAULT_TRIALS: CriticalForceTrial[] = [
  { durationSec: 15, forceKg: 52.0 },
  { durationSec: 45, forceKg: 38.5 },
  { durationSec: 90, forceKg: 33.8 },
  { durationSec: 180, forceKg: 31.2 },
];

function getDisciplineLabel(discipline: Discipline): string {
  if (discipline === 'boulder') return 'Boulder Only';
  if (discipline === 'lead') return 'Lead Only';
  return 'Boulder + Lead';
}

export function AnalyticsLabView() {
  const { athlete, benchmarks, sessionLogs, activeGoal, gradeScale, addSessionLog } =
    useClimbingStore();

  const cfFormId = useId();
  const logFormId = useId();
  const gradeConvId = useId();

  const activeDiscipline: Discipline =
    activeGoal.discipline ?? athlete.primaryDiscipline ?? 'combined';
  const disciplineLabel = getDisciplineLabel(activeDiscipline);
  const safeWeightKg = Number.isFinite(athlete.weightKg) && athlete.weightKg > 0 ? athlete.weightKg : 60;

  const latestBenchmark = benchmarks[benchmarks.length - 1];

  // --- Critical Force State ---
  const [cfMethod, setCfMethod] = useState<'giles_7_3' | 'multi_trial_ols'>('giles_7_3');
  const [gilesEndForce, setGilesEndForce] = useState<number>(
    latestBenchmark?.criticalForceKg ?? 30.2
  );
  const [gilesPeakForce, setGilesPeakForce] = useState<number>(
    latestBenchmark ? Number((latestBenchmark.maxHang7sKg * 0.78).toFixed(1)) : 61.0
  );
  const [gilesReps, setGilesReps] = useState<number>(24);
  const [olsTrials, setOlsTrials] = useState<CriticalForceTrial[]>(DEFAULT_TRIALS);
  const [targetHoldForceKg, setTargetHoldForceKg] = useState<number>(42);

  const cfResult = useMemo(() => {
    if (cfMethod === 'giles_7_3') {
      const safeEnd = Number.isFinite(gilesEndForce) && gilesEndForce > 0 ? gilesEndForce : 20;
      const safePeak = Number.isFinite(gilesPeakForce) && gilesPeakForce > 0 ? gilesPeakForce : 40;
      const safeReps = Number.isFinite(gilesReps) && gilesReps >= 1 ? gilesReps : 24;
      return computeCriticalForceGiles73(safeEnd, safeWeightKg, safePeak, safeReps);
    }
    const validTrials = olsTrials.filter(
      (t) => Number.isFinite(t.durationSec) && t.durationSec > 0 && Number.isFinite(t.forceKg) && t.forceKg > 0
    );
    return computeCriticalForceMultiTrial(
      validTrials.length >= 2 ? validTrials : DEFAULT_TRIALS,
      safeWeightKg
    );
  }, [cfMethod, gilesEndForce, safeWeightKg, gilesPeakForce, gilesReps, olsTrials]);

  const predictedTteSec = useMemo(
    () =>
      predictTimeToExhaustion(
        Number.isFinite(targetHoldForceKg) && targetHoldForceKg > 0 ? targetHoldForceKg : 40,
        cfResult.criticalForceKg,
        cfResult.wPrimeKgSec
      ),
    [targetHoldForceKg, cfResult.criticalForceKg, cfResult.wPrimeKgSec]
  );

  // --- EWMA ACWR & Banister History ---
  const loadSeries = useMemo(() => computeEwmaAcwrSeries(sessionLogs), [sessionLogs]);

  const banisterHistory = useMemo(() => {
    if (loadSeries.length === 0) return [];
    return computeBanisterForecast({
      dailyLoads: loadSeries.map((d) => d.srpe),
      startDate: loadSeries[0].date,
    });
  }, [loadSeries]);

  const latestLoad = loadSeries[loadSeries.length - 1];

  // --- Quick Session Logger State ---
  const todayIso = new Date().toISOString().slice(0, 10);
  const [logDate, setLogDate] = useState<string>(todayIso);
  const [logTitle, setLogTitle] = useState<string>(
    activeDiscipline === 'lead'
      ? 'Lead Endurance + 20mm Half-Crimp'
      : 'Limit Boulder + 20mm Half-Crimp'
  );
  const [logDiscipline, setLogDiscipline] = useState<SessionLog['discipline']>(
    activeDiscipline === 'lead' ? 'lead' : 'boulder'
  );
  const [logDuration, setLogDuration] = useState<number>(95);
  const [logRpe, setLogRpe] = useState<number>(7);
  const [logEdgeMm, setLogEdgeMm] = useState<number>(20);
  const [logGrip, setLogGrip] = useState<GripType>('half_crimp');
  const [logNotice, setLogNotice] = useState<string>('');

  const handleLogSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    addSessionLog({
      date: logDate,
      title: logTitle.trim() || 'Climbing Session',
      discipline: logDiscipline,
      durationMin: logDuration,
      rpe: logRpe,
      avgEdgeMm: logEdgeMm,
      gripType: logGrip,
      completed: true,
    });
    setLogNotice(`Logged "${logTitle}" (${logDuration}m @ RPE ${logRpe}) — ACWR & Banister updated.`);
  };

  // --- IRCRA Grade Converter ---
  const initialConvIrcra =
    activeDiscipline === 'lead' ? athlete.currentLeadIrcra : athlete.currentBoulderIrcra;
  const [convIrcra, setConvIrcra] = useState<number>(initialConvIrcra);
  const [gradeInput, setGradeInput] = useState<string>(
    ircraToGradeLabel(initialConvIrcra, gradeScale)
  );
  const [gradeInputScale, setGradeInputScale] = useState<GradeScale>(gradeScale);
  const [gradeError, setGradeError] = useState<string>('');

  const handleGradeLookup = (val: string, scale: GradeScale) => {
    setGradeInput(val);
    setGradeInputScale(scale);
    const parsed = gradeLabelToIrcra(val, scale);
    if (parsed !== null) {
      setConvIrcra(parsed);
      setGradeError('');
    } else if (val.trim().length > 0) {
      setGradeError(`Unknown ${scale.replace('_', '-')} grade`);
    } else {
      setGradeError('');
    }
  };

  // --- Multivariate Regression Sensitivity / Highest-ROI Limiter ---
  const targetIrcra = useMemo(() => {
    if (activeDiscipline === 'boulder') {
      return activeGoal.targetBoulderIrcra ?? athlete.currentBoulderIrcra + 1;
    }
    if (activeDiscipline === 'lead') {
      return activeGoal.targetLeadIrcra ?? athlete.currentLeadIrcra + 1;
    }
    const boulderTarget = activeGoal.targetBoulderIrcra ?? athlete.currentBoulderIrcra + 1;
    const leadTarget = activeGoal.targetLeadIrcra ?? athlete.currentLeadIrcra + 1;
    return Math.round((boulderTarget + leadTarget) / 2);
  }, [activeDiscipline, activeGoal, athlete]);

  const pillarScores = useMemo(() => {
    if (!latestBenchmark) return [];
    return computePillarScores(athlete, latestBenchmark, targetIrcra, activeDiscipline);
  }, [athlete, latestBenchmark, targetIrcra, activeDiscipline]);

  const gapAnalysis = useMemo(() => {
    if (!latestBenchmark) return null;
    return computeGapAnalysis(athlete, latestBenchmark, targetIrcra, activeDiscipline);
  }, [athlete, latestBenchmark, targetIrcra, activeDiscipline]);

  const roiChartData = useMemo(() => {
    if (!gapAnalysis) return [];
    return gapAnalysis.limiters.map((lim, index) => ({
      ...lim,
      isTopRoi: index === 0,
    }));
  }, [gapAnalysis]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--text-primary)]">
          Telemetry &amp; Analytics Lab
        </h1>
        <p className="text-sm text-[var(--text-secondary)]">
          <TermTooltip termId="critical_force">Critical Force (CF</TermTooltip> /{' '}
          <TermTooltip termId="w_prime">W&apos;</TermTooltip>) modeling, dual-stream{' '}
          <TermTooltip termId="acwr">EWMA ACWR</TermTooltip>,{' '}
          <TermTooltip termId="banister">Banister</TermTooltip> fitness-fatigue history, and
          multivariate grade-ROI diagnostics.
        </p>
      </div>

      {/* Section 1: Critical Force (CF / W') Curve Fitter */}
      <section className="telemetry-card p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Zap className="h-5 w-5 text-[var(--accent-boulder)]" aria-hidden="true" />
            <div>
              <h3 className="font-display text-base font-semibold">
                Finger Flexor <TermTooltip termId="critical_force">Critical Force (CF)</TermTooltip>{' '}
                &amp; <TermTooltip termId="w_prime">W&apos;</TermTooltip> Curve Fitter
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Supports <TermTooltip termId="giles_7_3">Giles et al. (2021) 7s:3s</TermTooltip> 24-rep
                all-out test and <TermTooltip termId="multi_trial_ols">multi-trial OLS</TermTooltip>{' '}
                hyperbolic regression.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <CitationBadge studyId="giles_2021" compact />
            <CitationBadge studyId="giles_2019" compact />
          </div>
        </div>
        {!latestBenchmark && (
          <p className="mb-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-xs text-[var(--text-secondary)]">
            Using interactive calculator defaults — add a benchmark test in Profile &amp; Safety to pre-fill with your personal test values.
          </p>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Controls */}
          <div className="space-y-4 lg:col-span-5">
            <fieldset className="space-y-1.5">
              <legend className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Protocol Method
              </legend>
              <div className="grid grid-cols-2 gap-2">
                <label
                  className={`flex cursor-pointer items-center justify-center rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                    cfMethod === 'giles_7_3'
                      ? 'border-[var(--accent-boulder)] bg-[var(--accent-boulder-soft)] text-[var(--text-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]'
                  }`}
                >
                  <input
                    type="radio"
                    name={`${cfFormId}-method`}
                    value="giles_7_3"
                    checked={cfMethod === 'giles_7_3'}
                    onChange={() => setCfMethod('giles_7_3')}
                    className="sr-only"
                  />
                  <TermTooltip termId="giles_7_3">Giles 7s:3s</TermTooltip> (24-Rep)
                </label>
                <label
                  className={`flex cursor-pointer items-center justify-center rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                    cfMethod === 'multi_trial_ols'
                      ? 'border-[var(--accent-lead)] bg-[var(--accent-lead-soft)] text-[var(--text-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]'
                  }`}
                >
                  <input
                    type="radio"
                    name={`${cfFormId}-method`}
                    value="multi_trial_ols"
                    checked={cfMethod === 'multi_trial_ols'}
                    onChange={() => setCfMethod('multi_trial_ols')}
                    className="sr-only"
                  />
                  <TermTooltip termId="multi_trial_ols">Multi-Trial OLS</TermTooltip>
                </label>
              </div>
            </fieldset>

            {cfMethod === 'giles_7_3' ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="flex flex-col gap-1">
                  <label htmlFor={`${cfFormId}-endForce`} className="text-xs font-medium">
                    End Force (kg)
                  </label>
                  <input
                    id={`${cfFormId}-endForce`}
                    type="number"
                    step="0.5"
                    min={5}
                    max={120}
                    value={gilesEndForce}
                    onChange={(e) => setGilesEndForce(Number(e.target.value))}
                    className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-sm font-mono-telemetry"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor={`${cfFormId}-peakForce`} className="text-xs font-medium">
                    Mean Peak (kg)
                  </label>
                  <input
                    id={`${cfFormId}-peakForce`}
                    type="number"
                    step="0.5"
                    min={10}
                    max={150}
                    value={gilesPeakForce}
                    onChange={(e) => setGilesPeakForce(Number(e.target.value))}
                    className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-sm font-mono-telemetry"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor={`${cfFormId}-reps`} className="text-xs font-medium">
                    Reps Done
                  </label>
                  <input
                    id={`${cfFormId}-reps`}
                    type="number"
                    min={6}
                    max={30}
                    value={gilesReps}
                    onChange={(e) => setGilesReps(Number(e.target.value))}
                    className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-sm font-mono-telemetry"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text-secondary)]">
                    Exhaustive Trials (Duration s / Force kg)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setOlsTrials((prev) => [...prev, { durationSec: 120, forceKg: 32 }])
                    }
                    className="inline-flex items-center gap-1 rounded border border-[var(--border-strong)] px-2 py-1 text-xs font-semibold hover:bg-[var(--bg-surface-hover)]"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    Add Trial
                  </button>
                </div>
                <div className="space-y-1.5">
                  {olsTrials.map((trial, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <label className="sr-only" htmlFor={`${cfFormId}-dur-${idx}`}>
                        Trial {idx + 1} duration seconds
                      </label>
                      <input
                        id={`${cfFormId}-dur-${idx}`}
                        type="number"
                        min={5}
                        max={600}
                        value={trial.durationSec}
                        onChange={(e) =>
                          setOlsTrials((prev) =>
                            prev.map((t, i) =>
                              i === idx ? { ...t, durationSec: Number(e.target.value) } : t
                            )
                          )
                        }
                        className="w-24 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2 py-1 text-xs font-mono-telemetry"
                      />
                      <span className="text-xs text-[var(--text-muted)]">s @</span>
                      <label className="sr-only" htmlFor={`${cfFormId}-force-${idx}`}>
                        Trial {idx + 1} force kg
                      </label>
                      <input
                        id={`${cfFormId}-force-${idx}`}
                        type="number"
                        step="0.5"
                        min={5}
                        max={150}
                        value={trial.forceKg}
                        onChange={(e) =>
                          setOlsTrials((prev) =>
                            prev.map((t, i) =>
                              i === idx ? { ...t, forceKg: Number(e.target.value) } : t
                            )
                          )
                        }
                        className="w-24 rounded border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2 py-1 text-xs font-mono-telemetry"
                      />
                      <span className="text-xs text-[var(--text-muted)]">kg</span>
                      {olsTrials.length > 2 && (
                        <button
                          type="button"
                          onClick={() =>
                            setOlsTrials((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label={`Remove trial ${idx + 1}`}
                          className="p-1 text-[var(--text-muted)] hover:text-[var(--accent-risk)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* CF KPI Readout */}
            <div className="grid grid-cols-3 gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
              <div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  <TermTooltip termId="critical_force">Critical Force</TermTooltip>
                </div>
                <div className="font-mono-telemetry text-lg font-bold text-[var(--accent-lead)]">
                  {cfResult.criticalForceKg} kg
                </div>
                <div className="font-mono-telemetry text-[11px] text-[var(--text-secondary)]">
                  {cfResult.criticalForcePctBw}% BW
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  <TermTooltip termId="w_prime">W&apos;</TermTooltip> Impulse
                </div>
                <div className="font-mono-telemetry text-lg font-bold text-[var(--accent-boulder)]">
                  {cfResult.wPrimeKgSec}
                </div>
                <div className="font-mono-telemetry text-[11px] text-[var(--text-secondary)]">
                  kg·s
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  <TermTooltip termId="r_squared">Model Fit R²</TermTooltip>
                </div>
                <div className="font-mono-telemetry text-lg font-bold text-[var(--accent-optimal)]">
                  {cfResult.rSquared.toFixed(2)}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  {cfMethod === 'giles_7_3' ? '7s:3s' : 'OLS'}
                </div>
              </div>
            </div>

            {/* Time-to-Exhaustion Predictor */}
            <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2.5">
              <div className="flex items-center gap-2">
                <label htmlFor={`${cfFormId}-tteForce`} className="text-xs font-medium">
                  Target Force (kg):
                </label>
                <input
                  id={`${cfFormId}-tteForce`}
                  type="number"
                  step="1"
                  min={10}
                  max={150}
                  value={targetHoldForceKg}
                  onChange={(e) => setTargetHoldForceKg(Number(e.target.value))}
                  className="w-20 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-xs font-mono-telemetry"
                />
              </div>
              <div className="text-right">
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  Predicted <TermTooltip termId="tte">TTE</TermTooltip>
                </div>
                <div className="font-mono-telemetry text-sm font-bold text-[var(--text-primary)]">
                  {predictedTteSec === Infinity ? '∞ (Below CF)' : `${predictedTteSec} s`}
                </div>
              </div>
            </div>
          </div>

          {/* Force-Duration Curve Chart */}
          <div className="h-72 lg:col-span-7">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={cfResult.curvePoints}
                margin={{ top: 10, right: 16, left: 0, bottom: 8 }}
              >
                <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" />
                <XAxis
                  dataKey="durationSec"
                  tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                  tickFormatter={(v) => `${v}s`}
                />
                <YAxis
                  tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                  unit=" kg"
                  domain={[0, 'auto']}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--bg-surface-elevated)',
                    borderColor: 'var(--border-strong)',
                    borderRadius: '0.5rem',
                    fontSize: '12px',
                  }}
                  formatter={(value: number) => [`${value} kg`, 'Predicted Force']}
                  labelFormatter={(label) => `Duration: ${label}s`}
                />
                <ReferenceLine
                  y={cfResult.criticalForceKg}
                  stroke="var(--accent-lead)"
                  strokeDasharray="4 4"
                  label={{
                    value: `CF ${cfResult.criticalForceKg}kg (${cfResult.criticalForcePctBw}% BW)`,
                    position: 'insideTopRight',
                    fill: 'var(--accent-lead)',
                    fontSize: 11,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="predictedForceKg"
                  fill="var(--accent-boulder-soft)"
                  stroke="var(--accent-boulder)"
                  strokeWidth={2.5}
                  name="Force-Duration Curve"
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Section 2: EWMA ACWR & Banister History Charts */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* EWMA ACWR Chart */}
        <section className="telemetry-card p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Gauge className="h-5 w-5 text-[var(--accent-optimal)]" aria-hidden="true" />
              <div>
                <h3 className="font-display text-base font-semibold">
                  <TermTooltip termId="acwr">EWMA ACWR</TermTooltip> (Total Load{' '}
                  <TermTooltip termId="srpe">sRPE</TermTooltip> vs. Finger Load{' '}
                  <TermTooltip termId="fli">FLI</TermTooltip>)
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Williams et al. (2017) • Sweet spot 0.8–1.3 • Danger &gt; 1.5
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <CitationBadge studyId="williams_2017" compact />
              {latestLoad && (
                <span className="rounded bg-[var(--bg-surface-muted)] px-2 py-0.5 text-xs font-mono-telemetry">
                  Total {latestLoad.totalAcwr} | Finger {latestLoad.fingerAcwr}
                </span>
              )}
            </div>
          </div>

          <div className="h-64 w-full">
            {loadSeries.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={loadSeries} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                    minTickGap={24}
                  />
                  <YAxis domain={[0, 2.0]} tick={{ fill: 'var(--chart-axis)', fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--bg-surface-elevated)',
                      borderColor: 'var(--border-strong)',
                      borderRadius: '0.5rem',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <ReferenceArea
                    y1={0.8}
                    y2={1.3}
                    fill="var(--accent-optimal)"
                    fillOpacity={0.12}
                    label={{
                      value: 'Sweet Spot (0.8–1.3)',
                      position: 'insideTopLeft',
                      fill: 'var(--accent-optimal)',
                      fontSize: 10,
                    }}
                  />
                  <ReferenceLine
                    y={1.5}
                    stroke="var(--accent-risk)"
                    strokeDasharray="4 4"
                    label={{
                      value: 'Danger > 1.5',
                      position: 'insideTopRight',
                      fill: 'var(--accent-risk)',
                      fontSize: 10,
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="totalAcwr"
                    name="Total ACWR (sRPE)"
                    stroke="var(--accent-lead)"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="fingerAcwr"
                    name="Finger ACWR (FLI)"
                    stroke="var(--accent-boulder)"
                    strokeWidth={2.5}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-5 text-center space-y-2">
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  No sessions logged yet
                </p>
                <p className="text-xs text-[var(--text-secondary)] max-w-sm">
                  Use the Quick Session Logger below, complete a planned session, or log one with AI Coach to chart Total vs. Finger EWMA ACWR.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Banister Fitness / Fatigue / Performance History */}
        <section className="telemetry-card p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-[var(--accent-lead)]" aria-hidden="true" />
              <div>
                <h3 className="font-display text-base font-semibold">
                  <TermTooltip termId="banister">Banister</TermTooltip> Fitness / Fatigue /
                  Performance History
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  42-day rolling Impulse-Response readiness from logged sessions.
                </p>
              </div>
            </div>
            <CitationBadge studyId="banister_1975" compact />
          </div>

          <div className="h-64 w-full">
            {banisterHistory.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={banisterHistory}
                  margin={{ top: 10, right: 12, left: -12, bottom: 0 }}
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
                  <Area
                    type="monotone"
                    dataKey="fitness"
                    name="Fitness"
                    stroke="var(--accent-lead)"
                    fill="var(--accent-lead-soft)"
                    strokeWidth={2}
                  />
                  <Line
                    type="monotone"
                    dataKey="fatigue"
                    name="Fatigue"
                    stroke="var(--accent-risk)"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="performance"
                    name="Performance"
                    stroke="var(--accent-optimal)"
                    strokeWidth={2.5}
                    dot={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-5 text-center space-y-2">
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  No Banister load history yet
                </p>
                <p className="text-xs text-[var(--text-secondary)] max-w-sm">
                  Log your first climbing or hangboard session to build your rolling Fitness (CTL), Fatigue (ATL), and Performance curve.
                </p>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Section 3: Quick Session Logger + IRCRA Converter */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Quick Session Logger */}
        <section className="telemetry-card p-5 lg:col-span-7" aria-labelledby={`${logFormId}-h`}>
          <div className="mb-3 flex items-center gap-2">
            <PlusCircle className="h-5 w-5 text-[var(--accent-optimal)]" aria-hidden="true" />
            <h3 id={`${logFormId}-h`} className="font-display text-base font-semibold">
              Quick Session Logger (Updates ACWR &amp; Banister Live)
            </h3>
          </div>

          <form
            onSubmit={handleLogSubmit}
            aria-labelledby={`${logFormId}-h`}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
          >
            <div className="flex flex-col gap-1 sm:col-span-2">
              <label htmlFor={`${logFormId}-title`} className="text-xs font-semibold">
                Session Title
              </label>
              <input
                id={`${logFormId}-title`}
                name="title"
                type="text"
                required
                value={logTitle}
                onChange={(e) => setLogTitle(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-1.5 text-sm"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor={`${logFormId}-date`} className="text-xs font-semibold">
                Date
              </label>
              <input
                id={`${logFormId}-date`}
                name="date"
                type="date"
                required
                value={logDate}
                onChange={(e) => setLogDate(e.target.value)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-1.5 text-sm font-mono-telemetry"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor={`${logFormId}-disc`} className="text-xs font-semibold">
                Discipline
              </label>
              <select
                id={`${logFormId}-disc`}
                name="discipline"
                value={logDiscipline}
                onChange={(e) => setLogDiscipline(e.target.value as SessionLog['discipline'])}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-1.5 text-sm"
              >
                <option value="boulder">Boulder</option>
                <option value="lead">Lead</option>
                <option value="strength">Strength / Hangboard</option>
                <option value="conditioning">Conditioning</option>
                <option value="mobility">Mobility</option>
                <option value="competition">Competition</option>
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor={`${logFormId}-dur`} className="text-xs font-semibold">
                Duration (min)
              </label>
              <input
                id={`${logFormId}-dur`}
                name="durationMin"
                type="number"
                min={10}
                max={240}
                value={logDuration}
                onChange={(e) => setLogDuration(Number(e.target.value))}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-1.5 text-sm font-mono-telemetry"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor={`${logFormId}-rpe`} className="text-xs font-semibold">
                Session <TermTooltip termId="rpe">RPE</TermTooltip> (1–10)
              </label>
              <input
                id={`${logFormId}-rpe`}
                name="rpe"
                type="number"
                min={1}
                max={10}
                value={logRpe}
                onChange={(e) => setLogRpe(Number(e.target.value))}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-1.5 text-sm font-mono-telemetry"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor={`${logFormId}-edge`} className="text-xs font-semibold">
                Avg Edge Depth (mm)
              </label>
              <input
                id={`${logFormId}-edge`}
                name="avgEdgeMm"
                type="number"
                min={6}
                max={40}
                value={logEdgeMm}
                onChange={(e) => setLogEdgeMm(Number(e.target.value))}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-1.5 text-sm font-mono-telemetry"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor={`${logFormId}-grip`} className="text-xs font-semibold">
                <TermTooltip termId="grips">Primary Grip</TermTooltip>
              </label>
              <select
                id={`${logFormId}-grip`}
                name="gripType"
                value={logGrip}
                onChange={(e) => setLogGrip(e.target.value as GripType)}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-1.5 text-sm"
              >
                <option value="half_crimp">Half Crimp</option>
                <option value="open_hand">Open Hand</option>
                <option value="full_crimp">Full Crimp</option>
                <option value="pinch">Pinch</option>
                <option value="sloper">Sloper</option>
              </select>
            </div>

            <div className="flex items-end">
              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent-optimal)] px-4 py-2 text-sm font-semibold text-white transition hover:opacity-95"
              >
                <Flame className="h-4 w-4" aria-hidden="true" />
                Log Session
              </button>
            </div>

            <div
              role="status"
              aria-live="polite"
              className="text-xs text-[var(--accent-optimal)] sm:col-span-2 lg:col-span-3"
            >
              {logNotice}
            </div>
          </form>
        </section>

        {/* IRCRA Grade Converter */}
        <section className="telemetry-card p-5 lg:col-span-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ArrowRightLeft className="h-5 w-5 text-[var(--accent-lead)]" aria-hidden="true" />
              <h3 className="font-display text-base font-semibold">
                <TermTooltip termId="ircra">IRCRA</TermTooltip> Grade Converter
              </h3>
            </div>
            <CitationBadge studyId="draper_2015" compact />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor={`${gradeConvId}-ircra`} className="text-xs font-semibold">
                <TermTooltip termId="ircra">IRCRA</TermTooltip> (1–32)
              </label>
              <input
                id={`${gradeConvId}-ircra`}
                type="number"
                min={1}
                max={32}
                value={convIrcra}
                onChange={(e) => {
                  const val = Math.max(1, Math.min(32, Number(e.target.value) || 1));
                  setConvIrcra(val);
                  setGradeInput(ircraToGradeLabel(val, gradeInputScale));
                  setGradeError('');
                }}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-1.5 text-sm font-mono-telemetry"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor={`${gradeConvId}-scale`} className="text-xs font-semibold">
                Input Scale &amp; Grade
              </label>
              <div className="flex gap-1.5">
                <select
                  id={`${gradeConvId}-scale`}
                  value={gradeInputScale}
                  onChange={(e) => handleGradeLookup(gradeInput, e.target.value as GradeScale)}
                  aria-label="Grade scale"
                  className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2 py-1.5 text-xs"
                >
                  <option value="font">Font</option>
                  <option value="v_scale">V-Scale</option>
                  <option value="french">French</option>
                  <option value="yds">YDS</option>
                </select>
                <input
                  type="text"
                  aria-label="Grade value"
                  value={gradeInput}
                  onChange={(e) => handleGradeLookup(e.target.value, gradeInputScale)}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-sm font-mono-telemetry"
                />
              </div>
              {gradeError && (
                <span className="text-[11px] text-[var(--accent-risk)]">{gradeError}</span>
              )}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-4 gap-2">
            {(
              [
                { label: 'Font', val: ircraToGradeLabel(convIrcra, 'font') },
                { label: 'Hueco V', val: ircraToGradeLabel(convIrcra, 'v_scale') },
                { label: 'French', val: ircraToGradeLabel(convIrcra, 'french') },
                { label: 'YDS', val: ircraToGradeLabel(convIrcra, 'yds') },
              ] as const
            ).map((item) => (
              <div
                key={item.label}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-2.5 text-center"
              >
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  {item.label}
                </div>
                <div className="mt-0.5 font-mono-telemetry text-base font-bold text-[var(--text-primary)]">
                  {item.val}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Section 4: Multivariate Regression Sensitivity ("Highest-ROI Limiter") */}
      <section className="telemetry-card p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-[var(--accent-risk)]" aria-hidden="true" />
            <div>
              <h3 className="font-display text-base font-semibold">
                Multivariate Regression Sensitivity —{' '}
                <TermTooltip termId="roi_limiter">Highest-ROI Limiters</TermTooltip>
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Predicted <TermTooltip termId="ircra">IRCRA</TermTooltip> grade gain per +10%
                pillar improvement toward {disciplineLabel.toLowerCase()} target IRCRA {targetIrcra}.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 text-xs font-mono-telemetry">
            <span className="rounded bg-[var(--bg-surface-muted)] px-2.5 py-1 font-semibold">
              {disciplineLabel}
            </span>
            {gapAnalysis && activeDiscipline !== 'lead' && (
              <span className="rounded bg-[var(--accent-boulder-soft)] px-2.5 py-1 text-[var(--accent-boulder)]">
                Pred. Boulder: {gapAnalysis.predictedBoulderIrcra}
              </span>
            )}
            {gapAnalysis && activeDiscipline !== 'boulder' && (
              <span className="rounded bg-[var(--accent-lead-soft)] px-2.5 py-1 text-[var(--accent-lead)]">
                Pred. Lead: {gapAnalysis.predictedLeadIrcra}
              </span>
            )}
            {gapAnalysis && (
              <span className="rounded bg-[var(--bg-surface-muted)] px-2.5 py-1">
                Phys vs Tech Δ: {gapAnalysis.physicalVsTechnicalDelta > 0 ? '+' : ''}
                {gapAnalysis.physicalVsTechnicalDelta}
              </span>
            )}
          </div>
        </div>

        {gapAnalysis ? (
          <div className="space-y-4">
            {pillarScores.length > 0 && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                {pillarScores.map((pillar) => {
                  const pct =
                    pillar.targetNormValue > 0 && Number.isFinite(pillar.athleteValue)
                      ? Math.round((pillar.athleteValue / pillar.targetNormValue) * 100)
                      : 100;
                  return (
                    <div
                      key={pillar.key}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-2.5"
                    >
                      <div className="truncate text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        {pillar.label}
                      </div>
                      <div className="mt-0.5 font-mono-telemetry text-sm font-bold text-[var(--text-primary)]">
                        {pillar.athleteValue.toFixed(1)}{' '}
                        <span className="text-[10px] font-normal text-[var(--text-muted)]">
                          {pillar.unit}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono-telemetry text-[var(--text-secondary)]">
                        {pct}% of target norm
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="h-64 lg:col-span-7">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={roiChartData}
                    layout="vertical"
                    margin={{ top: 5, right: 20, left: 20, bottom: 5 }}
                  >
                    <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" />
                    <XAxis
                      type="number"
                      tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                      unit=" IRCRA"
                    />
                    <YAxis
                      type="category"
                      dataKey="pillar"
                      width={140}
                      tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--bg-surface-elevated)',
                        borderColor: 'var(--border-strong)',
                        borderRadius: '0.5rem',
                        fontSize: '12px',
                      }}
                      formatter={(val: number) => [`+${val} IRCRA / 10%`, 'ROI Grade Gain']}
                    />
                    <Bar dataKey="roiGradeGainPer10Pct" name="ROI Grade Gain (+IRCRA / 10%)">
                      {roiChartData.map((entry, idx) => (
                        <Cell
                          key={entry.pillar}
                          fill={idx === 0 ? 'var(--accent-boulder)' : 'var(--accent-lead)'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="space-y-2 lg:col-span-5">
                {gapAnalysis.limiters.slice(0, 4).map((lim, idx) => (
                  <div
                    key={lim.pillar}
                    className={`rounded-lg border p-3 text-xs ${
                      idx === 0
                        ? 'border-[var(--accent-boulder-border)] bg-[var(--accent-boulder-soft)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--text-primary)]">
                        {idx === 0 ? '★ Top ROI: ' : ''}
                        {lim.pillar}
                      </span>
                      <span className="font-mono-telemetry font-bold text-[var(--accent-boulder)]">
                        +{lim.roiGradeGainPer10Pct} IRCRA
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                      {lim.recommendation}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-5 py-8 text-center space-y-2.5">
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              No benchmark tests recorded yet
            </p>
            <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
              Add a baseline benchmark in Profile &amp; Safety to unlock your 6-pillar scores and {disciplineLabel.toLowerCase()} highest-ROI grade limiters.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  window.location.hash = '#profile';
                }}
                className="rounded-lg bg-[var(--accent-lead)] px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90 cursor-pointer"
              >
                Open Profile &amp; Safety
              </button>
              <button
                type="button"
                onClick={() => {
                  window.location.hash = '#coach';
                }}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              >
                Ask AI Coach
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
