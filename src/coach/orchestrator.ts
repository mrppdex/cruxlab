import { computeEwmaAcwrSeries } from '../engine/loadModel';
import { generateTrainingPlan } from '../engine/planner';
import {
  applySafetyGuardrailsToSession,
  assessYouthAndFemaleSafety,
  checkFingerRecoveryWindow,
} from '../engine/safetyGuardrails';
import { applyCrossAppToSafety, resolveCrossLabOptions, summarizeCrossAppForCruxlab } from '../lib/crossAppCoach';
import type {
  AthleteProfile,
  BenchmarkTest,
  CoachMemoryItem,
  CrossAppContextSummary,
  CrossAppLoadEvent,
  CrossLabSettings,
  DailyReadiness,
  Discipline,
  GradeScale,
  OrchestratedMeta,
  PlannedSession,
  SessionLog,
  SafetyAssessment,
  SztabPriorityTier,
  TrainingGoal,
  TrainingPlan,
} from '../types/climbing';
import { runCoachTurn } from './harness';
import { executeCoachTool } from './tools';
import type {
  CoachGoalPatch,
  CoachRuntimeContext,
  CoachSettings,
  CoachToolTraceItem,
  CoachTurnResult,
} from './types';

export interface CruxlabSlotAssignment {
  date: string; // YYYY-MM-DD
  slot?: string;
  trackId?: string;
  durationMin?: number;
  maxDurationMin?: number;
  priorityTier?: SztabPriorityTier;
  focus?: string;
  rationale?: string;
  suppressHighFinger?: boolean;
}

export interface SztabCruxlabDirective {
  directiveId?: string;
  weekStartDate?: string;
  priorityTier?: SztabPriorityTier;
  excludedSports?: string[];
  availableDays?: number[];
  maxSessionsPerWeek?: number;
  maxHoursPerWeek?: number;
  targetDiscipline?: Discipline;
  rationale?: string;
  prompt?: string;
  coachApiKey?: string;
  coachSettings?: Partial<CoachSettings> | null;
  fetchImpl?: typeof fetch;
  slotAssignments?: CruxlabSlotAssignment[];
}

export interface CruxlabOrchestratorState {
  athlete: AthleteProfile;
  benchmarks?: BenchmarkTest[];
  sessionLogs?: SessionLog[];
  readinessLogs?: DailyReadiness[];
  activeGoal?: TrainingGoal;
  activePlan?: TrainingPlan | null;
  gradeScale?: GradeScale;
  crossLabSettings?: CrossLabSettings;
  coachMemories?: CoachMemoryItem[];
}

export interface SztabPeerSessionHint {
  date: string;
  sport: 'biegatak' | 'fieldwork';
  modality?: string;
  durationMin?: number;
  rpe?: number;
  fingerLoad?: number;
  lowerBodyLoad?: number;
  upperBodyLoad?: number;
  cardioLoad?: number;
  summary?: string;
}

export interface SztabPeerContext {
  crossAppContext?: CrossAppContextSummary | null;
  peerSessions?: SztabPeerSessionHint[];
  peerFingerDates?: string[];
  busyDates?: string[];
}

export interface CruxlabMicrocycleProposal {
  app: 'cruxlab';
  priorityTier: SztabPriorityTier;
  weekStartDate: string;
  plan: TrainingPlan;
  sessions: PlannedSession[];
  safetySummary: SafetyAssessment;
  coachTurn: CoachTurnResult;
  toolTrace: CoachToolTraceItem[];
  guardrailAdjustments: string[];
  totalDurationMin: number;
  totalSrpe: number;
  totalFingerLoad: number;
  orchestratedMeta: OrchestratedMeta;
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  const base = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) {
    const fallback = new Date();
    fallback.setUTCDate(fallback.getUTCDate() + deltaDays);
    return fallback.toISOString().slice(0, 10);
  }
  base.setUTCDate(base.getUTCDate() + deltaDays);
  return base.toISOString().slice(0, 10);
}

function getMondayIso(referenceIso?: string): string {
  const date = referenceIso ? new Date(`${referenceIso.slice(0, 10)}T00:00:00Z`) : new Date();
  const valid = Number.isNaN(date.getTime()) ? new Date() : date;
  const day = valid.getUTCDay(); // 0=Sun..6=Sat
  const diffToMon = day === 0 ? -6 : 1 - day;
  valid.setUTCDate(valid.getUTCDate() + diffToMon);
  return valid.toISOString().slice(0, 10);
}

