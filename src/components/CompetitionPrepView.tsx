import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import {
  CheckSquare,
  Clock,
  Pause,
  Play,
  RotateCcw,
  Square,
  Timer,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import { useClimbingStore } from '../store/useClimbingStore';
import { computeLeadPacingBudget, simulateIfscCompetition } from '../engine/competition';
import { ircraToGradeLabel } from '../engine/grades';
import { CitationBadge } from './CitationBadge';
import { TermTooltip } from './TermTooltip';
import type { CompetitionSimInput, Discipline } from '../types/climbing';

interface ChecklistItem {
  id: string;
  phase: 'T-24h & Peaking' | 'Isolation & Warm-Up' | 'Round Execution';
  label: ReactNode;
  ariaLabel: string;
  detail: ReactNode;
  studyId?: string;
}

function getDisciplineLabel(discipline: Discipline): string {
  if (discipline === 'boulder') return 'Boulder Only';
  if (discipline === 'lead') return 'Lead Only';
  return 'Boulder + Lead';
}

function buildCompetitionChecklist(params: {
  discipline: Discipline;
  isYouth: boolean;
  isMasters: boolean;
  sex: 'female' | 'male';
}): ChecklistItem[] {
  const { discipline, isYouth, isMasters, sex } = params;
  const showRedsFraming = isYouth || sex === 'female';

  return [
    {
      id: 'chk-fuel',
      phase: 'T-24h & Peaking',
      label: showRedsFraming
        ? 'High-Availability Carbohydrate & Hydration Fueling'
        : 'Pre-Round Carbohydrate & Electrolyte Fueling',
      ariaLabel: showRedsFraming
        ? 'High-Availability Carbohydrate & Hydration Fueling'
        : 'Pre-Round Carbohydrate & Electrolyte Fueling',
      detail: showRedsFraming ? (
        <>
          Maintain full <TermTooltip termId="reds">energy availability</TermTooltip> (3–5 g/kg CHO
          day-before + pre-round snack). Never restrict intake.
        </>
      ) : (
        'Top off muscle glycogen (3–5 g/kg CHO the day before + digestible pre-round snack and electrolytes).'
      ),
      studyId: showRedsFraming ? 'mountjoy_2023' : undefined,
    },
    {
      id: 'chk-sleep',
      phase: 'T-24h & Peaking',
      label: isYouth
        ? '8.5+ Hours Sleep & Taper Check'
        : isMasters
          ? '7.5–8.5 Hours Sleep, Tendon Check & Taper'
          : '7.5–8.5 Hours Sleep & Taper Check',
      ariaLabel: isYouth
        ? '8.5+ Hours Sleep & Taper Check'
        : isMasters
          ? '7.5-8.5 Hours Sleep, Tendon Check & Taper'
          : '7.5-8.5 Hours Sleep & Taper Check',
      detail: isMasters
        ? 'Verify readiness score >= 75, check finger/pulley morning stiffness, and allow extra joint warm-up time.'
        : 'Verify readiness score >= 75 and zero acute finger morning stiffness.',
    },
    {
      id: 'chk-warmup-hangs',
      phase: 'Isolation & Warm-Up',
      label: (
        <>
          {isMasters ? 'Progressive Tendon-Safe ' : 'Neural '}Recruitment Hangs (3 × 5s @{' '}
          {isMasters ? '65–80%' : '70–85%'} <TermTooltip termId="mvc">MVC</TermTooltip>)
        </>
      ),
      ariaLabel: isMasters
        ? 'Progressive Tendon-Safe Recruitment Hangs (3 x 5s @ 65-80% MVC)'
        : 'Neural Recruitment Hangs (3 x 5s @ 70-85% MVC)',
      detail: (
        <>
          20mm half-crimp on portable edge with 2 min full rest —{' '}
          {isMasters
            ? 'ramp gradually over 15 min to protect pulleys and prime '
            : 'prime '}
          <TermTooltip termId="rfd">RFD</TermTooltip> without pump.
        </>
      ),
      studyId: 'levernier_2019',
    },
    {
      id: 'chk-warmup-boulder',
      phase: 'Isolation & Warm-Up',
      label:
        discipline === 'lead' ? (
          <>
            Progressive <TermTooltip termId="flash_onsight_rp">Onsight</TermTooltip>-Pace Warm-Up
            Routes (3–4 easy pitches)
          </>
        ) : (
          <>
            Progressive <TermTooltip termId="flash_onsight_rp">Flash</TermTooltip>-Pace Boulders
            (4–6 problems)
          </>
        ),
      ariaLabel:
        discipline === 'lead'
          ? 'Progressive Onsight-Pace Warm-Up Routes (3-4 easy pitches)'
          : 'Progressive Flash-Pace Boulders (4-6 problems)',
      detail:
        discipline === 'lead'
          ? 'Build gentle forearm blood flow without deep pump; finish 15–20 min before observation.'
          : 'Ramp from V2 to flash-2 level; stop 15 min before call-out.',
      studyId: 'winkler_2022',
    },
    {
      id: 'chk-observation',
      phase: 'Round Execution',
      label:
        discipline === 'boulder' ? (
          '2-Min Boulder Preview & First-Attempt Beta Plan'
        ) : discipline === 'lead' ? (
          <>
            <TermTooltip termId="ifsc_lead">6-Min Lead Route Observation</TermTooltip> &amp; Clip
            Mapping
          </>
        ) : (
          <>
            <TermTooltip termId="ifsc_lead">6-Min Lead Observation</TermTooltip> / 2-Min Boulder
            Preview
          </>
        ),
      ariaLabel:
        discipline === 'boulder'
          ? '2-Min Boulder Preview & First-Attempt Beta Plan'
          : discipline === 'lead'
            ? '6-Min Lead Route Observation & Clip Mapping'
            : '6-Min Lead Observation / 2-Min Boulder Preview',
      detail:
        discipline === 'boulder' ? (
          <>
            Visualize opening sequence, Zone hold body position, and{' '}
            <TermTooltip termId="crux">crux</TermTooltip> beta before stepping on the mat.
          </>
        ) : discipline === 'lead' ? (
          <>
            Map clip positions, <TermTooltip termId="crux">crux</TermTooltip> hand/foot sequences,
            and 2–3 shake-out rests within the 360s clock.
          </>
        ) : (
          <>
            Map clip positions, <TermTooltip termId="crux">crux</TermTooltip> hand/foot sequences,
            and 2–3 shake-out rests.
          </>
        ),
    },
    {
      id: 'chk-active-shake',
      phase: 'Round Execution',
      label:
        discipline === 'boulder'
          ? 'Active Hand-Shaking & Breathing Between Attempts'
          : discipline === 'lead'
            ? 'Active Hand-Shaking On Rest Jugs & Pre-Crux'
            : 'Active Hand-Shaking Between Attempts & On Rest Jugs',
      ariaLabel:
        discipline === 'boulder'
          ? 'Active Hand-Shaking & Breathing Between Attempts'
          : discipline === 'lead'
            ? 'Active Hand-Shaking On Rest Jugs & Pre-Crux'
            : 'Active Hand-Shaking Between Attempts & On Rest Jugs',
      detail: 'Accelerates forearm reoxygenation and clears metabolites faster than passive rest.',
      studyId: 'balas_2016',
    },
  ];
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function CompetitionPrepView() {
  const { athlete, activeGoal, benchmarks, readinessLogs, gradeScale } = useClimbingStore();
  const formId = useId();

  const activeDiscipline: Discipline =
    activeGoal.discipline ?? athlete.primaryDiscipline ?? 'combined';
  const disciplineLabel = getDisciplineLabel(activeDiscipline);
  const isYouth = athlete.age < 19;
  const isMasters = athlete.age >= 35;
  const divisionLabel = isYouth
    ? `Youth Division (${athlete.age}y)`
    : isMasters
      ? `Masters Division (${athlete.age}y)`
      : `Senior / Open (${athlete.age}y)`;

  const safeWeightKg = Number.isFinite(athlete.weightKg) && athlete.weightKg > 0 ? athlete.weightKg : 60;
  const latestBenchmark = benchmarks[benchmarks.length - 1];
  const latestReadiness = readinessLogs[readinessLogs.length - 1];

  const cfPctBw = latestBenchmark
    ? Number(((latestBenchmark.criticalForceKg / safeWeightKg) * 100).toFixed(1))
    : 52;
  const rfd200PctBw = latestBenchmark
    ? Number(((latestBenchmark.rfd200msKgPerSec / safeWeightKg) * 100).toFixed(1))
    : 500;
  const readinessScore = latestReadiness?.score ?? 80;

  // --- Optional secondary simulator toggle for single-discipline athletes ---
  const [showOptionalSecondary, setShowOptionalSecondary] = useState<boolean>(false);
  useEffect(() => {
    setShowOptionalSecondary(false);
  }, [activeDiscipline]);

  // --- Boulder Round Simulator State ---
  const [compLevel, setCompLevel] = useState<CompetitionSimInput['competitionLevel']>(
    activeGoal.competitionLevel ?? 'national'
  );
  const [boulderFormatSec, setBoulderFormatSec] = useState<240 | 300>(240);
  const [boulderGrades, setBoulderGrades] = useState<number[]>([21, 22, 23, 24]);

  // Live Rotation Timer
  const [boulderTimerSec, setBoulderTimerSec] = useState<number>(240);
  const [boulderTimerRunning, setBoulderTimerRunning] = useState<boolean>(false);

  useEffect(() => {
    if (!boulderTimerRunning) return;
    const id = window.setInterval(() => {
      setBoulderTimerSec((prev) => {
        if (prev <= 1) {
          setBoulderTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [boulderTimerRunning]);

  // --- Lead 6-Min Pacing Budgeter State ---
  const [leadMoves, setLeadMoves] = useState<number>(44);
  const [leadCruxIrcra, setLeadCruxIrcra] = useState<number>(23);
  const [clipCount, setClipCount] = useState<number>(11);
  const [secPerClip, setSecPerClip] = useState<number>(3.5);
  const [restCount, setRestCount] = useState<number>(3);
  const [secPerRest, setSecPerRest] = useState<number>(18);
  const [secPerMove, setSecPerMove] = useState<number>(4.0);

  // Lead Observation Timer (6 min = 360s)
  const [leadObsSec, setLeadObsSec] = useState<number>(360);
  const [leadObsRunning, setLeadObsRunning] = useState<boolean>(false);

  useEffect(() => {
    if (!leadObsRunning) return;
    const id = window.setInterval(() => {
      setLeadObsRunning((running) => running);
      setLeadObsSec((prev) => {
        if (prev <= 1) {
          setLeadObsRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [leadObsRunning]);

  // --- Simulation Outputs ---
  const simResult = useMemo(
    () =>
      simulateIfscCompetition({
        discipline: activeDiscipline,
        boulderIrcra: athlete.currentBoulderIrcra,
        leadIrcra: athlete.currentLeadIrcra,
        flashBoulderIrcra: athlete.flashBoulderIrcra,
        onsightLeadIrcra: athlete.onsightLeadIrcra,
        criticalForcePctBw: cfPctBw,
        rfd200PctBw,
        readinessScore,
        competitionLevel: compLevel,
        boulderRoundGradesIrcra: boulderGrades,
        leadRouteLengthMoves: leadMoves,
        leadRouteCruxIrcra: leadCruxIrcra,
      }),
    [
      activeDiscipline,
      athlete.currentBoulderIrcra,
      athlete.currentLeadIrcra,
      athlete.flashBoulderIrcra,
      athlete.onsightLeadIrcra,
      cfPctBw,
      rfd200PctBw,
      readinessScore,
      compLevel,
      boulderGrades,
      leadMoves,
      leadCruxIrcra,
    ]
  );

  const boulderInsights = useMemo(
    () => simResult.keyInsights.filter((ins) => !/lead\b/i.test(ins)),
    [simResult.keyInsights]
  );
  const leadInsights = useMemo(
    () => simResult.keyInsights.filter((ins) => !/boulder\b/i.test(ins)),
    [simResult.keyInsights]
  );

  const checklistItems = useMemo(
    () =>
      buildCompetitionChecklist({
        discipline: activeDiscipline,
        isYouth,
        isMasters,
        sex: athlete.sex,
      }),
    [activeDiscipline, isYouth, isMasters, athlete.sex]
  );

  const leadBudget = useMemo(
    () =>
      computeLeadPacingBudget({
        routeLengthMoves: leadMoves,
        clipCount,
        secPerClip,
        restCount,
        secPerRest,
        secPerMove,
      }),
    [leadMoves, clipCount, secPerClip, restCount, secPerRest, secPerMove]
  );

  const totalUsedSec =
    leadBudget.climbingMoveTimeSec + leadBudget.clipTimeSec + leadBudget.restTimeSec;
  const remainingMarginSec = Number((360 - totalUsedSec).toFixed(1));

  // --- Checklist State ---
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({
    'chk-fuel': true,
    'chk-warmup-hangs': true,
  });

  const toggleChecklist = (id: string) => {
    setCheckedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const completedChecklistCount = checklistItems.filter((c) => checkedIds[c.id]).length;

  const showBoulderSim = activeDiscipline !== 'lead' || showOptionalSecondary;
  const showLeadSim = activeDiscipline !== 'boulder' || showOptionalSecondary;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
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
            <span className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">
              {divisionLabel}
            </span>
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            IFSC Competition Prep &amp; Round Simulator
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            {activeDiscipline === 'boulder' ? (
              <>
                Model 4/5-min <TermTooltip termId="ifsc_boulder">Boulder</TermTooltip> rotations,
                flash efficiency, and competition-day peaking execution for {athlete.name}.
              </>
            ) : activeDiscipline === 'lead' ? (
              <>
                Model <TermTooltip termId="ifsc_lead">6-min Lead</TermTooltip> pacing budgets, crux
                pass odds, and competition-day peaking execution for {athlete.name}.
              </>
            ) : (
              <>
                Model 4/5-min <TermTooltip termId="ifsc_boulder">Boulder</TermTooltip> rotations,{' '}
                <TermTooltip termId="ifsc_lead">6-min Lead</TermTooltip> pacing budgets, and
                competition-day peaking execution for {athlete.name}.
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor={`${formId}-compLevel`} className="text-xs font-semibold">
            Field Level:
          </label>
          <select
            id={`${formId}-compLevel`}
            value={compLevel}
            onChange={(e) =>
              setCompLevel(e.target.value as CompetitionSimInput['competitionLevel'])
            }
            className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold"
          >
            <option value="regional">Regional</option>
            <option value="national">National</option>
            <option value="international">International / IFSC</option>
          </select>
        </div>
      </div>

      {/* Discipline-Aware Projection KPI Strip */}
      <section
        className={`grid gap-3 ${
          activeDiscipline === 'combined'
            ? 'grid-cols-2 lg:grid-cols-4'
            : 'grid-cols-1 sm:grid-cols-3'
        }`}
      >
        {activeDiscipline !== 'lead' && (
          <div className="telemetry-card p-4">
            <div className="text-xs text-[var(--text-muted)]">
              <TermTooltip termId="ifsc_boulder">IFSC Boulder</TermTooltip> Expected
            </div>
            <div className="mt-1 font-mono-telemetry text-2xl font-bold text-[var(--accent-boulder)]">
              {simResult.boulderExpectedScore} / 100
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
              <TermTooltip termId="ifsc_boulder">Top</TermTooltip>{' '}
              {simResult.boulderTopProbabilityPct}% •{' '}
              <TermTooltip termId="ifsc_boulder">Zone</TermTooltip>{' '}
              {simResult.boulderZoneProbabilityPct}%
            </div>
          </div>
        )}

        {activeDiscipline !== 'boulder' && (
          <div className="telemetry-card p-4">
            <div className="text-xs text-[var(--text-muted)]">
              <TermTooltip termId="ifsc_lead">IFSC Lead</TermTooltip> Expected
            </div>
            <div className="mt-1 font-mono-telemetry text-2xl font-bold text-[var(--accent-lead)]">
              {simResult.leadExpectedScore} / 100
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
              <TermTooltip termId="crux">Crux</TermTooltip> Pass{' '}
              {simResult.leadCruxPassProbabilityPct}%
            </div>
          </div>
        )}

        {activeDiscipline === 'combined' ? (
          <div className="telemetry-card p-4">
            <div className="text-xs text-[var(--text-muted)]">Combined Projected</div>
            <div className="mt-1 font-mono-telemetry text-2xl font-bold text-[var(--accent-optimal)]">
              {simResult.combinedExpectedScore} / 200
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
              Est. Rank Percentile: {simResult.projectedRankPercentile}th
            </div>
          </div>
        ) : (
          <div className="telemetry-card p-4">
            <div className="text-xs text-[var(--text-muted)]">Projected Field Standing</div>
            <div className="mt-1 font-mono-telemetry text-2xl font-bold text-[var(--accent-optimal)]">
              {simResult.projectedRankPercentile}th pct
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
              {compLevel.charAt(0).toUpperCase() + compLevel.slice(1)} {disciplineLabel} field
            </div>
          </div>
        )}

        {activeDiscipline !== 'lead' ? (
          <div className="telemetry-card p-4">
            <div className="text-xs text-[var(--text-muted)]">Boulder Efficiency</div>
            <div className="mt-1 font-mono-telemetry text-2xl font-bold text-[var(--text-primary)]">
              {simResult.boulderExpectedAttemptsPerTop} att/top
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
              <TermTooltip termId="flash_onsight_rp">Flash</TermTooltip>{' '}
              {ircraToGradeLabel(
                athlete.flashBoulderIrcra,
                gradeScale === 'french' || gradeScale === 'yds' ? 'font' : gradeScale
              )}{' '}
              vs <TermTooltip termId="flash_onsight_rp">RP</TermTooltip>{' '}
              {ircraToGradeLabel(
                athlete.currentBoulderIrcra,
                gradeScale === 'french' || gradeScale === 'yds' ? 'font' : gradeScale
              )}
            </div>
          </div>
        ) : (
          <div className="telemetry-card p-4">
            <div className="text-xs text-[var(--text-muted)]">Lead Onsight Margin</div>
            <div className="mt-1 font-mono-telemetry text-2xl font-bold text-[var(--text-primary)]">
              {simResult.leadExpectedHighpointPct}% route
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
              <TermTooltip termId="flash_onsight_rp">Onsight</TermTooltip>{' '}
              {ircraToGradeLabel(
                athlete.onsightLeadIrcra,
                gradeScale === 'yds' || gradeScale === 'french' ? gradeScale : 'french'
              )}{' '}
              vs <TermTooltip termId="flash_onsight_rp">RP</TermTooltip>{' '}
              {ircraToGradeLabel(
                athlete.currentLeadIrcra,
                gradeScale === 'yds' || gradeScale === 'french' ? gradeScale : 'french'
              )}
            </div>
          </div>
        )}
      </section>

      {/* Main Simulators Grid */}
      <div
        className={`grid grid-cols-1 gap-6 ${
          showBoulderSim && showLeadSim ? 'xl:grid-cols-2' : ''
        }`}
      >
        {/* 1. IFSC Boulder Round Simulator */}
        {showBoulderSim && (
        <section className="telemetry-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Trophy className="h-5 w-5 text-[var(--accent-boulder)]" aria-hidden="true" />
              <div>
                <h3 className="font-display text-base font-semibold">
                  IFSC Indoor Boulder Round Simulator
                  {activeDiscipline === 'lead' && (
                    <span className="ml-2 rounded bg-[var(--bg-surface-muted)] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                      Optional
                    </span>
                  )}
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  4-problem rotation • 25 pts/Top, 10 pts/Zone, -0.1 pt/attempt.
                </p>
              </div>
            </div>
            <CitationBadge studyId="winkler_2022" compact />
          </div>

          {/* Rotation Format + Live Clock */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setBoulderFormatSec(240);
                  setBoulderTimerSec(240);
                  setBoulderTimerRunning(false);
                }}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                  boulderFormatSec === 240
                    ? 'border-[var(--accent-boulder)] bg-[var(--accent-boulder-soft)] text-[var(--text-primary)]'
                    : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                4-Min Finals
              </button>
              <button
                type="button"
                onClick={() => {
                  setBoulderFormatSec(300);
                  setBoulderTimerSec(300);
                  setBoulderTimerRunning(false);
                }}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                  boulderFormatSec === 300
                    ? 'border-[var(--accent-boulder)] bg-[var(--accent-boulder-soft)] text-[var(--text-primary)]'
                    : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                5-Min Qual/Semi
              </button>
            </div>

            <div className="flex items-center gap-2">
              <span className="font-mono-telemetry text-xl font-bold text-[var(--accent-boulder)]">
                {formatClock(boulderTimerSec)}
              </span>
              <button
                type="button"
                onClick={() => setBoulderTimerRunning((r) => !r)}
                aria-label={boulderTimerRunning ? 'Pause boulder timer' : 'Start boulder timer'}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1.5 hover:bg-[var(--bg-surface-hover)]"
              >
                {boulderTimerRunning ? (
                  <Pause className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Play className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setBoulderTimerRunning(false);
                  setBoulderTimerSec(boulderFormatSec);
                }}
                aria-label="Reset boulder timer"
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1.5 hover:bg-[var(--bg-surface-hover)]"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* 4 Boulder Problem Grades */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {boulderGrades.map((g, idx) => {
              const boulderScale =
                gradeScale === 'v_scale' || gradeScale === 'font' ? gradeScale : 'font';
              return (
                <div
                  key={idx}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-2.5"
                >
                  <label
                    htmlFor={`${formId}-b-${idx}`}
                    className="block text-[11px] font-semibold text-[var(--text-muted)]"
                  >
                    Boulder {idx + 1} ({ircraToGradeLabel(g, boulderScale)})
                  </label>
                  <input
                    id={`${formId}-b-${idx}`}
                    type="number"
                    min={12}
                    max={30}
                    value={g}
                    onChange={(e) =>
                      setBoulderGrades((prev) =>
                        prev.map((val, i) => (i === idx ? Number(e.target.value) : val))
                      )
                    }
                    className="mt-1 w-full rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-xs font-mono-telemetry"
                  />
                </div>
              );
            })}
          </div>

          {/* Strategic Insights */}
          <div className="space-y-1.5">
            {(activeDiscipline === 'combined' ? simResult.keyInsights : boulderInsights).map(
              (insight, i) => (
                <div
                  key={i}
                  className="flex items-start gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-xs text-[var(--text-secondary)]"
                >
                  <TrendingUp
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-boulder)]"
                    aria-hidden="true"
                  />
                  <span>{insight}</span>
                </div>
              )
            )}
          </div>
        </section>
        )}

        {/* 2. IFSC Lead 6-Min Route-Reading & Pacing Budgeter */}
        {showLeadSim && (
        <section className="telemetry-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Timer className="h-5 w-5 text-[var(--accent-lead)]" aria-hidden="true" />
              <div>
                <h3 className="font-display text-base font-semibold">
                  <TermTooltip termId="ifsc_lead">IFSC Lead</TermTooltip> 6-Min Route-Reading &amp;
                  Pacing Budgeter
                  {activeDiscipline === 'boulder' && (
                    <span className="ml-2 rounded bg-[var(--bg-surface-muted)] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                      Optional
                    </span>
                  )}
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  360s climbing clock • Clip/rest allocation &amp;{' '}
                  <TermTooltip termId="ifsc_lead">highpoint</TermTooltip> projection.
                </p>
              </div>
            </div>
            <CitationBadge studyId="medernach_2016" compact />
          </div>

          {/* 6-Min Observation Clock */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
            <div className="flex items-center gap-2 text-xs">
              <Clock className="h-4 w-4 text-[var(--accent-lead)]" aria-hidden="true" />
              <span className="font-semibold">
                <TermTooltip termId="ifsc_lead">6-Min Route Observation</TermTooltip> Clock
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-mono-telemetry text-xl font-bold text-[var(--accent-lead)]">
                {formatClock(leadObsSec)}
              </span>
              <button
                type="button"
                onClick={() => setLeadObsRunning((r) => !r)}
                aria-label={leadObsRunning ? 'Pause observation timer' : 'Start observation timer'}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1.5 hover:bg-[var(--bg-surface-hover)]"
              >
                {leadObsRunning ? (
                  <Pause className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Play className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLeadObsRunning(false);
                  setLeadObsSec(360);
                }}
                aria-label="Reset observation timer"
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1.5 hover:bg-[var(--bg-surface-hover)]"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Lead Pacing Controls */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1">
              <label htmlFor={`${formId}-moves`} className="text-xs font-medium">
                Route Moves
              </label>
              <input
                id={`${formId}-moves`}
                type="number"
                min={15}
                max={80}
                value={leadMoves}
                onChange={(e) => setLeadMoves(Number(e.target.value))}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs font-mono-telemetry"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${formId}-secMove`} className="text-xs font-medium">
                Sec / Move
              </label>
              <input
                id={`${formId}-secMove`}
                type="number"
                step="0.2"
                min={2}
                max={8}
                value={secPerMove}
                onChange={(e) => setSecPerMove(Number(e.target.value))}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs font-mono-telemetry"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${formId}-crux`} className="text-xs font-medium">
                <TermTooltip termId="crux">Crux</TermTooltip>{' '}
                <TermTooltip termId="ircra">IRCRA</TermTooltip> (
                {ircraToGradeLabel(leadCruxIrcra, gradeScale === 'yds' || gradeScale === 'french' ? gradeScale : 'french')}
                )
              </label>
              <input
                id={`${formId}-crux`}
                type="number"
                min={12}
                max={30}
                value={leadCruxIrcra}
                onChange={(e) => setLeadCruxIrcra(Number(e.target.value))}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs font-mono-telemetry"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${formId}-clips`} className="text-xs font-medium">
                Quickdraw Clips
              </label>
              <input
                id={`${formId}-clips`}
                type="number"
                min={4}
                max={20}
                value={clipCount}
                onChange={(e) => setClipCount(Number(e.target.value))}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs font-mono-telemetry"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${formId}-secClip`} className="text-xs font-medium">
                Sec / Clip
              </label>
              <input
                id={`${formId}-secClip`}
                type="number"
                step="0.5"
                min={1.5}
                max={8}
                value={secPerClip}
                onChange={(e) => setSecPerClip(Number(e.target.value))}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs font-mono-telemetry"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${formId}-rests`} className="text-xs font-medium">
                Rests ({restCount} × {secPerRest}s)
              </label>
              <div className="flex gap-1.5">
                <input
                  id={`${formId}-rests`}
                  type="number"
                  min={0}
                  max={8}
                  value={restCount}
                  onChange={(e) => setRestCount(Number(e.target.value))}
                  aria-label="Number of rests"
                  className="w-1/2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2 py-1.5 text-xs font-mono-telemetry"
                />
                <input
                  type="number"
                  min={5}
                  max={45}
                  value={secPerRest}
                  onChange={(e) => setSecPerRest(Number(e.target.value))}
                  aria-label="Seconds per rest"
                  className="w-1/2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-2 py-1.5 text-xs font-mono-telemetry"
                />
              </div>
            </div>
          </div>

          {/* Stacked 360s Time Budget Bar */}
          <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">
                Total Used: <span className="font-mono-telemetry">{totalUsedSec.toFixed(1)}s</span> /
                360s
              </span>
              <span
                className={`rounded px-2 py-0.5 font-mono-telemetry text-[11px] font-bold uppercase ${
                  leadBudget.pacingStatus === 'optimal'
                    ? 'bg-[var(--accent-optimal-soft)] text-[var(--accent-optimal)]'
                    : leadBudget.pacingStatus === 'tight'
                    ? 'bg-[var(--accent-warning-soft)] text-[var(--accent-warning)]'
                    : 'bg-[var(--accent-risk-soft)] text-[var(--accent-risk)]'
                }`}
              >
                {leadBudget.pacingStatus.replace('_', ' ')} (
                {remainingMarginSec >= 0 ? `+${remainingMarginSec}s` : `${remainingMarginSec}s`})
              </span>
            </div>

            <div className="flex h-4 w-full overflow-hidden rounded-full bg-[var(--bg-surface-muted)]">
              <div
                style={{ width: `${Math.min(100, (leadBudget.climbingMoveTimeSec / 360) * 100)}%` }}
                className="bg-[var(--accent-lead)]"
                title={`Climbing: ${leadBudget.climbingMoveTimeSec}s`}
              />
              <div
                style={{ width: `${Math.min(100, (leadBudget.clipTimeSec / 360) * 100)}%` }}
                className="bg-[var(--accent-boulder)]"
                title={`Clipping: ${leadBudget.clipTimeSec}s`}
              />
              <div
                style={{ width: `${Math.min(100, (leadBudget.restTimeSec / 360) * 100)}%` }}
                className="bg-[var(--accent-optimal)]"
                title={`Resting: ${leadBudget.restTimeSec}s`}
              />
            </div>

            <div className="flex flex-wrap justify-between gap-2 text-[11px] font-mono-telemetry text-[var(--text-secondary)]">
              <span>Moves: {leadBudget.climbingMoveTimeSec}s</span>
              <span>Clips: {leadBudget.clipTimeSec}s</span>
              <span>Rests: {leadBudget.restTimeSec}s</span>
            </div>
          </div>

          {activeDiscipline === 'lead' && leadInsights.length > 0 && (
            <div className="space-y-1.5">
              {leadInsights.map((insight, i) => (
                <div
                  key={i}
                  className="flex items-start gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-xs text-[var(--text-secondary)]"
                >
                  <TrendingUp
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-lead)]"
                    aria-hidden="true"
                  />
                  <span>{insight}</span>
                </div>
              ))}
            </div>
          )}
        </section>
        )}
      </div>

      {/* Optional Secondary Round Toggle for Single-Discipline Athletes */}
      {activeDiscipline !== 'combined' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-4 py-3 text-xs">
          <span className="text-[var(--text-secondary)]">
            {activeDiscipline === 'boulder'
              ? 'Lead 6-Min Pacing Budgeter is hidden because your active plan is Boulder Only.'
              : 'IFSC Boulder Round Simulator is hidden because your active plan is Lead Only.'}
          </span>
          <button
            type="button"
            onClick={() => setShowOptionalSecondary((prev) => !prev)}
            className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
          >
            {showOptionalSecondary
              ? activeDiscipline === 'boulder'
                ? 'Hide Optional Lead Simulator'
                : 'Hide Optional Boulder Simulator'
              : activeDiscipline === 'boulder'
                ? 'Show Optional Lead Simulator'
                : 'Show Optional Boulder Simulator'}
          </button>
        </div>
      )}

      {/* 3. Competition-Day Warm-Up & Peaking Checklist */}
      <section className="telemetry-card p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-semibold">
              Competition-Day Warm-Up &amp; Peaking Checklist
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Evidence-based {disciplineLabel.toLowerCase()} pre-round protocol for {divisionLabel}{' '}
              ({completedChecklistCount}/{checklistItems.length} completed).
            </p>
          </div>
          <span className="rounded-md border border-[var(--accent-optimal-border)] bg-[var(--accent-optimal-soft)] px-2.5 py-1 text-xs font-mono-telemetry text-[var(--accent-optimal)]">
            {Math.round((completedChecklistCount / checklistItems.length) * 100)}% Ready
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {checklistItems.map((item) => {
            const done = Boolean(checkedIds[item.id]);
            return (
              <div
                key={item.id}
                className={`flex items-start gap-3 rounded-xl border p-3.5 transition ${
                  done
                    ? 'border-[var(--accent-optimal-border)] bg-[var(--accent-optimal-soft)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleChecklist(item.id)}
                  aria-pressed={done}
                  aria-label={`Toggle ${item.ariaLabel}`}
                  className="mt-0.5 shrink-0 text-[var(--accent-optimal)]"
                >
                  {done ? (
                    <CheckSquare className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    <Square className="h-5 w-5 text-[var(--text-muted)]" aria-hidden="true" />
                  )}
                </button>
                <div className="flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      {item.phase}
                    </span>
                    {item.studyId && <CitationBadge studyId={item.studyId} compact />}
                  </div>
                  <div className="mt-0.5 text-sm font-semibold text-[var(--text-primary)]">
                    {item.label}
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{item.detail}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
