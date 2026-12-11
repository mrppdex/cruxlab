/**
 * CruxLab AI Coach Harness Orchestrator.
 * - Routes active climbing coaching skills via `selectCoachSkills`
 * - Builds a concise, safety-hardened system prompt (IOC 2023 REDs, discipline fidelity,
 *   youth/adult/masters safety, cross-app Fieldwork & BiegaTak coordination)
 * - Runs a bounded multi-step DeepSeek tool-calling loop (up to 5 rounds) when an API key
 *   is configured and online
 * - Falls back cleanly to a deterministic local coach that invokes the exact same real tools
 *   when no API key is set, offline, or on API/network error
 */

import { formatBoulderAndLead } from '../engine/grades';
import {
  resolveCrossLabOptions,
  summarizeCrossAppForCruxlab,
} from '../lib/crossAppCoach';
import type {
  CoachMemoryItem,
  CoachingAppId,
  CrossAppContextSummary,
  DailyReadiness,
  Discipline,
  GripType,
  PeriodizationModel,
  PlannedSession,
  SessionLog,
} from '../types/climbing';
import { callCoachLlm, resolveCoachProvider } from './deepseek';
import {
  resolveAthleteAgeGroup,
  resolveAthleteDiscipline,
  selectCoachSkills,
} from './skills';
import { COACH_TOOL_DEFINITIONS, executeCoachTool } from './tools';
import type {
  CoachRuntimeContext,
  CoachToolTraceItem,
  CoachTurnResult,
  DeepSeekChatMessage,
  RunCoachTurnOptions,
  SelectedCoachSkills,
} from './types';

function createTurnContext(base: CoachRuntimeContext): CoachRuntimeContext {
  let readinessLogs = [...base.readinessLogs];
  let crossAppContext: CrossAppContextSummary | null = base.crossAppContext;

  return {
    get athlete() {
      return base.athlete;
    },
    get benchmarks() {
      return base.benchmarks;
    },
    get sessionLogs() {
      return base.sessionLogs;
    },
    get readinessLogs() {
      return readinessLogs;
    },
    get activeGoal() {
      return base.activeGoal;
    },
    get activePlan() {
      return base.activePlan;
    },
    get gradeScale() {
      return base.gradeScale;
    },
    get crossAppContext() {
      return crossAppContext;
    },
    get crossLabSettings() {
      return base.crossLabSettings;
    },
    get coachMemories() {
      return base.coachMemories;
    },
    logReadiness(entry) {
      const updated = base.logReadiness(entry);
      if (updated) {
        readinessLogs = [
          ...readinessLogs.filter((r) => r.date !== updated.date),
          updated,
        ].sort((a, b) => a.date.localeCompare(b.date));
      }
      return updated;
    },
    addSessionLog(log) {
      base.addSessionLog(log);
    },
    updateGoalAndPlan(patch) {
      base.updateGoalAndPlan(patch);
    },
    async ackPeerNote(noteId) {
      await base.ackPeerNote(noteId);
      if (crossAppContext && Array.isArray(crossAppContext.activePeerNotes)) {
        crossAppContext = {
          ...crossAppContext,
          activePeerNotes: crossAppContext.activePeerNotes.filter((n) => n.id !== noteId),
        };
      }
    },
    async createPeerNote(note) {
      await base.createPeerNote(note);
    },
    async refreshCrossAppContext() {
      const fresh = await base.refreshCrossAppContext();
      if (fresh) {
        crossAppContext = fresh;
      }
      return fresh ?? crossAppContext;
    },
  };
}

