/**
 * CruxLab AI Coach Tool Definitions (OpenAI Function Calling JSON Schema)
 * and 9 Deterministic Tool Executors.
 *
 * Every tool validates & normalizes inputs, reuses CruxLab's sports-science engine
 * (`loadModel`, `profiler`, `safetyGuardrails`, `grades`, `crossAppCoach`), and
 * returns a structured `CoachToolExecutionResult`.
 */

import { formatBoulderAndLead, gradeLabelToIrcra } from '../engine/grades';
import {
  computeBanisterForecast,
  computeEwmaAcwrSeries,
  computeFingerLoadIndex,
  computeSessionSrpe,
} from '../engine/loadModel';
import { computeGapAnalysis, computePillarScores } from '../engine/profiler';
import {
  applySafetyGuardrailsToSession,
  assessYouthAndFemaleSafety,
  computeReadinessScore,
} from '../engine/safetyGuardrails';
import {
  applyCrossAppToSafety,
  formatLocalIsoDate,
  resolveCrossLabOptions,
  summarizeCrossAppForCruxlab,
} from '../lib/crossAppCoach';
import type {
  CoachingAppId,
  CrossAppPeerNote,
  DailyReadiness,
  Discipline,
  GripType,
  PeriodizationModel,
  PlannedSession,
  SessionLog,
} from '../types/climbing';
import { resolveAthleteAgeGroup, resolveAthleteDiscipline } from './skills';
import type {
  CoachGoalPatch,
  CoachRuntimeContext,
  CoachToolDefinition,
  CoachToolExecutionResult,
} from './types';

const VALID_DISCIPLINES = new Set<Discipline>(['boulder', 'lead', 'combined']);
const VALID_SESSION_DISCIPLINES = new Set<SessionLog['discipline']>([
  'boulder',
  'lead',
  'strength',
  'conditioning',
  'mobility',
  'competition',
]);
const VALID_GRIPS = new Set<GripType>([
  'half_crimp',
  'open_hand',
  'full_crimp',
  'pinch',
  'sloper',
]);
const VALID_MODELS = new Set<'auto' | PeriodizationModel>(['auto', 'block', 'conjugate', 'linear']);
const VALID_PEER_APPS = new Set<Exclude<CoachingAppId, 'cruxlab'>>(['fieldwork', 'biegatak']);
const VALID_PRIORITIES = new Set<CrossAppPeerNote['priority']>(['low', 'medium', 'high']);