function dayOfWeekFromDate(isoDate: string, weekStartDate: string): number {
  const startMs = new Date(`${weekStartDate.slice(0, 10)}T00:00:00Z`).getTime();
  const dateMs = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`).getTime();
  if (!Number.isNaN(startMs) && !Number.isNaN(dateMs)) {
    const diff = Math.round((dateMs - startMs) / (24 * 3600 * 1000));
    if (diff >= 0 && diff <= 6) return diff;
  }
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return 0;
  const utcDay = d.getUTCDay();
  return utcDay === 0 ? 6 : utcDay - 1;
}

const DAY_LABELS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function mergePeerContext(peerContext?: SztabPeerContext): CrossAppContextSummary | null {
  const base = peerContext?.crossAppContext ?? null;
  const hints = peerContext?.peerSessions ?? [];
  const fingerDates = peerContext?.peerFingerDates ?? [];
  if (!base && hints.length === 0 && fingerDates.length === 0) return null;

  const syntheticEvents: CrossAppLoadEvent[] = [
    ...hints.map((h, idx) => ({
      id: `sztab-peer-${h.sport}-${h.date}-${idx}`,
      sourceApp: h.sport,
      localDate: h.date.slice(0, 10),
      occurredAt: `${h.date.slice(0, 10)}T12:00:00Z`,
      durationMin: h.durationMin ?? 45,
      modality: h.modality ?? (h.sport === 'fieldwork' ? 'strength' : 'running'),
      rpe: h.rpe ?? 6,
      fingerLoad: h.fingerLoad ?? 0,
      lowerBodyLoad: h.lowerBodyLoad ?? 0,
      upperBodyLoad: h.upperBodyLoad ?? 0,
      cardioLoad: h.cardioLoad ?? 0,
      summary: h.summary,
    })),
    ...fingerDates.map((d, idx) => ({
      id: `sztab-peer-finger-${d}-${idx}`,
      sourceApp: 'fieldwork' as const,
      localDate: d.slice(0, 10),
      occurredAt: `${d.slice(0, 10)}T12:00:00Z`,
      durationMin: 45,
      modality: 'fingerboard',
      rpe: 7.5,
      fingerLoad: 80,
      lowerBodyLoad: 0,
      upperBodyLoad: 45,
      cardioLoad: 15,
      summary: 'Fieldwork Fingerboard Session',
    })),
  ];

  return {
    app: 'cruxlab',
    peerApps: ['fieldwork', 'biegatak'],
    generatedAt: new Date().toISOString(),
    recentLoad: base?.recentLoad ?? [],
    peerLoad: [...(base?.peerLoad ?? []), ...syntheticEvents],
    peerLoadByApp: base?.peerLoadByApp,
    activePeerNotes: base?.activePeerNotes ?? [],
    recentSentNotes: base?.recentSentNotes,
  };
}

function resolveDefaultGoal(athlete: AthleteProfile, activeGoal?: TrainingGoal): TrainingGoal {
  if (activeGoal) return activeGoal;
  return {
    id: `goal-sztab-${athlete.id}`,
    type: 'difficulty_grade',
    discipline: athlete.primaryDiscipline ?? 'combined',
    targetBoulderIrcra: athlete.currentBoulderIrcra + 1,
    targetLeadIrcra: athlete.currentLeadIrcra + 1,
    targetDate: addDaysIso(getMondayIso(), 55),
    weeksAvailable: 8,
    sessionsPerWeek: Math.max(2, Math.min(5, athlete.preferredTrainingDays?.length || 3)),
    preferredTrainingDays: athlete.preferredTrainingDays?.length ? athlete.preferredTrainingDays : [0, 2, 4],
    preferredModel: 'auto',
  };
}

function resolvePriorityTier(directive: SztabCruxlabDirective): SztabPriorityTier {
  if (directive.excludedSports?.includes('cruxlab')) return 'excluded';
  return directive.priorityTier ?? 'secondary_build';
}

function resolveSessionCap(tier: SztabPriorityTier, goalSessions: number, maxSessions?: number): number {
  if (tier === 'excluded') return 0;
  const tierCap =
    tier === 'primary_peak' ? Math.max(3, goalSessions) : tier === 'secondary_build' ? 3 : 2;
  const bounded = maxSessions !== undefined ? Math.min(tierCap, Math.max(0, maxSessions)) : tierCap;
  return Math.max(0, Math.min(6, bounded));
}

function hasHighFingerStress(session: PlannedSession): boolean {
  if (session.estimatedFingerLoad >= 60) return true;
  return session.blocks.some(
    (b) =>
      b.category === 'finger_strength' ||
      (b.intensityPctMvc !== undefined && b.intensityPctMvc >= 85) ||
      b.name.toLowerCase().includes('max hang'),
  );
}

function downgradeFingerStressForSpacing(session: PlannedSession, reason: string): PlannedSession {
  const updatedBlocks = session.blocks.map((block) => {
    if (
      block.category !== 'finger_strength' &&
      block.category !== 'bouldering' &&
      block.category !== 'power_rfd' &&
      !block.name.toLowerCase().includes('max hang') &&
      !block.name.toLowerCase().includes('limit')
    ) {
      return block;
    }
    return {
      ...block,
      name: 'Technical & Open-Hand ARC Flow (48h Pulley Spacing)',
      category: 'technical' as const,
      intensityPctMvc: undefined,
      gripType: 'open_hand' as const,
      targetRpe: Math.min(block.targetRpe, 6),
      instructions:
        'Submaximal open-hand ARC traversing, silent-feet drills, and hip-rotation technique to respect 48h Fieldwork fingerboard pulley spacing.',
    };
  });

  const targetRpe = Math.min(session.targetRpe, 6);
  const estimatedSrpe = Math.round(session.targetDurationMin * targetRpe);
  const estimatedFingerLoad = Math.min(40, Math.round(estimatedSrpe * 0.35));

  return {
    ...session,
    title: session.title.includes('ARC') || session.title.includes('Technical')
      ? session.title
      : `Technical Open-Hand ARC (${session.title})`,
    focus: 'Open-hand movement efficiency & aerobic capillarity (48h pulley protection)',
    targetRpe,
    estimatedSrpe,
    estimatedFingerLoad,
    blocks: updatedBlocks,
    safetyNotes: session.safetyNotes.includes(reason)
      ? session.safetyNotes
      : [...session.safetyNotes, reason],
  };
}

/**
 * Wraps CruxLab's real AI coach harness (`runCoachTurn`), coach tools (`executeCoachTool`),
 * safety guardrails (`safetyGuardrails.ts`), and periodization planner (`planner.ts`)
 * to propose a SZTAB-orchestrated climbing microcycle.
 */
export async function proposeCruxlabMicrocycle(
  directive: SztabCruxlabDirective,
  cruxlabState: CruxlabOrchestratorState,
  peerContext?: SztabPeerContext,
): Promise<CruxlabMicrocycleProposal> {
  const syncedAt = new Date().toISOString();
  const weekStartDate = getMondayIso(directive.weekStartDate);
  const priorityTier = resolvePriorityTier(directive);
  const athlete = cruxlabState.athlete;
  const benchmarks = cruxlabState.benchmarks ?? [];
  const sessionLogs = cruxlabState.sessionLogs ?? [];
  const readinessLogs = cruxlabState.readinessLogs ?? [];
  const gradeScale = cruxlabState.gradeScale ?? 'font';
  const baseGoal = resolveDefaultGoal(athlete, cruxlabState.activeGoal);
  const mergedCrossApp = mergePeerContext(peerContext);

  const loadSeries = computeEwmaAcwrSeries(sessionLogs);
  const latestReadiness = readinessLogs.length > 0 ? readinessLogs[readinessLogs.length - 1] : undefined;
  const baseSafety = assessYouthAndFemaleSafety(athlete, loadSeries, latestReadiness);
  const crossSummary = summarizeCrossAppForCruxlab(
    mergedCrossApp,
    Date.now(),
    resolveCrossLabOptions(cruxlabState.crossLabSettings),
  );
  const safetySummary = applyCrossAppToSafety(baseSafety, crossSummary);

  const slotAssignments = Array.isArray(directive.slotAssignments)
    ? directive.slotAssignments.filter((s) => typeof s?.date === 'string' && s.date.trim().length >= 10)
    : [];
  const slotDays = slotAssignments.map((s) => dayOfWeekFromDate(s.date, weekStartDate));

  let workingGoal: TrainingGoal = {
    ...baseGoal,
    discipline: directive.targetDiscipline ?? baseGoal.discipline,
    preferredTrainingDays:
      slotDays.length >= 2
        ? [...new Set(slotDays)].sort((a, b) => a - b)
        : directive.availableDays && directive.availableDays.length >= 2
          ? [...new Set(directive.availableDays)].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b)
          : baseGoal.preferredTrainingDays ?? athlete.preferredTrainingDays,
  };
  let workingPlan: TrainingPlan | null = cruxlabState.activePlan ?? null;

  const runtimeContext: CoachRuntimeContext = {
    get athlete() {
      return athlete;
    },
    get benchmarks() {
      return benchmarks;
    },
    get sessionLogs() {
      return sessionLogs;
    },
    get readinessLogs() {
      return readinessLogs;
    },
    get activeGoal() {
      return workingGoal;
    },
    get activePlan() {
      return workingPlan;
    },
    get gradeScale() {
      return gradeScale;
    },
    get crossAppContext() {
      return mergedCrossApp;
    },
    get crossLabSettings() {
      return cruxlabState.crossLabSettings;
    },
    get coachMemories() {
      return cruxlabState.coachMemories ?? [];
    },
    logReadiness(entry) {
      return {
        ...entry,
        score: latestReadiness?.score ?? 80,
        readinessZone: latestReadiness?.readinessZone ?? 'green',
      };
    },
    addSessionLog() {
      // Orchestrator proposes plans without mutating historical logs
    },
    updateGoalAndPlan(patch: CoachGoalPatch) {
      workingGoal = {
        ...workingGoal,
        ...(patch.discipline ? { discipline: patch.discipline } : {}),
        ...(patch.targetBoulderIrcra !== undefined
          ? { targetBoulderIrcra: patch.targetBoulderIrcra }
          : {}),
        ...(patch.targetLeadIrcra !== undefined ? { targetLeadIrcra: patch.targetLeadIrcra } : {}),
        ...(patch.preferredTrainingDays ? { preferredTrainingDays: patch.preferredTrainingDays } : {}),
        ...(patch.periodizationModel ? { preferredModel: patch.periodizationModel } : {}),
        ...(patch.totalWeeks ? { weeksAvailable: patch.totalWeeks } : {}),
      };
    },
    async ackPeerNote() {},
    async createPeerNote() {},
    async refreshCrossAppContext() {
      return mergedCrossApp;
    },
  };

  // Run real coach telemetry & plan summary tool checks
  const telemetryTool = await executeCoachTool('get_athlete_telemetry', { includePillarDetails: true }, runtimeContext);
  const planSummaryTool = await executeCoachTool('get_active_plan_summary', {}, runtimeContext);
  const preToolTrace: CoachToolTraceItem[] = [
    {
      name: 'get_athlete_telemetry',
      args: { includePillarDetails: true },
      summary: telemetryTool.summary,
      ok: telemetryTool.ok,
    },
    {
      name: 'get_active_plan_summary',
      args: {},
      summary: planSummaryTool.summary,
      ok: planSummaryTool.ok,
    },
  ];

  const promptText =
    directive.prompt ||
    `SZTAB multi-sport directive: priorityTier=${priorityTier}, weekStart=${weekStartDate}, maxSessions=${directive.maxSessionsPerWeek ?? workingGoal.sessionsPerWeek}, maxHours=${directive.maxHoursPerWeek ?? athlete.trainingHoursPerWeek}. Summarize climbing readiness, tendon/pulley spacing, and focus.`;

  const coachTurn = await runCoachTurn({
    userMessage: promptText,
    settings: directive.coachSettings,
    apiKey: directive.coachApiKey,
    context: runtimeContext,
    fetchImpl: directive.fetchImpl,
    maxRounds: 3,
  });

  const toolTrace = [...preToolTrace, ...coachTurn.toolTrace];
  const rationale =
    directive.rationale ||
    `SZTAB ${priorityTier.replace(/_/g, ' ')} microcycle for ${athlete.name} (${safetySummary.ageGroup}, ${workingGoal.discipline}).`;

  const orchestratedMeta: OrchestratedMeta = {
    orchestratedBy: 'sztab',
    priorityTier,
    rationale,
    syncedAt,
    directiveId: directive.directiveId,
  };

  const guardrailAdjustments: string[] = [];
  if (safetySummary.redsGuardrailActive) {
    guardrailAdjustments.push('RED-S guardrail active: capped high-intensity volume and preserved recovery.');
  }
  if (safetySummary.isYouth) {
    guardrailAdjustments.push(`Youth safety (${safetySummary.phvStatus}): blocked full-crimp max hangs & weighted campus drills.`);
  }
  if (safetySummary.isMasters) {
    guardrailAdjustments.push('Masters tendon longevity: biased submaximal half-crimp/open-hand grips.');
  }

  const sessionCap =
    slotAssignments.length > 0
      ? priorityTier === 'excluded'
        ? 0
        : slotAssignments.length
      : resolveSessionCap(priorityTier, workingGoal.sessionsPerWeek, directive.maxSessionsPerWeek);

  if (priorityTier === 'excluded' || sessionCap === 0) {
    const emptyPlan: TrainingPlan = {
      id: `plan-sztab-${athlete.id}-${Date.now()}`,
      athleteId: athlete.id,
      createdAt: syncedAt,
      goal: { ...workingGoal, sessionsPerWeek: 0 },
      selectedModel: 'block',
      modelRationale: rationale,
      phases: [],
      weeks: [
        {
          weekNumber: 1,
          startDate: weekStartDate,
          phaseName: 'Excluded by SZTAB Directive',
          phaseType: 'peaking_taper',
          isDeload: true,
          isTaper: false,
          targetTotalLoad: 0,
          targetFingerLoad: 0,
          sessions: [],
        },
      ],
      banisterForecast: [],
      safetySummary,
      orchestratedMeta,
    };

    return {
      app: 'cruxlab',
      priorityTier,
      weekStartDate,
      plan: emptyPlan,
      sessions: [],
      safetySummary,
      coachTurn,
      toolTrace,
      guardrailAdjustments: [...guardrailAdjustments, 'CruxLab excluded by SZTAB directive (0 sessions scheduled).'],
      totalDurationMin: 0,
      totalSrpe: 0,
      totalFingerLoad: 0,
      orchestratedMeta,
    };
  }

  const effectiveGoal: TrainingGoal = {
    ...workingGoal,
    sessionsPerWeek: Math.max(2, sessionCap),
  };

  const latestBenchmark = benchmarks.length > 0 ? benchmarks[benchmarks.length - 1] : undefined;
  const generatedPlan = generateTrainingPlan({
    athlete,
    goal: effectiveGoal,
    safety: safetySummary,
    latestBenchmark,
    startDate: weekStartDate,
  });

  const baseWeek = generatedPlan.weeks[0];
  let candidateSessions = (baseWeek?.sessions ?? []).slice(0, sessionCap);

  // When SZTAB provides explicit slotAssignments, map each generated session onto the exact assigned date/day/duration
  const slotBySessionIndex = new Map<number, CruxlabSlotAssignment>();
  if (slotAssignments.length > 0) {
    const pool = baseWeek?.sessions ?? [];
    candidateSessions = slotAssignments.map((slot, idx) => {
      const template = pool[idx % Math.max(1, pool.length)] ?? pool[0];
      const dayOfWeek = dayOfWeekFromDate(slot.date, weekStartDate);
      const maxDur = slot.maxDurationMin ?? slot.durationMin;
      const nextDuration =
        maxDur !== undefined && maxDur > 0
          ? Math.min(template.targetDurationMin, maxDur)
          : template.targetDurationMin;
      const ratio = nextDuration / Math.max(1, template.targetDurationMin);
      slotBySessionIndex.set(idx, slot);
      return {
        ...template,
        id: `${template.id}-sztab-${slot.date.slice(0, 10)}-${idx}`,
        dayOfWeek,
        dayLabel: DAY_LABELS_SHORT[dayOfWeek] ?? template.dayLabel,
        targetDurationMin: nextDuration,
        estimatedSrpe: Math.round(nextDuration * template.targetRpe),
        estimatedFingerLoad: Math.round(template.estimatedFingerLoad * ratio),
        ...(slot.focus ? { focus: slot.focus } : {}),
      };
    });
  } else if (directive.availableDays && directive.availableDays.length > 0 && directive.availableDays.length < 2) {
    const allowedDay = directive.availableDays[0];
    candidateSessions = candidateSessions.slice(0, 1).map((s) => ({
      ...s,
      dayOfWeek: allowedDay,
    }));
  }

  // Collect all peer fingerboard dates (explicit peerFingerDates + high-finger peerLoad events)
  const peerFingerDateMs: Array<{ date: string; ms: number }> = [];
  for (const d of peerContext?.peerFingerDates ?? []) {
    const iso = String(d).slice(0, 10);
    const ms = new Date(`${iso}T00:00:00Z`).getTime();
    if (!Number.isNaN(ms)) peerFingerDateMs.push({ date: iso, ms });
  }
  for (const ev of mergedCrossApp?.peerLoad ?? []) {
    if ((ev.fingerLoad ?? 0) >= 60 || String(ev.modality || '').includes('fingerboard')) {
      const iso = String(ev.localDate ?? ev.occurredAt ?? '').slice(0, 10);
      const ms = new Date(`${iso}T00:00:00Z`).getTime();
      if (iso && !Number.isNaN(ms)) peerFingerDateMs.push({ date: iso, ms });
    }
  }

  // Enforce 48h max-hang / pulley recovery spacing against recent logs + peer finger load + intra-week sessions
  const syntheticRecentFingerLogs: SessionLog[] = [
    ...sessionLogs,
    ...(mergedCrossApp?.peerLoad ?? [])
      .filter((e) => (e.fingerLoad ?? 0) >= 60)
      .map((e, i) => ({
        id: e.id ?? `peer-finger-${i}`,
        date: (e.localDate ?? e.occurredAt ?? weekStartDate).slice(0, 10),
        discipline: 'strength' as const,
        title: e.summary ?? 'Peer finger load',
        durationMin: e.durationMin ?? 45,
        rpe: e.rpe ?? 7,
        srpe: (e.durationMin ?? 45) * (e.rpe ?? 7),
        fingerLoadIndex: e.fingerLoad ?? 65,
        avgEdgeMm: 20,
        gripType: 'half_crimp' as const,
        completed: true,
      })),
  ];

  const spacedSessions: PlannedSession[] = [];
  const accumulatedFingerLogs: SessionLog[] = [...syntheticRecentFingerLogs];

  for (let idx = 0; idx < candidateSessions.length; idx++) {
    const rawSession = candidateSessions[idx];
    const slot = slotBySessionIndex.get(idx);
    const sessionDate = slot?.date ? slot.date.slice(0, 10) : addDaysIso(weekStartDate, rawSession.dayOfWeek);
    let regulated = applySafetyGuardrailsToSession(rawSession, safetySummary, latestReadiness);

    if (safetySummary.redsGuardrailActive && regulated.targetRpe > 6.5) {
      regulated = downgradeFingerStressForSpacing(
        regulated,
        'RED-S guardrail: capped intensity <=6.5 RPE and avoided maximal finger stress.',
      );
    }

    if (slot?.suppressHighFinger && hasHighFingerStress(regulated)) {
      const msg = 'SZTAB 48h pulley directive: shifted to technical/open-hand ARC.';
      regulated = downgradeFingerStressForSpacing(regulated, msg);
      guardrailAdjustments.push(`${sessionDate}: ${msg}`);
    }

    if (hasHighFingerStress(regulated)) {
      const sessionMs = new Date(`${sessionDate}T00:00:00Z`).getTime();
      const nearbyPeerFinger = !Number.isNaN(sessionMs)
        ? peerFingerDateMs.find((p) => Math.abs(sessionMs - p.ms) < 48 * 3600 * 1000)
        : undefined;

      if (nearbyPeerFinger) {
        const hoursApart = Math.round(Math.abs(sessionMs - nearbyPeerFinger.ms) / 3600000);
        const msg = `48h pulley spacing guardrail: within ${hoursApart}h of Fieldwork fingerboard (${nearbyPeerFinger.date}); shifted to technical/open-hand ARC.`;
        regulated = downgradeFingerStressForSpacing(regulated, msg);
        guardrailAdjustments.push(`${sessionDate}: ${msg}`);
      } else {
        const recoveryCheck = checkFingerRecoveryWindow(accumulatedFingerLogs, sessionDate, 48);
        if (!recoveryCheck.ok) {
          const msg = `48h pulley spacing guardrail: ${recoveryCheck.message ?? 'insufficient recovery since previous high-finger session.'}`;
          regulated = downgradeFingerStressForSpacing(regulated, msg);
          guardrailAdjustments.push(`${sessionDate}: ${msg}`);
        }
      }
    }

    if (hasHighFingerStress(regulated)) {
      accumulatedFingerLogs.push({
        id: `planned-finger-${regulated.id}`,
        date: sessionDate,
        discipline: regulated.discipline === 'recovery' ? 'mobility' : regulated.discipline,
        title: regulated.title,
        durationMin: regulated.targetDurationMin,
        rpe: regulated.targetRpe,
        srpe: regulated.estimatedSrpe,
        fingerLoadIndex: regulated.estimatedFingerLoad,
        avgEdgeMm: 20,
        gripType: 'half_crimp',
        completed: true,
      });
    }

    spacedSessions.push({
      ...regulated,
      orchestratedMeta: {
        ...orchestratedMeta,
        ...(slot?.priorityTier ? { priorityTier: slot.priorityTier } : {}),
        ...(slot?.rationale ? { rationale: slot.rationale } : {}),
        sessionDate,
      },
    });
  }

  // Enforce maxHoursPerWeek cap if provided
  let finalSessions = spacedSessions;
  if (directive.maxHoursPerWeek !== undefined && directive.maxHoursPerWeek > 0) {
    const maxMinutes = Math.round(directive.maxHoursPerWeek * 60);
    const totalMinutes = finalSessions.reduce((sum, s) => sum + s.targetDurationMin, 0);
    if (totalMinutes > maxMinutes && totalMinutes > 0) {
      const scale = maxMinutes / totalMinutes;
      finalSessions = finalSessions.map((s) => {
        const nextDur = Math.max(20, Math.round(s.targetDurationMin * scale));
        const nextSrpe = Math.round(nextDur * s.targetRpe);
        const ratio = nextDur / Math.max(1, s.targetDurationMin);
        return {
          ...s,
          targetDurationMin: nextDur,
          estimatedSrpe: nextSrpe,
          estimatedFingerLoad: Math.round(s.estimatedFingerLoad * ratio),
          safetyNotes: [
            ...s.safetyNotes,
            `SZTAB weekly cap: scaled duration to fit ${directive.maxHoursPerWeek}h/wk budget.`,
          ],
        };
      });
      guardrailAdjustments.push(`Scaled session durations to fit ${directive.maxHoursPerWeek}h/week SZTAB cap.`);
    }
  }

  const totalDurationMin = finalSessions.reduce((sum, s) => sum + s.targetDurationMin, 0);
  const totalSrpe = finalSessions.reduce((sum, s) => sum + s.estimatedSrpe, 0);
  const totalFingerLoad = finalSessions.reduce((sum, s) => sum + s.estimatedFingerLoad, 0);

  const orchestratedPlan: TrainingPlan = {
    ...generatedPlan,
    goal: effectiveGoal,
    weeks: generatedPlan.weeks.map((w, idx) =>
      idx === 0
        ? {
            ...w,
            targetTotalLoad: totalSrpe,
            targetFingerLoad: totalFingerLoad,
            sessions: finalSessions,
          }
        : {
            ...w,
            sessions: w.sessions.map((s) => ({
              ...s,
              orchestratedMeta: {
                ...orchestratedMeta,
                sessionDate: addDaysIso(w.startDate, s.dayOfWeek),
              },
            })),
          },
    ),
    orchestratedMeta,
  };

  workingPlan = orchestratedPlan;

  return {
    app: 'cruxlab',
    priorityTier,
    weekStartDate,
    plan: orchestratedPlan,
    sessions: finalSessions,
    safetySummary,
    coachTurn,
    toolTrace,
    guardrailAdjustments,
    totalDurationMin,
    totalSrpe,
    totalFingerLoad,
    orchestratedMeta,
  };
}