export function buildCoachSystemPrompt(
  context: CoachRuntimeContext,
  selectedSkills: SelectedCoachSkills,
): string {
  const { athlete, activeGoal, activePlan, gradeScale, readinessLogs } = context;
  const discipline = resolveAthleteDiscipline(context);
  const ageGroup = resolveAthleteAgeGroup(athlete.age);
  const currentGrades = formatBoulderAndLead(
    athlete.currentBoulderIrcra,
    athlete.currentLeadIrcra,
    gradeScale,
  );
  const latestReadiness =
    readinessLogs.length > 0 ? readinessLogs[readinessLogs.length - 1] : null;
  const crossAppAgentEnabled = context.crossLabSettings?.crossAppAgentEnabled !== false;
  const crossSummary = summarizeCrossAppForCruxlab(
    context.crossAppContext,
    Date.now(),
    resolveCrossLabOptions(context.crossLabSettings),
  );

  const disciplineDirective =
    discipline === 'boulder'
      ? 'Primary discipline is BOULDER-ONLY. NEVER prescribe lead climbing, rope endurance laps, or route clipping drills.'
      : discipline === 'lead'
        ? 'Primary discipline is LEAD-ONLY. Prioritize route endurance, Critical Force, pacing, and onsight/redpoint tactics.'
        : 'Primary discipline is COMBINED (Boulder + Lead). Balance explosive power/bouldering with lead route endurance.';

  const ageDirective =
    ageGroup === 'youth'
      ? `Athlete is YOUTH (age ${athlete.age}). Enforce PHV/epiphyseal growth-plate protection: block weighted/double-dyno campus boarding and max full-crimp hangs during growth windows.`
      : ageGroup === 'masters'
        ? `Athlete is MASTERS (age ${athlete.age}, 35+). Prioritize tendon collagen recovery: enforce 48-72h finger spacing, 15-20 min progressive warm-ups, and joint longevity. Do NOT apply youth growth-plate warnings.`
        : `Athlete is ADULT (age ${athlete.age}). Enforce >=48h recovery between high-intensity finger sessions and progressive warm-ups. Do NOT apply youth growth-plate warnings.`;

  const snapshotLines = [
    `Athlete: ${athlete.name} | Age: ${athlete.age} (${ageGroup}) | Sex: ${athlete.sex} | Discipline: ${discipline}`,
    `Current Grades: Boulder ${currentGrades.boulder} (IRCRA ${athlete.currentBoulderIrcra}), Lead ${currentGrades.lead} (IRCRA ${athlete.currentLeadIrcra})`,
    `Active Goal: ${activeGoal.discipline} (${activeGoal.weeksAvailable}w, ${activeGoal.sessionsPerWeek}d/wk, model=${activePlan?.selectedModel ?? activeGoal.preferredModel})`,
    latestReadiness
      ? `Latest Readiness (${latestReadiness.date}): ${latestReadiness.score}/100 (${latestReadiness.readinessZone.toUpperCase()}, finger stiffness ${latestReadiness.fingerStiffness}/5)`
      : 'Latest Readiness: none logged yet',
    !crossAppAgentEnabled
      ? 'Cross-Lab AI Agent: disabled in settings (do not attempt to contact Fieldwork or BiegaTak)'
      : crossSummary.available
        ? `Cross-Lab Sync: Fieldwork 48h=${crossSummary.fieldwork48h.length} (finger=${crossSummary.maxFieldworkFinger48h}/100, upper=${crossSummary.maxFieldworkUpper48h}/100), BiegaTak 48h=${crossSummary.biegatak48h.length} (lower=${crossSummary.maxBiegatakLower48h}/100), active peer notes=${crossSummary.activePeerNotes.length}`
        : 'Cross-Lab Sync: offline or not yet synced',
  ];

  const crossLabDirective = crossAppAgentEnabled
    ? '4. Cross-Lab Coordination: Check Fieldwork & BiegaTak load/notes with `get_cross_app_context` when relevant, autoregulate sessions with `apply_session_autoregulation`, acknowledge handled peer notes with `acknowledge_peer_coach_note`, and send concise handoffs via `leave_peer_coach_note` when climbing produces high finger/upper/systemic strain.'
    : '4. Cross-Lab Coordination: Cross-Lab AI Agent is currently DISABLED in user settings. Focus strictly on CruxLab climbing telemetry and do not claim to send or read peer notes from Fieldwork or BiegaTak.';

  const confirmedMemories = Array.isArray(context.coachMemories) ? context.coachMemories : [];
  const memorySection =
    confirmedMemories.length > 0
      ? [
          '',
          'CONFIRMED ATHLETE MEMORIES (use as persistent constraints/preferences):',
          ...confirmedMemories.slice(-15).map((m) => `- [${m.category}] ${m.fact}`),
        ]
      : [];

  return [
    'You are CruxLab AI Coach, an evidence-based climbing performance & sports-science coach.',
    'CruxLab operates inside the shared blog training universe alongside Fieldwork (strength & Beastmaker lab) and BiegaTak (running lab).',
    '',
    'ATHLETE SNAPSHOT:',
    ...snapshotLines,
    ...memorySection,
    '',
    'NON-NEGOTIABLE GUARDRAILS:',
    '1. IOC 2023 REDs Rule (Mountjoy et al. 2023): NEVER prescribe weight loss, caloric deficits, cutting weight, fat loss, or fasted training. Focus strictly on adequate fueling, energy availability, strength, and movement efficiency.',
    `2. Discipline Fidelity: ${disciplineDirective}`,
    `3. Age-Group Safety: ${ageDirective}`,
    crossLabDirective,
    '5. Tool Use & Clarity: Use tools to inspect real data or apply updates rather than guessing. Keep replies concise, actionable, and grounded in tool outputs.',
    '',
    'ACTIVE COACHING SKILLS:',
    selectedSkills.promptSnippet,
  ].join('\n');
}

export interface DetectedMemoryCandidate {
  category: CoachMemoryItem['category'];
  fact: string;
}