export const COACH_TOOL_DEFINITIONS: CoachToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'get_athlete_telemetry',
      description:
        'Returns athlete profile, ageGroup (youth/adult/masters), primaryDiscipline, latest benchmark, 6-pillar scores & top limiters, EWMA ACWR (total & finger), Banister readiness, and active safety rules.',
      parameters: {
        type: 'object',
        properties: {
          includePillarDetails: {
            type: 'boolean',
            description: 'Include full 6-pillar z-scores and percentiles (default true).',
          },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_active_plan_summary',
      description:
        'Returns the active training goal, periodization model, current week, completion progress, and next uncompleted planned session.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'log_daily_readiness',
      description:
        'Records today\'s 1-5 readiness metrics (5 = optimal/fresh, 1 = poor/very stiff) and returns the computed score (0-100) and green/amber/red readiness zone.',
      parameters: {
        type: 'object',
        properties: {
          date: {
            type: 'string',
            description: 'ISO date YYYY-MM-DD (defaults to today).',
          },
          sleepQuality: { type: 'integer', minimum: 1, maximum: 5 },
          fingerStiffness: {
            type: 'integer',
            minimum: 1,
            maximum: 5,
            description: '5 = completely fresh/no stiffness, 1 = severe stiffness or pulley pain.',
          },
          skinCondition: { type: 'integer', minimum: 1, maximum: 5 },
          motivation: { type: 'integer', minimum: 1, maximum: 5 },
          soreness: {
            type: 'integer',
            minimum: 1,
            maximum: 5,
            description: '5 = no soreness/fresh, 1 = very sore.',
          },
        },
        required: ['fingerStiffness'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'log_climbing_session',
      description:
        'Logs a completed climbing, strength, conditioning, mobility, or competition session (auto-computes sRPE & finger load and triggers cross-lab sync).',
      parameters: {
        type: 'object',
        properties: {
          date: { type: 'string', description: 'ISO date YYYY-MM-DD (defaults to today).' },
          discipline: {
            type: 'string',
            enum: ['boulder', 'lead', 'strength', 'conditioning', 'mobility', 'competition'],
          },
          title: { type: 'string', description: 'Short descriptive session title.' },
          durationMin: { type: 'number', minimum: 5, maximum: 300 },
          rpe: { type: 'number', minimum: 1, maximum: 10 },
          avgEdgeMm: {
            type: 'number',
            minimum: 6,
            maximum: 40,
            description: 'Average hold/edge depth in mm (default 20).',
          },
          gripType: {
            type: 'string',
            enum: ['half_crimp', 'open_hand', 'full_crimp', 'pinch', 'sloper'],
          },
          completed: { type: 'boolean', description: 'Defaults to true.' },
          notes: { type: 'string' },
        },
        required: ['discipline', 'title', 'durationMin', 'rpe'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_training_goal_and_plan',
      description:
        'Updates the active training goal (discipline, target boulder/lead IRCRA or grade label, preferredTrainingDays, periodizationModel, or totalWeeks) and regenerates the training plan.',
      parameters: {
        type: 'object',
        properties: {
          discipline: { type: 'string', enum: ['boulder', 'lead', 'combined'] },
          targetBoulderIrcra: { type: 'number', minimum: 1, maximum: 32 },
          targetLeadIrcra: { type: 'number', minimum: 1, maximum: 32 },
          targetBoulderGrade: {
            type: 'string',
            description: 'Optional boulder grade label (e.g. "7B", "V8") converted to IRCRA.',
          },
          targetLeadGrade: {
            type: 'string',
            description: 'Optional lead grade label (e.g. "7c", "5.12d") converted to IRCRA.',
          },
          preferredTrainingDays: {
            type: 'array',
            items: { type: 'integer', minimum: 0, maximum: 6 },
            description: 'Weekday indices 0=Mon..6=Sun (2 to 6 unique days).',
          },
          periodizationModel: {
            type: 'string',
            enum: ['auto', 'block', 'conjugate', 'linear'],
          },
          totalWeeks: { type: 'integer', minimum: 4, maximum: 24 },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_cross_app_context',
      description:
        'Refreshes and reads synced Fieldwork (strength) and BiegaTak (running) 48h/7d training load, finger/upper/lower fatigue flags, and active incoming peer coach notes.',
      parameters: {
        type: 'object',
        properties: {
          refresh: {
            type: 'boolean',
            description: 'Fetch latest cross-app context from cloud before summarizing (default true).',
          },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'acknowledge_peer_coach_note',
      description:
        'Acknowledges an incoming peer coach note from Fieldwork or BiegaTak by noteId once addressed.',
      parameters: {
        type: 'object',
        properties: {
          noteId: { type: 'string', description: 'The ID of the peer coach note to acknowledge.' },
        },
        required: ['noteId'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'leave_peer_coach_note',
      description:
        'Sends a prioritized handoff note from CruxLab to the Fieldwork strength lab or BiegaTak running lab.',
      parameters: {
        type: 'object',
        properties: {
          toApp: { type: 'string', enum: ['fieldwork', 'biegatak'] },
          category: {
            type: 'string',
            enum: [
              'fatigue_warning',
              'injury_caution',
              'volume_adjustment',
              'schedule_coordination',
              'info',
              'schedule_conflict',
              'recovery_clear',
              'goal_alignment',
            ],
          },
          priority: { type: 'string', enum: ['low', 'medium', 'high'] },
          message: { type: 'string', description: 'Concise actionable handoff message (<= 600 chars).' },
          ttlHours: { type: 'number', minimum: 1, maximum: 720 },
          dedupeKey: { type: 'string' },
        },
        required: ['toApp', 'category', 'priority', 'message'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'apply_session_autoregulation',
      description:
        'Computes Green/Amber/Red autoregulated blocks, duration, RPE, and safety notes for today\'s next planned session factoring both daily readiness and cross-app Fieldwork/BiegaTak fatigue.',
      parameters: {
        type: 'object',
        properties: {
          sessionId: {
            type: 'string',
            description: 'Optional planned session ID; defaults to next uncompleted session.',
          },
          readinessOverride: {
            type: 'object',
            properties: {
              sleepQuality: { type: 'integer', minimum: 1, maximum: 5 },
              fingerStiffness: { type: 'integer', minimum: 1, maximum: 5 },
              skinCondition: { type: 'integer', minimum: 1, maximum: 5 },
              motivation: { type: 'integer', minimum: 1, maximum: 5 },
              soreness: { type: 'integer', minimum: 1, maximum: 5 },
            },
            additionalProperties: false,
          },
        },
        additionalProperties: false,
      },
    },
  },
];

function todayIso(): string {
  return formatLocalIsoDate();
}

function clampRating(value: unknown, fallback: 1 | 2 | 3 | 4 | 5): 1 | 2 | 3 | 4 | 5 {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  const clamped = Math.max(1, Math.min(5, n));
  return clamped as 1 | 2 | 3 | 4 | 5;
}

function normalizePeerCategory(raw: unknown): CrossAppPeerNote['category'] {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'fatigue_warning') return 'fatigue_warning';
  if (val === 'injury_caution') return 'injury_caution';
  if (val === 'volume_adjustment') return 'volume_adjustment';
  if (val === 'schedule_coordination' || val === 'schedule_conflict') return 'schedule_conflict';
  if (val === 'recovery_clear') return 'recovery_clear';
  if (val === 'info' || val === 'goal_alignment') return 'goal_alignment';
  return 'fatigue_warning';
}

function parseGradeInput(label: string, preferLead: boolean): number | null {
  const trimmed = label.trim();
  if (!trimmed) return null;
  if (/^v\d+|^vb$/i.test(trimmed)) return gradeLabelToIrcra(trimmed, 'v_scale');
  if (/^5\.\d+/.test(trimmed)) return gradeLabelToIrcra(trimmed, 'yds');
  if (preferLead) {
    return gradeLabelToIrcra(trimmed, 'french') ?? gradeLabelToIrcra(trimmed, 'font');
  }
  return gradeLabelToIrcra(trimmed, 'font') ?? gradeLabelToIrcra(trimmed, 'french');
}

function findNextPlannedSession(
  context: CoachRuntimeContext,
  sessionId?: string,
): { weekNumber: number; phaseName: string; isDeload: boolean; session: PlannedSession } | null {
  const plan = context.activePlan;
  if (!plan || !Array.isArray(plan.weeks) || plan.weeks.length === 0) return null;

  if (sessionId) {
    for (const week of plan.weeks) {
      const match = week.sessions.find((s) => s.id === sessionId);
      if (match) {
        return {
          weekNumber: week.weekNumber,
          phaseName: week.phaseName,
          isDeload: week.isDeload,
          session: match,
        };
      }
    }
  }

  for (const week of plan.weeks) {
    const next = week.sessions.find((s) => !s.completed);
    if (next) {
      return {
        weekNumber: week.weekNumber,
        phaseName: week.phaseName,
        isDeload: week.isDeload,
        session: next,
      };
    }
  }

  const lastWeek = plan.weeks[plan.weeks.length - 1];
  const fallbackSession = lastWeek?.sessions?.[0];
  return fallbackSession
    ? {
        weekNumber: lastWeek.weekNumber,
        phaseName: lastWeek.phaseName,
        isDeload: lastWeek.isDeload,
        session: fallbackSession,
      }
    : null;
}

function computeTargetIrcraForContext(context: CoachRuntimeContext, discipline: Discipline): number {
  const { athlete, activeGoal } = context;
  if (discipline === 'boulder') {
    return activeGoal.targetBoulderIrcra ?? Math.min(32, athlete.currentBoulderIrcra + 2);
  }
  if (discipline === 'lead') {
    return activeGoal.targetLeadIrcra ?? Math.min(32, athlete.currentLeadIrcra + 2);
  }
  const b = activeGoal.targetBoulderIrcra ?? athlete.currentBoulderIrcra + 2;
  const l = activeGoal.targetLeadIrcra ?? athlete.currentLeadIrcra + 2;
  return Math.round((b + l) / 2);
}

function computeLatestBanister(context: CoachRuntimeContext) {
  if (context.activePlan?.banisterForecast && context.activePlan.banisterForecast.length > 0) {
    const first = context.activePlan.banisterForecast[0];
    const peak = context.activePlan.banisterForecast.reduce(
      (best, pt) => (pt.performance > best.performance ? pt : best),
      first,
    );
    return {
      currentFitness: first.fitness,
      currentFatigue: first.fatigue,
      currentPerformance: first.performance,
      peakDate: peak.date,
      peakPerformance: peak.performance,
      source: 'plan_forecast',
    };
  }

  if (context.sessionLogs.length === 0) {
    return {
      currentFitness: 0,
      currentFatigue: 0,
      currentPerformance: 0,
      peakDate: null,
      peakPerformance: 0,
      source: 'empty',
    };
  }

  const sorted = [...context.sessionLogs].sort((a, b) => a.date.localeCompare(b.date));
  const series = computeEwmaAcwrSeries(sorted);
  const dailyLoads = series.map((pt) => pt.srpe);
  const startDate = series[0]?.date ?? todayIso();
  const forecast = computeBanisterForecast({ dailyLoads, startDate });
  const latest = forecast[forecast.length - 1];
  return {
    currentFitness: latest?.fitness ?? 0,
    currentFatigue: latest?.fatigue ?? 0,
    currentPerformance: latest?.performance ?? 0,
    peakDate: latest?.date ?? null,
    peakPerformance: latest?.performance ?? 0,
    source: 'session_history',
  };
}

export async function executeCoachTool(
  name: string,
  rawArgs: Record<string, unknown> | null | undefined,
  context: CoachRuntimeContext,
): Promise<CoachToolExecutionResult> {
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};

  switch (name) {
    case 'get_athlete_telemetry': {
      const includePillarDetails = args.includePillarDetails !== false;
      const { athlete, benchmarks, sessionLogs, readinessLogs, gradeScale, crossAppContext } =
        context;
      const primaryDiscipline = resolveAthleteDiscipline(context);
      const ageGroup = resolveAthleteAgeGroup(athlete.age);
      const isYouth = ageGroup === 'youth';
      const isMasters = ageGroup === 'masters';

      const loadSeries = computeEwmaAcwrSeries(sessionLogs);
      const latestLoad = loadSeries.length > 0 ? loadSeries[loadSeries.length - 1] : null;
      const latestReadiness =
        readinessLogs.length > 0 ? readinessLogs[readinessLogs.length - 1] : undefined;
      const baseSafety = assessYouthAndFemaleSafety(athlete, loadSeries, latestReadiness);
      const crossSummary = summarizeCrossAppForCruxlab(
        crossAppContext,
        Date.now(),
        resolveCrossLabOptions(context.crossLabSettings),
      );
      const safety = applyCrossAppToSafety(baseSafety, crossSummary);

      const latestBenchmark =
        benchmarks.length > 0 ? benchmarks[benchmarks.length - 1] : null;
      const targetIrcra = computeTargetIrcraForContext(context, primaryDiscipline);
      const pillars = latestBenchmark
        ? computePillarScores(athlete, latestBenchmark, targetIrcra, primaryDiscipline)
        : [];
      const gapAnalysis = latestBenchmark
        ? computeGapAnalysis(athlete, latestBenchmark, targetIrcra, primaryDiscipline)
        : null;
      const banister = computeLatestBanister(context);
      const grades = formatBoulderAndLead(
        athlete.currentBoulderIrcra,
        athlete.currentLeadIrcra,
        gradeScale,
      );

      const topLimiters = (gapAnalysis?.limiters ?? []).slice(0, 3);
      const acwrText = latestLoad
        ? `ACWR total ${latestLoad.totalAcwr} / finger ${latestLoad.fingerAcwr}`
        : 'no load logs yet';

      return {
        ok: true,
        mutated: false,
        summary: `${athlete.name} (${ageGroup}, ${primaryDiscipline}): ${grades.boulder} boulder / ${grades.lead} lead, ${acwrText}, ${safety.activeRules.length} active safety rule(s).`,
        data: {
          profile: {
            id: athlete.id,
            name: athlete.name,
            age: athlete.age,
            ageGroup,
            isYouth,
            isMasters,
            sex: athlete.sex,
            weightKg: athlete.weightKg,
            yearsClimbing: athlete.yearsClimbing,
            trainingHoursPerWeek: athlete.trainingHoursPerWeek,
            preferredTrainingDays: athlete.preferredTrainingDays,
            primaryDiscipline,
            currentBoulderIrcra: athlete.currentBoulderIrcra,
            currentLeadIrcra: athlete.currentLeadIrcra,
            flashBoulderIrcra: athlete.flashBoulderIrcra,
            onsightLeadIrcra: athlete.onsightLeadIrcra,
            formattedGrades: grades,
            injuryNotes: athlete.injuryNotes,
          },
          latestBenchmark,
          targetIrcra,
          ...(includePillarDetails ? { pillarScores: pillars } : {}),
          topLimiters,
          gapAnalysis: gapAnalysis
            ? {
                predictedBoulderIrcra: gapAnalysis.predictedBoulderIrcra,
                predictedLeadIrcra: gapAnalysis.predictedLeadIrcra,
                physicalVsTechnicalDelta: gapAnalysis.physicalVsTechnicalDelta,
              }
            : null,
          ewmaLoad: latestLoad,
          banister,
          latestReadiness: latestReadiness ?? null,
          safety: {
            ageGroup,
            isYouth,
            isMasters,
            phvStatus: safety.phvStatus,
            epiphysealRiskLevel: safety.epiphysealRiskLevel,
            redsGuardrailActive: safety.redsGuardrailActive,
            blockedModalities: safety.blockedModalities,
            activeRules: safety.activeRules,
          },
        },
      };
    }

    case 'get_active_plan_summary': {
      const { activeGoal, activePlan, gradeScale } = context;
      const targetGrades = formatBoulderAndLead(
        activeGoal.targetBoulderIrcra ?? context.athlete.currentBoulderIrcra,
        activeGoal.targetLeadIrcra ?? context.athlete.currentLeadIrcra,
        gradeScale,
      );

      if (!activePlan) {
        return {
          ok: true,
          mutated: false,
          summary: `Active goal is ${activeGoal.discipline} (${activeGoal.weeksAvailable}w), but no plan is generated yet.`,
          data: {
            goal: activeGoal,
            targetGrades,
            planAvailable: false,
            nextSession: null,
          },
        };
      }

      const allSessions = activePlan.weeks.flatMap((w) => w.sessions);
      const completedSessions = allSessions.filter((s) => s.completed).length;
      const next = findNextPlannedSession(context);

      return {
        ok: true,
        mutated: false,
        summary: next
          ? `${activePlan.selectedModel} plan (${activePlan.weeks.length}w, ${activeGoal.discipline}): Week ${next.weekNumber} (${next.phaseName}), next is ${next.session.dayLabel} — ${next.session.title} (${next.session.targetDurationMin}m, RPE ${next.session.targetRpe}).`
          : `${activePlan.selectedModel} plan (${activePlan.weeks.length}w): ${completedSessions}/${allSessions.length} sessions completed.`,
        data: {
          planAvailable: true,
          goal: {
            id: activeGoal.id,
            type: activeGoal.type,
            discipline: activeGoal.discipline,
            targetBoulderIrcra: activeGoal.targetBoulderIrcra,
            targetLeadIrcra: activeGoal.targetLeadIrcra,
            targetGrades,
            targetDate: activeGoal.targetDate,
            weeksAvailable: activeGoal.weeksAvailable,
            sessionsPerWeek: activeGoal.sessionsPerWeek,
            preferredTrainingDays: activeGoal.preferredTrainingDays,
            preferredModel: activeGoal.preferredModel,
          },
          selectedModel: activePlan.selectedModel,
          modelRationale: activePlan.modelRationale,
          totalWeeks: activePlan.weeks.length,
          completedSessions,
          totalSessions: allSessions.length,
          currentWeek: next?.weekNumber ?? activePlan.weeks.length,
          currentPhase: next?.phaseName ?? activePlan.weeks[activePlan.weeks.length - 1]?.phaseName ?? null,
          isDeloadWeek: next?.isDeload ?? false,
          nextSession: next
            ? {
                id: next.session.id,
                dayOfWeek: next.session.dayOfWeek,
                dayLabel: next.session.dayLabel,
                discipline: next.session.discipline,
                title: next.session.title,
                focus: next.session.focus,
                targetDurationMin: next.session.targetDurationMin,
                targetRpe: next.session.targetRpe,
                estimatedSrpe: next.session.estimatedSrpe,
                estimatedFingerLoad: next.session.estimatedFingerLoad,
                blocks: next.session.blocks.map((b) => ({
                  id: b.id,
                  name: b.name,
                  category: b.category,
                  durationMin: b.durationMin,
                  sets: b.sets,
                  reps: b.reps,
                  targetRpe: b.targetRpe,
                  gripType: b.gripType,
                })),
                safetyNotes: next.session.safetyNotes,
              }
            : null,
        },
      };
    }

    case 'log_daily_readiness': {
      const date =
        typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(args.date.trim())
          ? args.date.trim().slice(0, 10)
          : todayIso();
      const entry: Omit<DailyReadiness, 'score' | 'readinessZone'> = {
        date,
        sleepQuality: clampRating(args.sleepQuality, 3),
        fingerStiffness: clampRating(args.fingerStiffness, 3),
        skinCondition: clampRating(args.skinCondition, 4),
        motivation: clampRating(args.motivation, 4),
        soreness: clampRating(args.soreness, 3),
      };

      const returned = context.logReadiness(entry);
      const computed =
        returned && typeof returned.score === 'number' && returned.readinessZone
          ? returned
          : { ...entry, ...computeReadinessScore(entry) };

      return {
        ok: true,
        mutated: true,
        summary: `Logged readiness for ${computed.date}: ${computed.score}/100 (${computed.readinessZone.toUpperCase()} zone, finger stiffness ${computed.fingerStiffness}/5).`,
        data: {
          readiness: computed,
        },
      };
    }

    case 'log_climbing_session': {
      const discipline = String(args.discipline || '').trim() as SessionLog['discipline'];
      if (!VALID_SESSION_DISCIPLINES.has(discipline)) {
        return {
          ok: false,
          mutated: false,
          summary: `Invalid session discipline "${String(args.discipline || '')}".`,
          error:
            'discipline must be one of boulder, lead, strength, conditioning, mobility, competition.',
        };
      }
      const title = String(args.title || '').trim();
      if (!title) {
        return {
          ok: false,
          mutated: false,
          summary: 'Session title is required.',
          error: 'Session title is required.',
        };
      }
      const durationMin = Math.max(5, Math.min(300, Math.round(Number(args.durationMin) || 60)));
      const rpe = Number(Math.max(1, Math.min(10, Number(args.rpe) || 7)).toFixed(1));
      const avgEdgeMm = Math.max(6, Math.min(40, Math.round(Number(args.avgEdgeMm) || 20)));
      const rawGrip = String(args.gripType || 'half_crimp').trim() as GripType;
      const gripType: GripType = VALID_GRIPS.has(rawGrip) ? rawGrip : 'half_crimp';
      const date =
        typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(args.date.trim())
          ? args.date.trim().slice(0, 10)
          : todayIso();
      const completed = args.completed !== false;
      const notes = typeof args.notes === 'string' && args.notes.trim() ? args.notes.trim() : undefined;

      const srpe = computeSessionSrpe(durationMin, rpe);
      const fingerLoadIndex = computeFingerLoadIndex({
        durationMin,
        rpe,
        discipline,
        avgEdgeMm,
        gripType,
      });

      context.addSessionLog({
        date,
        discipline,
        title,
        durationMin,
        rpe,
        avgEdgeMm,
        gripType,
        completed,
        ...(notes ? { notes } : {}),
      });

      return {
        ok: true,
        mutated: true,
        summary: `Logged ${durationMin}m ${discipline} session "${title}" (RPE ${rpe}, sRPE ${srpe}, FLI ${fingerLoadIndex}).`,
        data: {
          session: {
            date,
            discipline,
            title,
            durationMin,
            rpe,
            srpe,
            fingerLoadIndex,
            avgEdgeMm,
            gripType,
            completed,
            notes,
          },
        },
      };
    }

    case 'update_training_goal_and_plan': {
      const patch: CoachGoalPatch = {};

      if (args.discipline !== undefined) {
        const d = String(args.discipline).trim() as Discipline;
        if (!VALID_DISCIPLINES.has(d)) {
          return {
            ok: false,
            mutated: false,
            summary: `Invalid discipline "${String(args.discipline)}".`,
            error: 'discipline must be boulder, lead, or combined.',
          };
        }
        patch.discipline = d;
      }

      if (args.targetBoulderIrcra !== undefined) {
        const n = Math.round(Number(args.targetBoulderIrcra));
        if (Number.isFinite(n)) patch.targetBoulderIrcra = Math.max(1, Math.min(32, n));
      } else if (typeof args.targetBoulderGrade === 'string' && args.targetBoulderGrade.trim()) {
        const parsed = parseGradeInput(args.targetBoulderGrade, false);
        if (parsed !== null) patch.targetBoulderIrcra = parsed;
      }

      if (args.targetLeadIrcra !== undefined) {
        const n = Math.round(Number(args.targetLeadIrcra));
        if (Number.isFinite(n)) patch.targetLeadIrcra = Math.max(1, Math.min(32, n));
      } else if (typeof args.targetLeadGrade === 'string' && args.targetLeadGrade.trim()) {
        const parsed = parseGradeInput(args.targetLeadGrade, true);
        if (parsed !== null) patch.targetLeadIrcra = parsed;
      }

      if (Array.isArray(args.preferredTrainingDays)) {
        const days = Array.from(
          new Set(
            args.preferredTrainingDays
              .map((d) => Number(d))
              .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6),
          ),
        ).sort((a, b) => a - b);
        if (days.length < 2 || days.length > 6) {
          return {
            ok: false,
            mutated: false,
            summary: 'preferredTrainingDays must include 2 to 6 unique days (0=Mon..6=Sun).',
            error: 'preferredTrainingDays must contain between 2 and 6 unique integers from 0 to 6.',
          };
        }
        patch.preferredTrainingDays = days;
      }

      if (args.periodizationModel !== undefined) {
        const m = String(args.periodizationModel).trim() as 'auto' | PeriodizationModel;
        if (!VALID_MODELS.has(m)) {
          return {
            ok: false,
            mutated: false,
            summary: `Invalid periodizationModel "${String(args.periodizationModel)}".`,
            error: 'periodizationModel must be auto, block, conjugate, or linear.',
          };
        }
        patch.periodizationModel = m;
      }

      if (args.totalWeeks !== undefined) {
        const w = Math.round(Number(args.totalWeeks));
        if (Number.isFinite(w)) patch.totalWeeks = Math.max(4, Math.min(24, w));
      }

      if (Object.keys(patch).length === 0) {
        return {
          ok: false,
          mutated: false,
          summary: 'No valid goal fields provided to update.',
          error: 'Provide at least one goal field to update.',
        };
      }

      context.updateGoalAndPlan(patch);

      const parts: string[] = [];
      if (patch.discipline) parts.push(`discipline=${patch.discipline}`);
      if (patch.targetBoulderIrcra !== undefined) parts.push(`boulderIRCRA=${patch.targetBoulderIrcra}`);
      if (patch.targetLeadIrcra !== undefined) parts.push(`leadIRCRA=${patch.targetLeadIrcra}`);
      if (patch.preferredTrainingDays) parts.push(`days=${patch.preferredTrainingDays.join(',')}`);
      if (patch.periodizationModel) parts.push(`model=${patch.periodizationModel}`);
      if (patch.totalWeeks !== undefined) parts.push(`weeks=${patch.totalWeeks}`);

      return {
        ok: true,
        mutated: true,
        summary: `Updated training goal (${parts.join(', ')}) and regenerated plan.`,
        data: {
          appliedPatch: patch,
        },
      };
    }

    case 'get_cross_app_context': {
      if (context.crossLabSettings?.crossAppAgentEnabled === false) {
        return {
          ok: false,
          mutated: false,
          summary: 'Cross-Lab AI Agent is disabled in Settings.',
          error: 'Cross-Lab AI Agent is currently disabled. Re-enable it in Coach or Profile Settings.',
        };
      }
      const shouldRefresh = args.refresh !== false;
      let rawCtx = context.crossAppContext;
      if (shouldRefresh) {
        try {
          const refreshed = await context.refreshCrossAppContext();
          if (refreshed) rawCtx = refreshed;
        } catch {
          // Fall back to cached context if refresh fails
        }
      }

      const summary = summarizeCrossAppForCruxlab(
        rawCtx,
        Date.now(),
        resolveCrossLabOptions(context.crossLabSettings),
      );
      const flags: string[] = [];
      if (summary.fieldworkFingerFatigue48h) {
        flags.push(`Fieldwork finger ${summary.maxFieldworkFinger48h}/100`);
      }
      if (summary.fieldworkUpperFatigue48h) {
        flags.push(`Fieldwork upper ${summary.maxFieldworkUpper48h}/100`);
      }
      if (summary.biegatakSystemicFatigue48h) {
        flags.push(`BiegaTak systemic/lower ${summary.maxBiegatakLower48h}/100`);
      }

      return {
        ok: true,
        mutated: false,
        summary: summary.available
          ? `Cross-lab synced: ${summary.fieldwork48h.length} Fieldwork (48h), ${summary.biegatak48h.length} BiegaTak (48h), ${summary.activePeerNotes.length} active note(s)${flags.length ? ` — flags: ${flags.join('; ')}` : ''}.`
          : 'Cross-lab context not currently synced (sign in to connect Fieldwork & BiegaTak).',
        data: {
          available: summary.available,
          fieldwork48hCount: summary.fieldwork48h.length,
          fieldwork7dCount: summary.fieldwork7d.length,
          biegatak48hCount: summary.biegatak48h.length,
          biegatak7dCount: summary.biegatak7d.length,
          fieldworkFingerFatigue48h: summary.fieldworkFingerFatigue48h,
          fieldworkUpperFatigue48h: summary.fieldworkUpperFatigue48h,
          biegatakSystemicFatigue48h: summary.biegatakSystemicFatigue48h,
          maxFieldworkFinger48h: summary.maxFieldworkFinger48h,
          maxFieldworkUpper48h: summary.maxFieldworkUpper48h,
          maxBiegatakLower48h: summary.maxBiegatakLower48h,
          recommendedZoneFloor: summary.recommendedZoneFloor,
          warnings: summary.warnings,
          activePeerNotes: summary.activePeerNotes.map((n) => ({
            id: n.id,
            from_app: n.from_app,
            category: n.category,
            priority: n.priority,
            message: n.message,
            created_at: n.created_at,
          })),
          recentFieldworkEvents: summary.fieldwork7d.slice(0, 5).map((e) => ({
            date: e.local_date ?? e.localDate ?? e.occurred_at ?? e.occurredAt,
            modality: e.modality,
            durationMin: e.duration_min ?? e.durationMin,
            fingerLoad: e.finger_load ?? e.fingerLoad ?? 0,
            upperBodyLoad: e.upper_body_load ?? e.upperBodyLoad ?? 0,
            summary: e.summary,
          })),
          recentBiegatakEvents: summary.biegatak7d.slice(0, 5).map((e) => ({
            date: e.local_date ?? e.localDate ?? e.occurred_at ?? e.occurredAt,
            modality: e.modality,
            durationMin: e.duration_min ?? e.durationMin,
            distanceKm: e.distance_km ?? e.distanceKm ?? null,
            lowerBodyLoad: e.lower_body_load ?? e.lowerBodyLoad ?? 0,
            cardioLoad: e.cardio_load ?? e.cardioLoad ?? 0,
            summary: e.summary,
          })),
        },
      };
    }

    case 'acknowledge_peer_coach_note': {
      if (context.crossLabSettings?.crossAppAgentEnabled === false) {
        return {
          ok: false,
          mutated: false,
          summary: 'Cross-Lab AI Agent is disabled in Settings.',
          error: 'Cross-Lab AI Agent is currently disabled.',
        };
      }
      const noteId = String(args.noteId || '').trim();
      if (!noteId) {
        return {
          ok: false,
          mutated: false,
          summary: 'noteId is required to acknowledge a peer coach note.',
          error: 'noteId is required.',
        };
      }
      await context.ackPeerNote(noteId);
      return {
        ok: true,
        mutated: true,
        summary: `Acknowledged peer coach note ${noteId}.`,
        data: { noteId, acknowledged: true },
      };
    }

    case 'leave_peer_coach_note': {
      if (context.crossLabSettings?.crossAppAgentEnabled === false) {
        return {
          ok: false,
          mutated: false,
          summary: 'Cross-Lab AI Agent is disabled in Settings.',
          error: 'Cross-Lab AI Agent is currently disabled.',
        };
      }
      const toApp = String(args.toApp || '').trim().toLowerCase() as Exclude<
        CoachingAppId,
        'cruxlab'
      >;
      if (!VALID_PEER_APPS.has(toApp)) {
        return {
          ok: false,
          mutated: false,
          summary: `Invalid target app "${String(args.toApp || '')}".`,
          error: 'toApp must be "fieldwork" or "biegatak".',
        };
      }
      if (toApp === 'fieldwork' && context.crossLabSettings?.includeFieldworkLoad === false) {
        return {
          ok: false,
          mutated: false,
          summary: 'Fieldwork cross-lab integration is disabled in Settings.',
          error: 'Fieldwork cross-lab load & handoffs are disabled in Settings.',
        };
      }
      if (toApp === 'biegatak' && context.crossLabSettings?.includeBiegatakLoad === false) {
        return {
          ok: false,
          mutated: false,
          summary: 'BiegaTak cross-lab integration is disabled in Settings.',
          error: 'BiegaTak cross-lab load & handoffs are disabled in Settings.',
        };
      }
      const message = String(args.message || '').trim().slice(0, 600);
      if (!message) {
        return {
          ok: false,
          mutated: false,
          summary: 'Peer coach note message is required.',
          error: 'message is required.',
        };
      }
      const rawPriority = String(args.priority || 'medium').trim().toLowerCase() as CrossAppPeerNote['priority'];
      const priority: CrossAppPeerNote['priority'] = VALID_PRIORITIES.has(rawPriority)
        ? rawPriority
        : 'medium';
      const category = normalizePeerCategory(args.category);
      const ttlHours =
        args.ttlHours !== undefined
          ? Math.max(1, Math.min(720, Math.round(Number(args.ttlHours) || 48)))
          : 48;
      const dedupeKey =
        typeof args.dedupeKey === 'string' && args.dedupeKey.trim()
          ? args.dedupeKey.trim().slice(0, 128)
          : `cl-coach-${toApp}-${category}-${todayIso()}`;

      await context.createPeerNote({
        toApp,
        category,
        priority,
        message,
        dedupeKey,
        ttlHours,
        context: {
          source: 'cruxlab_ai_coach',
          requestedCategory: String(args.category || category),
          athleteName: context.athlete.name,
        },
      });

      return {
        ok: true,
        mutated: true,
        summary: `Sent ${priority}-priority ${category} note to ${toApp}: "${message.slice(0, 90)}${message.length > 90 ? '…' : ''}"`,
        data: {
          toApp,
          category,
          priority,
          message,
          ttlHours,
          dedupeKey,
        },
      };
    }

    case 'apply_session_autoregulation': {
      const sessionId = typeof args.sessionId === 'string' ? args.sessionId.trim() : undefined;
      const target = findNextPlannedSession(context, sessionId);
      if (!target) {
        return {
          ok: false,
          mutated: false,
          summary: 'No active planned session available to autoregulate.',
          error: 'Generate a training plan before autoregulating a session.',
        };
      }

      const latestReadiness =
        context.readinessLogs.length > 0
          ? context.readinessLogs[context.readinessLogs.length - 1]
          : undefined;

      const override =
        args.readinessOverride && typeof args.readinessOverride === 'object'
          ? (args.readinessOverride as Record<string, unknown>)
          : null;

      let baseReadiness: DailyReadiness;
      if (override) {
        const mergedInput: Omit<DailyReadiness, 'score' | 'readinessZone'> = {
          date: todayIso(),
          sleepQuality: clampRating(override.sleepQuality, latestReadiness?.sleepQuality ?? 4),
          fingerStiffness: clampRating(
            override.fingerStiffness,
            latestReadiness?.fingerStiffness ?? 4,
          ),
          skinCondition: clampRating(override.skinCondition, latestReadiness?.skinCondition ?? 4),
          motivation: clampRating(override.motivation, latestReadiness?.motivation ?? 4),
          soreness: clampRating(override.soreness, latestReadiness?.soreness ?? 4),
        };
        const scored = computeReadinessScore(mergedInput);
        baseReadiness = { ...mergedInput, ...scored };
      } else if (latestReadiness) {
        baseReadiness = latestReadiness;
      } else {
        const defaultInput: Omit<DailyReadiness, 'score' | 'readinessZone'> = {
          date: todayIso(),
          sleepQuality: 4,
          fingerStiffness: 4,
          skinCondition: 4,
          motivation: 4,
          soreness: 4,
        };
        baseReadiness = { ...defaultInput, ...computeReadinessScore(defaultInput) };
      }

      const crossSummary = summarizeCrossAppForCruxlab(
        context.crossAppContext,
        Date.now(),
        resolveCrossLabOptions(context.crossLabSettings),
      );
      let effectiveZone: DailyReadiness['readinessZone'] = baseReadiness.readinessZone;
      const crossAppFactors: string[] = [];

      if (crossSummary.fieldworkFingerFatigue48h) {
        crossAppFactors.push(
          `Fieldwork finger load ${crossSummary.maxFieldworkFinger48h}/100 (<48h)`,
        );
      }
      if (crossSummary.fieldworkUpperFatigue48h) {
        crossAppFactors.push(
          `Fieldwork upper-body load ${crossSummary.maxFieldworkUpper48h}/100 (<48h)`,
        );
      }
      if (crossSummary.biegatakSystemicFatigue48h) {
        crossAppFactors.push(
          `BiegaTak running load ${crossSummary.maxBiegatakLower48h}/100 (<48h)`,
        );
      }
      if (crossSummary.highPriorityNote) {
        crossAppFactors.push(
          `High-priority ${crossSummary.highPriorityNote.from_app} note: ${crossSummary.highPriorityNote.message}`,
        );
      }

      // Escalate zone based on combined readiness + cross-app load
      if (
        effectiveZone === 'amber' &&
        crossSummary.fieldworkFingerFatigue48h &&
        baseReadiness.fingerStiffness <= 2
      ) {
        effectiveZone = 'red';
      } else if (
        effectiveZone === 'green' &&
        (crossSummary.recommendedZoneFloor === 'amber' ||
          crossSummary.fieldworkUpperFatigue48h ||
          crossSummary.biegatakSystemicFatigue48h)
      ) {
        effectiveZone = 'amber';
      }

      const effectiveReadiness: DailyReadiness = {
        ...baseReadiness,
        readinessZone: effectiveZone,
      };

      const loadSeries = computeEwmaAcwrSeries(context.sessionLogs);
      const baseSafety = assessYouthAndFemaleSafety(
        context.athlete,
        loadSeries,
        effectiveReadiness,
      );
      const safety = applyCrossAppToSafety(baseSafety, crossSummary);
      const adjusted = applySafetyGuardrailsToSession(
        target.session,
        safety,
        effectiveReadiness,
      );

      // Append cross-app & masters tendon-longevity annotations
      const extraNotes = new Set(adjusted.safetyNotes);
      if (crossAppFactors.length > 0) {
        extraNotes.add(`Cross-lab fatigue factored: ${crossAppFactors.join('; ')}.`);
      }
      if (resolveAthleteAgeGroup(context.athlete.age) === 'masters' && effectiveZone !== 'green') {
        extraNotes.add(
          'Masters (35+) tendon care: extend warm-up to 15-20 min and keep >=48-72h before next max finger load.',
        );
      }
      const finalAdjusted: PlannedSession = {
        ...adjusted,
        safetyNotes: Array.from(extraNotes),
      };

      return {
        ok: true,
        mutated: false,
        summary: `Autoregulated Week ${target.weekNumber} "${target.session.title}" to ${effectiveZone.toUpperCase()} zone (${finalAdjusted.targetDurationMin}m, RPE ${finalAdjusted.targetRpe}, ${finalAdjusted.blocks.length} block(s)).`,
        data: {
          weekNumber: target.weekNumber,
          phaseName: target.phaseName,
          effectiveZone,
          baseReadinessZone: baseReadiness.readinessZone,
          readinessScore: baseReadiness.score,
          fingerStiffness: baseReadiness.fingerStiffness,
          crossAppFactors,
          originalSession: {
            id: target.session.id,
            title: target.session.title,
            discipline: target.session.discipline,
            targetDurationMin: target.session.targetDurationMin,
            targetRpe: target.session.targetRpe,
            blockCount: target.session.blocks.length,
          },
          adjustedSession: finalAdjusted,
        },
      };
    }

    default:
      return {
        ok: false,
        mutated: false,
        summary: `Unknown coach tool "${name}".`,
        error: `Unknown tool: ${name}`,
      };
  }
}