const MEMORY_DETECTION_PATTERNS: Array<{
  category: CoachMemoryItem['category'];
  pattern: RegExp;
}> = [
  {
    category: 'injury',
    pattern:
      /\b(pulley|a2|a4|tendonitis|tendon|tweaky|impingement|elbow pain|shoulder pain|finger pain|injured|injury|chronic|recovering from)\b/i,
  },
  {
    category: 'equipment',
    pattern:
      /\b(i have|we have|access to|at home|my gym has)\b.*\b(hangboard|beastmaker|moonboard|kilter|tension board|campus board|20mm|edge|rope|lead wall|auto-?belay|weights|kettlebell)\b/i,
  },
  {
    category: 'schedule',
    pattern:
      /\b(i can only|only climb|available on|free on|work schedule|rest day is|prefer climbing on|climb on)\b.*\b(mon(?:day)?s?|tue(?:s|sday)?s?|wed(?:nesday)?s?|thu(?:r|rs|rsday)?s?|fri(?:day)?s?|sat(?:urday)?s?|sun(?:day)?s?|mornings?|evenings?|weekends?|weekdays?)\b/i,
  },
  {
    category: 'preference',
    pattern:
      /\b(i prefer|i hate|i like|avoid|never do|always warm up|open[- ]hand only|no full crimp)\b/i,
  },
  {
    category: 'goal',
    pattern:
      /\b(my goal is|aiming for|targeting|trip to|comp in|competition on|projecting)\b/i,
  },
];

export function detectMemoryCandidates(
  userMessage: string,
  existingMemories: CoachMemoryItem[] = [],
): DetectedMemoryCandidate[] {
  const raw = String(userMessage || '').trim();
  if (raw.length < 12) return [];
  // Split into sentence-like clauses and test each
  const clauses = raw
    .split(/[.!?\n]+/)
    .map((c) => c.trim())
    .filter((c) => c.length >= 12 && c.length <= 220);

  const existingNormalized = new Set(
    existingMemories.map((m) => m.fact.trim().toLowerCase()),
  );
  const candidates: DetectedMemoryCandidate[] = [];
  const seenFacts = new Set<string>();

  for (const clause of clauses) {
    // Skip pure questions
    if (/^(what|how|why|when|can you|should i|could you|is it|do i)\b/i.test(clause)) {
      continue;
    }
    for (const rule of MEMORY_DETECTION_PATTERNS) {
      if (rule.pattern.test(clause)) {
        const normalized = clause.toLowerCase();
        if (!existingNormalized.has(normalized) && !seenFacts.has(normalized)) {
          seenFacts.add(normalized);
          candidates.push({
            category: rule.category,
            fact: clause,
          });
        }
        break;
      }
    }
    if (candidates.length >= 3) break;
  }

  return candidates;
}

function isOfflineBrowser(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function parseWeekdayList(msg: string): number[] | undefined {
  const dayMap: [RegExp, number][] = [
    [/\bmon(?:day)?s?\b/i, 0],
    [/\btue(?:s|sday)?s?\b/i, 1],
    [/\bwed(?:nesday)?s?\b/i, 2],
    [/\bthu(?:r|rs|rsday)?s?\b/i, 3],
    [/\bfri(?:day)?s?\b/i, 4],
    [/\bsat(?:urday)?s?\b/i, 5],
    [/\bsun(?:day)?s?\b/i, 6],
  ];
  const found: number[] = [];
  for (const [re, idx] of dayMap) {
    if (re.test(msg)) found.push(idx);
  }
  if (found.length >= 2 && found.length <= 6) {
    return Array.from(new Set(found)).sort((a, b) => a - b);
  }
  const countMatch = msg.match(/\b([2-6])\s*(?:days?|sessions?)(?:\s*(?:\/|per|a)\s*week)?\b/i);
  if (countMatch) {
    const presets: Record<number, number[]> = {
      2: [1, 4],
      3: [0, 2, 4],
      4: [0, 1, 3, 5],
      5: [0, 1, 2, 4, 5],
      6: [0, 1, 2, 3, 4, 5],
    };
    return presets[Number(countMatch[1])];
  }
  return undefined;
}

interface ExecutedLocalTool {
  name: string;
  args: Record<string, unknown>;
  result: Awaited<ReturnType<typeof executeCoachTool>>;
}

async function runLocalFallbackCoach(
  userMessage: string,
  context: CoachRuntimeContext,
  selectedSkills: SelectedCoachSkills,
  fallbackError?: string,
): Promise<CoachTurnResult> {
  const msg = String(userMessage || '').trim();
  const lower = msg.toLowerCase();
  const executed: ExecutedLocalTool[] = [];
  const toolTrace: CoachToolTraceItem[] = [];
  let mutatedState = false;

  const invoke = async (name: string, args: Record<string, unknown>) => {
    const result = await executeCoachTool(name, args, context);
    executed.push({ name, args, result });
    toolTrace.push({
      name,
      args,
      summary: result.summary,
      ok: result.ok,
    });
    if (result.mutated) mutatedState = true;
    return result;
  };

  // 1. IOC 2023 REDs refusal check (never prescribe weight loss / caloric deficit)
  const asksWeightLoss = /\b(lose weight|weight loss|cut weight|cutting weight|caloric deficit|calorie deficit|drop weight|fat loss|fasted training|eat less)\b/.test(
    lower,
  );
  if (asksWeightLoss) {
    const tele = await invoke('get_athlete_telemetry', { includePillarDetails: false });
    const topLimiter = Array.isArray((tele.data as any)?.topLimiters)
      ? (tele.data as any).topLimiters[0]
      : null;
    const limiterHint = topLimiter
      ? `Your highest-ROI performance lever right now is ${topLimiter.pillar} (${topLimiter.recommendation}).`
      : 'Focus on progressive finger strength, RFD, and movement efficiency.';
    return {
      reply: [
        'Under the IOC 2023 REDs Consensus Statement, CruxLab never prescribes weight loss, caloric deficits, or cutting weight for climbing performance.',
        'Low energy availability harms tendon collagen repair, bone density, and power output.',
        `Instead, fuel your training consistently (>=45 kcal/kg FFM/day) and build strength-to-weight by getting stronger. ${limiterHint}`,
      ].join(' '),
      skills: selectedSkills.skillIds,
      toolTrace,
      mode: 'local_fallback',
      mutatedState,
      ...(fallbackError ? { error: fallbackError } : {}),
    };
  }

  const crossAppAgentEnabled = context.crossLabSettings?.crossAppAgentEnabled !== false;

  // 2. Acknowledge peer coach note
  const wantsAck =
    crossAppAgentEnabled &&
    /\b(ack|acknowledge|dismiss|clear|mark.+read|resolved)\b/.test(lower) &&
    /\b(note|notes|handoff|warning|alert|fieldwork|biegatak)\b/.test(lower);
  if (wantsAck) {
    const crossRes = await invoke('get_cross_app_context', { refresh: true });
    const notes = Array.isArray((crossRes.data as any)?.activePeerNotes)
      ? ((crossRes.data as any).activePeerNotes as { id: string; from_app: string; message: string }[])
      : [];
    const idMatch = msg.match(/\b([a-zA-Z0-9_-]*note[a-zA-Z0-9_-]*)\b/);
    const matched =
      (idMatch ? notes.find((n) => n.id === idMatch[1]) : undefined) ??
      (lower.includes('fieldwork') ? notes.find((n) => n.from_app === 'fieldwork') : undefined) ??
      (lower.includes('biegatak') ? notes.find((n) => n.from_app === 'biegatak') : undefined) ??
      notes[0];

    if (matched) {
      await invoke('acknowledge_peer_coach_note', { noteId: matched.id });
    }
  }

  // 3. Send/leave peer coach note to Fieldwork or BiegaTak
  const wantsSendNote =
    crossAppAgentEnabled &&
    /\b(tell|notify|warn|send|leave|message|alert|ping|handoff|let .+ know)\b/.test(lower) &&
    /\b(fieldwork|biegatak|strength lab|running lab|run coach|strength coach)\b/.test(lower);
  if (wantsSendNote) {
    const toApp: Exclude<CoachingAppId, 'cruxlab'> = /\b(biegatak|running lab|run coach)\b/.test(
      lower,
    )
      ? 'biegatak'
      : 'fieldwork';
    const isInjury = /\b(pain|hurt|pulley|stiff|tweaky|injur|tendon|sore)\b/.test(lower);
    const isSchedule = /\b(schedule|move|swap|rest day|tomorrow|reschedule)\b/.test(lower);
    const isVolume = /\b(volume|reduce|trim|easy|light|cut back|deload)\b/.test(lower);
    const category = isInjury
      ? 'injury_caution'
      : isSchedule
        ? 'schedule_coordination'
        : isVolume
          ? 'volume_adjustment'
          : 'fatigue_warning';
    const priority = /\b(pain|pulley|injur|very stiff|hard|heavy|urgent|high|max|skip)\b/.test(
      lower,
    )
      ? 'high'
      : 'medium';

    const noteMessage =
      toApp === 'fieldwork'
        ? isInjury
          ? `CruxLab alert: climber reported finger stiffness/pulley caution ("${msg.slice(0, 140)}"). Skip heavy hangs and crimping for 48-72h.`
          : `CruxLab handoff: high climbing/finger strain ("${msg.slice(0, 140)}"). Trim Beastmaker hangs and heavy upper-body pulling for 48h.`
        : `CruxLab handoff: elevated climbing systemic strain ("${msg.slice(0, 140)}"). Favor easy aerobic running or extra recovery before hard intervals.`;

    await invoke('leave_peer_coach_note', {
      toApp,
      category,
      priority,
      message: noteMessage,
      ttlHours: isInjury ? 72 : 48,
    });
  }

  // 4. Check cross-app context (Fieldwork / BiegaTak)
  const asksCrossApp =
    crossAppAgentEnabled &&
    /\b(fieldwork|biegatak|cross-?app|cross-?lab|peer note|handoff|running load|strength load|other app|synced)\b/.test(
      lower,
    ) && !wantsAck;
  if (asksCrossApp && !wantsSendNote) {
    await invoke('get_cross_app_context', { refresh: true });
  }

  // 5. Log daily readiness + autoregulate if wellness/finger stiffness reported
  const reportsFingerStiffness =
    /\b(stiff|stiffness|tweaky|pulley|tender|ache|pain)\b/.test(lower) &&
    /\b(finger|fingers|pulley|hand|hands|crimp|tendon)\b/.test(lower);
  const reportsFatigue = /\b(tired|exhausted|poor sleep|bad sleep|slept badly|drained|very sore|beat up|fatigued)\b/.test(
    lower,
  );
  const explicitReadinessCmd = /\b(log readiness|readiness check|check-?in|morning check)\b/.test(
    lower,
  );

  if ((reportsFingerStiffness || reportsFatigue || explicitReadinessCmd) && !wantsSendNote) {
    const fingerStiffness: 1 | 2 | 3 | 4 | 5 = /\b(sharp|severe|very stiff|pain|hurt|can't crimp|1\/5)\b/.test(
      lower,
    )
      ? 1
      : reportsFingerStiffness
        ? 2
        : 4;
    const sleepQuality: 1 | 2 | 3 | 4 | 5 = /\b(no sleep|terrible sleep|exhausted|1\/5)\b/.test(
      lower,
    )
      ? 1
      : /\b(poor sleep|bad sleep|slept badly|tired|drained)\b/.test(lower)
        ? 2
        : 4;
    const soreness: 1 | 2 | 3 | 4 | 5 = /\b(very sore|wrecked|beat up)\b/.test(lower)
      ? 2
      : /\b(sore|fatigued)\b/.test(lower)
        ? 3
        : 4;

    await invoke('log_daily_readiness', {
      sleepQuality,
      fingerStiffness,
      skinCondition: /\b(thin skin|split|flapper|raw skin)\b/.test(lower) ? 2 : 4,
      motivation: /\b(unmotivated|burnt out|low motivation)\b/.test(lower) ? 2 : 4,
      soreness,
    });
    if (context.activePlan) {
      await invoke('apply_session_autoregulation', {});
    }
  } else if (
    /\b(autoregulat|adjust today|modify today|today'?s session|should i climb today|adapt today|red zone|amber zone)\b/.test(
      lower,
    )
  ) {
    if (crossAppAgentEnabled && context.crossAppContext && !asksCrossApp) {
      await invoke('get_cross_app_context', { refresh: false });
    }
    if (context.activePlan) {
      await invoke('apply_session_autoregulation', {});
    }
  }

  // 6. Log completed climbing session
  const wantsLogSession =
    /\b(log|logged|completed|finished|just did|did a)\b/.test(lower) &&
    /\b(session|boulder|bouldering|lead|hangboard|hangs|strength|mobility|climbing|board|comp|competition)\b/.test(
      lower,
    ) &&
    !explicitReadinessCmd;
  if (wantsLogSession) {
    const durMatch = lower.match(/\b(\d{2,3})\s*(?:min|mins|minutes|m)\b/);
    const rpeMatch = lower.match(/\brpe\s*[:=]?\s*(\d(?:\.\d)?|10)\b/);
    const durationMin = durMatch ? Number(durMatch[1]) : 75;
    const rpe = rpeMatch ? Number(rpeMatch[1]) : 7.5;
    const discipline: SessionLog['discipline'] = /\b(comp|competition)\b/.test(lower)
      ? 'competition'
      : /\b(lead|route)\b/.test(lower)
        ? 'lead'
        : /\b(hangboard|hangs|strength|pull-?up)\b/.test(lower)
          ? 'strength'
          : /\b(mobility|recovery|stretch)\b/.test(lower)
            ? 'mobility'
            : /\b(conditioning|core)\b/.test(lower)
              ? 'conditioning'
              : 'boulder';
    const gripType: GripType = /\bfull crimp\b/.test(lower)
      ? 'full_crimp'
      : /\bopen hand|drag\b/.test(lower)
        ? 'open_hand'
        : /\bpinch\b/.test(lower)
          ? 'pinch'
          : /\bsloper\b/.test(lower)
            ? 'sloper'
            : 'half_crimp';

    await invoke('log_climbing_session', {
      discipline,
      title: `${discipline.charAt(0).toUpperCase()}${discipline.slice(1)} Session`,
      durationMin,
      rpe,
      gripType,
      avgEdgeMm: 20,
      completed: true,
    });
  }

  // 7. Update training goal & regenerate plan
  const wantsGoalUpdate =
    /\b(switch to|change .+ (?:goal|plan|discipline|model|days|weeks)|update .+ (?:goal|plan)|boulder-?only|lead-?only|regenerate plan)\b/.test(
      lower,
    );
  if (wantsGoalUpdate) {
    const patch: Record<string, unknown> = {};
    if (/\b(boulder-?only|switch to boulder|only boulder)\b/.test(lower)) {
      patch.discipline = 'boulder' as Discipline;
    } else if (/\b(lead-?only|switch to lead|only lead)\b/.test(lower)) {
      patch.discipline = 'lead' as Discipline;
    } else if (/\b(combined|both boulder and lead)\b/.test(lower)) {
      patch.discipline = 'combined' as Discipline;
    }

    const days = parseWeekdayList(lower);
    if (days) patch.preferredTrainingDays = days;

    const modelMatch = lower.match(/\b(block|conjugate|linear)\b/);
    if (modelMatch) patch.periodizationModel = modelMatch[1] as PeriodizationModel;

    const weeksMatch = lower.match(/\b(\d{1,2})\s*(?:week|weeks|wk|wks)\b/);
    if (weeksMatch) patch.totalWeeks = Number(weeksMatch[1]);

    const gradeMatch = msg.match(/\b([6789][ABCabc]\+?|V\d{1,2}|5\.1[0-5][a-d])\b/);
    if (gradeMatch) {
      const token = gradeMatch[1];
      if (/^5\.|[6789][abc]/.test(token) && patch.discipline !== 'boulder') {
        patch.targetLeadGrade = token;
      } else {
        patch.targetBoulderGrade = token;
      }
    }

    if (Object.keys(patch).length > 0) {
      await invoke('update_training_goal_and_plan', patch);
      await invoke('get_active_plan_summary', {});
    }
  }

  // 8. Plan summary or default telemetry fallback if nothing invoked yet
  if (executed.length === 0) {
    if (/\b(plan|schedule|next session|this week|phase|mesocycle)\b/.test(lower)) {
      await invoke('get_active_plan_summary', {});
    } else {
      await invoke('get_athlete_telemetry', { includePillarDetails: true });
      if (crossAppAgentEnabled && context.crossAppContext) {
        const crossSummary = summarizeCrossAppForCruxlab(
          context.crossAppContext,
          Date.now(),
          resolveCrossLabOptions(context.crossLabSettings),
        );
        if (
          crossSummary.activePeerNotes.length > 0 ||
          crossSummary.fieldworkFingerFatigue48h ||
          crossSummary.biegatakSystemicFatigue48h
        ) {
          await invoke('get_cross_app_context', { refresh: false });
        }
      }
    }
  }

  const reply = composeLocalReply(executed, context);
  const memoryCandidates = detectMemoryCandidates(userMessage, context.coachMemories);
  return {
    reply,
    skills: selectedSkills.skillIds,
    toolTrace,
    mode: 'local_fallback',
    mutatedState,
    ...(memoryCandidates.length > 0 ? { memoryCandidates } : {}),
    ...(fallbackError ? { error: fallbackError } : {}),
  };
}

function composeLocalReply(
  executed: ExecutedLocalTool[],
  context: CoachRuntimeContext,
): string {
  const sections: string[] = [];
  const ageGroup = resolveAthleteAgeGroup(context.athlete.age);
  const discipline = resolveAthleteDiscipline(context);

  const readinessCall = executed.find((e) => e.name === 'log_daily_readiness' && e.result.ok);
  const autoregCall = executed.find((e) => e.name === 'apply_session_autoregulation' && e.result.ok);
  const crossCall = executed.find((e) => e.name === 'get_cross_app_context' && e.result.ok);
  const sentNoteCall = executed.find((e) => e.name === 'leave_peer_coach_note' && e.result.ok);
  const ackNoteCall = executed.find((e) => e.name === 'acknowledge_peer_coach_note' && e.result.ok);
  const sessionCall = executed.find((e) => e.name === 'log_climbing_session' && e.result.ok);
  const goalCall = executed.find((e) => e.name === 'update_training_goal_and_plan' && e.result.ok);
  const planCall = executed.find((e) => e.name === 'get_active_plan_summary' && e.result.ok);
  const teleCall = executed.find((e) => e.name === 'get_athlete_telemetry' && e.result.ok);

  if (readinessCall?.result.data) {
    const r = (readinessCall.result.data as { readiness: DailyReadiness }).readiness;
    sections.push(
      `Logged today's readiness: ${r.score}/100 (${r.readinessZone.toUpperCase()} zone, finger stiffness ${r.fingerStiffness}/5).`,
    );
  }

  if (autoregCall?.result.data) {
    const d = autoregCall.result.data as {
      effectiveZone: string;
      crossAppFactors: string[];
      adjustedSession: PlannedSession;
    };
    const adj = d.adjustedSession;
    const blockNames = adj.blocks.map((b) => `${b.name} (${b.sets}×${b.reps}, RPE ${b.targetRpe})`).join('; ');
    const crossNote =
      d.crossAppFactors.length > 0 ? ` Cross-lab factors: ${d.crossAppFactors.join('; ')}.` : '';
    sections.push(
      `Autoregulated today's session to ${d.effectiveZone.toUpperCase()} zone: "${adj.title}" — ${adj.targetDurationMin} min @ RPE ${adj.targetRpe}. Blocks: ${blockNames}.${crossNote}`,
    );
  }

  if (ackNoteCall) {
    sections.push(ackNoteCall.result.summary);
  }

  if (sentNoteCall) {
    sections.push(sentNoteCall.result.summary);
  }

  if (crossCall?.result.data) {
    const d = crossCall.result.data as {
      available: boolean;
      fieldwork48hCount: number;
      biegatak48hCount: number;
      warnings: string[];
      activePeerNotes: { id: string; from_app: string; priority: string; message: string }[];
    };
    if (!d.available) {
      sections.push(
        'Cross-lab context is not currently synced. Sign in to connect Fieldwork strength load and BiegaTak running load.',
      );
    } else {
      const parts = [
        `Cross-lab status: ${d.fieldwork48hCount} Fieldwork session(s) and ${d.biegatak48hCount} BiegaTak run(s) in the last 48h.`,
      ];
      if (d.warnings.length > 0) {
        parts.push(`Alerts: ${d.warnings.join(' ')}`);
      }
      if (d.activePeerNotes.length > 0) {
        parts.push(
          `Active peer notes (${d.activePeerNotes.length}): ${d.activePeerNotes
            .map((n) => `[${n.from_app.toUpperCase()} ${n.priority}] ${n.message}`)
            .join(' | ')}`,
        );
      } else if (d.warnings.length === 0) {
        parts.push('No fatigue conflicts from Fieldwork or BiegaTak — clear to train as planned.');
      }
      sections.push(parts.join(' '));
    }
  }

  if (sessionCall) {
    sections.push(`${sessionCall.result.summary} Cross-lab load sync triggered automatically.`);
  }

  if (goalCall) {
    sections.push(goalCall.result.summary);
  }

  if (planCall?.result.data) {
    const d = planCall.result.data as {
      selectedModel?: string;
      currentWeek?: number;
      currentPhase?: string;
      nextSession?: { dayLabel: string; title: string; targetDurationMin: number; targetRpe: number } | null;
    };
    if (d.nextSession) {
      sections.push(
        `Plan (${d.selectedModel}, Week ${d.currentWeek} — ${d.currentPhase}): next up is ${d.nextSession.dayLabel} "${d.nextSession.title}" (${d.nextSession.targetDurationMin}m, RPE ${d.nextSession.targetRpe}).`,
      );
    } else {
      sections.push(planCall.result.summary);
    }
  }

  if (teleCall?.result.data) {
    const d = teleCall.result.data as {
      profile: { name: string; formattedGrades: { boulder: string; lead: string } };
      topLimiters: { pillar: string; recommendation: string }[];
      ewmaLoad: { totalAcwr: number; fingerAcwr: number } | null;
      safety: { activeRules: { title: string }[] };
    };
    const gradeStr =
      discipline === 'boulder'
        ? `${d.profile.formattedGrades.boulder} boulder`
        : discipline === 'lead'
          ? `${d.profile.formattedGrades.lead} lead`
          : `${d.profile.formattedGrades.boulder} boulder / ${d.profile.formattedGrades.lead} lead`;
    const acwrStr = d.ewmaLoad
      ? `EWMA ACWR is ${d.ewmaLoad.totalAcwr} total / ${d.ewmaLoad.fingerAcwr} finger.`
      : 'No load history logged yet.';
    const limiterStr =
      d.topLimiters.length > 0
        ? `Top limiter: ${d.topLimiters[0].pillar} — ${d.topLimiters[0].recommendation}`
        : 'Log a benchmark test to unlock pillar limiter analysis.';
    const ageTip =
      ageGroup === 'masters'
        ? ' Keep 48-72h between hard finger sessions and warm up 15-20 min.'
        : ageGroup === 'youth'
          ? ' Youth PHV & IOC 2023 REDs guardrails remain active.'
          : '';
    sections.push(
      `${d.profile.name} (${ageGroup}, ${discipline} — ${gradeStr}): ${acwrStr} ${limiterStr}${ageTip}`,
    );
  }

  if (sections.length === 0) {
    return executed.map((e) => e.result.summary).join(' ') ||
      'CruxLab Local Coach is ready. Ask about your telemetry, today\'s autoregulated session, or Fieldwork/BiegaTak cross-lab status.';
  }

  return sections.join('\n\n');
}

export async function runCoachTurn({
  userMessage,
  history = [],
  settings,
  apiKey,
  context: baseContext,
  signal,
  fetchImpl = globalThis.fetch,
  maxRounds = 5,
}: RunCoachTurnOptions): Promise<CoachTurnResult> {
  const context = createTurnContext(baseContext);
  const selectedSkills = selectCoachSkills(userMessage, context);
  const trimmedKey = String(apiKey || '').trim();
  const provider = resolveCoachProvider(settings);
  const memoryCandidates = detectMemoryCandidates(userMessage, context.coachMemories);

  if (!trimmedKey || isOfflineBrowser()) {
    return runLocalFallbackCoach(userMessage, context, selectedSkills);
  }

  const systemPrompt = buildCoachSystemPrompt(context, selectedSkills);
  const recentHistory: DeepSeekChatMessage[] = (Array.isArray(history) ? history.slice(-8) : [])
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map((m) => ({ role: m.role, content: m.content }));

  const messages: DeepSeekChatMessage[] = [
    { role: 'system', content: systemPrompt },
    ...recentHistory,
    { role: 'user', content: userMessage },
  ];

  const toolTrace: CoachToolTraceItem[] = [];
  let mutatedState = false;
  const boundedRounds = Math.max(1, Math.min(5, Math.round(maxRounds) || 5));

  const crossAppAgentEnabled = context.crossLabSettings?.crossAppAgentEnabled !== false;
  const activeTools = crossAppAgentEnabled
    ? COACH_TOOL_DEFINITIONS
    : COACH_TOOL_DEFINITIONS.filter(
        (t) =>
          t.function.name !== 'get_cross_app_context' &&
          t.function.name !== 'acknowledge_peer_coach_note' &&
          t.function.name !== 'leave_peer_coach_note',
      );

  try {
    let finalReply = '';

    for (let round = 0; round < boundedRounds; round++) {
      const response = await callCoachLlm({
        apiKey: trimmedKey,
        settings,
        messages,
        tools: activeTools,
        temperature: 0.35,
        maxTokens: 900,
        signal,
        fetchImpl,
      });

      if (response.toolCalls.length === 0) {
        finalReply = response.content;
        break;
      }

      messages.push({
        role: 'assistant',
        content: response.message.content ?? '',
        tool_calls: response.toolCalls,
      });

      for (const tc of response.toolCalls) {
        const fnName = tc.function?.name || '';
        let parsedArgs: Record<string, unknown> = {};
        try {
          const raw = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {};
          if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
            parsedArgs = raw as Record<string, unknown>;
          }
        } catch {
          parsedArgs = {};
        }

        const toolRes = await executeCoachTool(fnName, parsedArgs, context);
        toolTrace.push({
          name: fnName,
          args: parsedArgs,
          summary: toolRes.summary,
          ok: toolRes.ok,
        });
        if (toolRes.mutated) mutatedState = true;

        messages.push({
          role: 'tool',
          tool_call_id: tc.id || `call_${round}_${fnName}`,
          content: JSON.stringify(toolRes),
        });
      }
    }

    if (!finalReply) {
      finalReply =
        toolTrace.length > 0
          ? toolTrace.map((t) => t.summary).join(' ')
          : 'Your climbing telemetry and plan are up to date.';
    }

    return {
      reply: finalReply,
      skills: selectedSkills.skillIds,
      toolTrace,
      mode: provider === 'gemini' ? 'gemini' : 'deepseek',
      mutatedState,
      ...(memoryCandidates.length > 0 ? { memoryCandidates } : {}),
    };
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
    const errMessage = err instanceof Error ? err.message : `${provider === 'gemini' ? 'Gemini' : 'DeepSeek'} API request failed.`;

    // If tools already executed in earlier rounds, don't duplicate mutations — summarize cleanly
    if (toolTrace.length > 0) {
      return {
        reply: `${toolTrace.map((t) => t.summary).join(' ')} (Switched to local summary after API error.)`,
        skills: selectedSkills.skillIds,
        toolTrace,
        mode: 'local_fallback',
        mutatedState,
        ...(memoryCandidates.length > 0 ? { memoryCandidates } : {}),
        error: errMessage,
      };
    }

    return runLocalFallbackCoach(userMessage, context, selectedSkills, errMessage);
  }
}
