/**
 * Modular Climbing Coaching Skill Router for CruxLab AI Coach.
 * Dynamically selects concise sports-science skill modules based on the athlete's
 * discipline, age group, load/readiness state, cross-lab alerts, and user intent.
 */

import { computeEwmaAcwrSeries } from '../engine/loadModel';
import {
  resolveCrossLabOptions,
  summarizeCrossAppForCruxlab,
} from '../lib/crossAppCoach';
import type { AthleteProfile, Discipline } from '../types/climbing';
import type {
  CoachRuntimeContext,
  CoachSkillDefinition,
  CoachSkillId,
  SelectedCoachSkills,
} from './types';

export const COACH_SKILLS: CoachSkillDefinition[] = [
  {
    id: 'boulder_specialist',
    name: 'Boulder Specialist',
    shortName: 'Boulder',
    description: 'Boulder-only progression, power/RFD, flash & limit bouldering with zero lead waste.',
    promptSnippet: [
      '[SKILL: Boulder Specialist]',
      '- CruxLab focuses strictly on climbing sessions (no standalone hangboard/strength workouts — those live in Fieldwork).',
      '- Prioritize Kilterboard (preferred, adjustable angle by ability), MoonBoard (fixed 40°), Spray Wall, limit bouldering (3-5 min full rest), flash volume, and boulder 4x4/density circuits.',
      '- ZERO lead waste: NEVER prescribe lead climbing, rope endurance laps, ARC route mileage, or clipping drills to a boulder-only climber.',
      '- Frame grade progress in Font / V-scale and boulder flash-to-redpoint ratio.',
    ].join('\n'),
  },
  {
    id: 'lead_endurance',
    name: 'Lead & Route Endurance',
    shortName: 'Lead Endurance',
    description: 'Route endurance, critical force, anaerobic capacity, pacing, and onsight tactics.',
    promptSnippet: [
      '[SKILL: Lead & Route Endurance]',
      '- CruxLab focuses strictly on climbing sessions (no standalone hangboard/strength workouts — those live in Fieldwork).',
      '- Prioritize aerobic route capillarization (ARC continuous climbing), anaerobic 4x4 route intervals, crux sequencing, pacing, rest-position shaking, and onsight/redpoint tactics.',
      '- Frame grade progress in French / YDS and onsight-to-redpoint ratio.',
    ].join('\n'),
  },
  {
    id: 'masters_longevity',
    name: 'Masters Tendon Longevity (35+)',
    shortName: 'Masters 35+',
    description: 'Age >= 35 tendon collagen recovery, 48-72h finger spacing, and progressive warm-ups.',
    promptSnippet: [
      '[SKILL: Masters Tendon Longevity (Age 35+)]',
      '- Tendon collagen synthesis and pulley recovery take longer after 35: enforce 48-72h spacing between high-intensity finger/limit sessions.',
      '- Mandate a 15-20 min progressive warm-up before crimping or board sessions (general blood flow -> open-hand -> progressive half-crimp pulls).',
      '- Bias toward half-crimp/open-hand on Amber days, protect elbows/shoulders, and never use youth growth-plate terminology for adult/masters athletes.',
    ].join('\n'),
  },
  {
    id: 'youth_reds_safety',
    name: 'Youth PHV & IOC 2023 REDs Safety',
    shortName: 'Youth & REDs',
    description: 'Age < 19 PHV/epiphyseal protection and IOC 2023 REDs no-weight-loss guardrails.',
    promptSnippet: [
      '[SKILL: Youth PHV & IOC 2023 REDs Safety]',
      '- For youth athletes (<19), strictly enforce epiphyseal/PIP growth-plate safety: block weighted/double-dyno campus boarding and maximal full-crimp hanging during circa-PHV or age <16; substitute feet-on power and submax half-crimp/open-hand.',
      '- IOC 2023 REDs Guardrail (Mountjoy et al. 2023): NEVER prescribe weight loss, caloric deficits, cutting weight, fat loss, or fasted training. Emphasize fueling (>=45 kcal/kg FFM/day), carbohydrate availability around hard sessions, and strength/technique progression.',
    ].join('\n'),
  },
  {
    id: 'load_periodization',
    name: 'Load & Periodization Architect',
    shortName: 'Load & Plan',
    description: 'EWMA ACWR load management, Banister fitness-fatigue forecasting, and mesocycle structure.',
    promptSnippet: [
      '[SKILL: Load & Periodization Architect]',
      '- Monitor Williams (2017) EWMA ACWR for both Total sRPE and Finger Load Index (sweet spot 0.80-1.30; caution 1.30-1.50; danger >1.50 -> immediate volume trim and no max finger hangs).',
      '- Use Banister fitness-fatigue trends and daily Green/Amber/Red readiness to autoregulate today\'s blocks via `apply_session_autoregulation` before adding volume.',
      '- Align weekly sessions with the athlete\'s `preferredTrainingDays` and chosen periodization model (block, conjugate, linear).',
    ].join('\n'),
  },
  {
    id: 'cross_app_coordination',
    name: 'Cross-App Lab Coordination',
    shortName: 'Cross-Lab Sync',
    description: 'Coordinates CruxLab climbing with Fieldwork strength lab and BiegaTak running lab.',
    promptSnippet: [
      '[SKILL: Cross-App Blog-Universe Coordination]',
      '- CruxLab handles Bouldering (Kilterboard preferred, MoonBoard 40° fixed, Spray Wall, gym) and Lead climbing. All hangboard, Beastmaker, and strength sessions live in Fieldwork.',
      '- Call `get_cross_app_context` to inspect recent 48h/7d Fieldwork finger/upper load and BiegaTak systemic running load for safety/readiness awareness.',
      '- Factor Fieldwork finger/upper fatigue or BiegaTak CNS fatigue into today\'s session via `apply_session_autoregulation`.',
    ].join('\n'),
  },
  {
    id: 'progress_analyst',
    name: 'Progress & Limiter Analyst',
    shortName: 'Progress',
    description: 'Pillar z-scores, top limiters, ROI grade gain, and grade progression analysis.',
    promptSnippet: [
      '[SKILL: Progress & Limiter Analyst]',
      '- Call `get_athlete_telemetry` to inspect the 6-pillar z-scores, top limiters, physical-vs-technical delta, and grade trajectory.',
      '- Translate telemetry into 1-2 clear strengths and the single highest-ROI limiter for the athlete\'s primary discipline.',
      '- Keep recommendations concrete (sets, rest, edge depth, or tactical drills) without overwhelming jargon.',
    ].join('\n'),
  },
];

const SKILL_MAP = new Map<CoachSkillId, CoachSkillDefinition>(
  COACH_SKILLS.map((skill) => [skill.id, skill]),
);

export function getCoachSkillById(id: CoachSkillId): CoachSkillDefinition | undefined {
  return SKILL_MAP.get(id);
}

export function resolveAthleteDiscipline(context: CoachRuntimeContext): Discipline {
  const athleteWithDisc = context.athlete as AthleteProfile & { primaryDiscipline?: Discipline };
  return athleteWithDisc.primaryDiscipline ?? context.activeGoal?.discipline ?? 'combined';
}

export function resolveAthleteAgeGroup(age: number): 'youth' | 'adult' | 'masters' {
  if (age < 19) return 'youth';
  if (age >= 35) return 'masters';
  return 'adult';
}

export function selectCoachSkills(
  userMessage: string,
  context: CoachRuntimeContext,
): SelectedCoachSkills {
  const msg = String(userMessage || '').toLowerCase();
  const selected = new Set<CoachSkillId>();

  const discipline = resolveAthleteDiscipline(context);
  const ageGroup = resolveAthleteAgeGroup(context.athlete.age);
  const crossAppAgentEnabled = context.crossLabSettings?.crossAppAgentEnabled !== false;
  const crossSummary = summarizeCrossAppForCruxlab(
    context.crossAppContext,
    Date.now(),
    resolveCrossLabOptions(context.crossLabSettings),
  );
  const latestReadiness =
    context.readinessLogs.length > 0
      ? context.readinessLogs[context.readinessLogs.length - 1]
      : undefined;
  const loadSeries = computeEwmaAcwrSeries(context.sessionLogs);
  const latestLoad = loadSeries.length > 0 ? loadSeries[loadSeries.length - 1] : undefined;

  const mentionsBoulder = /\b(boulder|bouldering|v\d+|font|kilter|moonboard|spray wall|limit|rfd|power|flash|dyno)\b/.test(
    msg,
  );
  const mentionsLead = /\b(lead|route|routes|endurance|pump|pumped|critical force|onsight|redpoint|rope|clip|clips|arc|aerobic)\b/.test(
    msg,
  );
  const mentionsMasters = /\b(masters|tendon|collagen|longevity|elbow|shoulder|warm-?up|warmup|spacing|older|recovery window)\b/.test(
    msg,
  );
  const mentionsYouthOrReds = /\b(youth|teen|junior|growth plate|epiphyseal|phv|reds|red-s|weight loss|lose weight|cut weight|calorie|caloric|diet|fuel|fueling|fasted|menstrual)\b/.test(
    msg,
  );
  const mentionsLoadOrPlan = /\b(plan|schedule|week|mesocycle|phase|deload|taper|periodiz|acwr|banister|load|fatigue|readiness|stiff|stiffness|sore|sleep|tired|today|autoregulat|adjust|days|block|conjugate|linear)\b/.test(
    msg,
  );
  const mentionsCrossApp = /\b(fieldwork|biegatak|running|run|runs|strength lab|cross-?app|cross-?lab|peer note|handoff|sync|beastmaker|other app|notify|tell|warn)\b/.test(
    msg,
  );
  const mentionsProgress = /\b(progress|telemetry|stats|limiter|limiters|gap|weakness|pillar|pillars|benchmark|test|retest|grade|grades|how am i|analy[sz]|roi|plateau)\b/.test(
    msg,
  );

  // 1. Discipline routing (respect primaryDiscipline strictly for boulder-only athletes)
  if (discipline === 'boulder') {
    selected.add('boulder_specialist');
  } else if (discipline === 'lead') {
    selected.add('lead_endurance');
  } else {
    // Combined discipline
    if (mentionsBoulder || (!mentionsLead && !mentionsProgress && !mentionsCrossApp)) {
      selected.add('boulder_specialist');
    }
    if (mentionsLead || !mentionsBoulder) {
      selected.add('lead_endurance');
    }
  }

  // Allow explicit boulder mention for lead climber if they ask, but never inject lead_endurance for boulder-only unless they ask to switch discipline
  if (discipline === 'lead' && mentionsBoulder) {
    selected.add('boulder_specialist');
  }
  if (discipline === 'boulder' && /\b(switch to lead|add lead|lead plan)\b/.test(msg)) {
    selected.add('lead_endurance');
  }

  // 2. Age-group & REDs routing
  if (ageGroup === 'masters' || mentionsMasters) {
    selected.add('masters_longevity');
  }
  if (ageGroup === 'youth' || mentionsYouthOrReds) {
    selected.add('youth_reds_safety');
  } else if (
    context.athlete.sex === 'female' &&
    /\b(weight|fuel|nutrition|energy|body|hormone|cycle|period)\b/.test(msg)
  ) {
    selected.add('youth_reds_safety');
  }

  // 3. Load & periodization routing
  const elevatedLoad =
    (latestLoad?.fingerAcwr ?? 1) > 1.3 ||
    (latestLoad?.totalAcwr ?? 1) > 1.3 ||
    latestReadiness?.readinessZone === 'amber' ||
    latestReadiness?.readinessZone === 'red';
  if (mentionsLoadOrPlan || elevatedLoad) {
    selected.add('load_periodization');
  }

  // 4. Cross-app blog-universe coordination routing (only when Cross-Lab AI Agent is enabled)
  if (crossAppAgentEnabled) {
    const hasCrossAppAlerts =
      crossSummary.fieldworkFingerFatigue48h ||
      crossSummary.fieldworkUpperFatigue48h ||
      crossSummary.biegatakSystemicFatigue48h ||
      crossSummary.activePeerNotes.length > 0;
    if (mentionsCrossApp || hasCrossAppAlerts) {
      selected.add('cross_app_coordination');
    }
  }

  // 5. Progress analyst routing
  if (mentionsProgress) {
    selected.add('progress_analyst');
  }

  // Ensure at least load_periodization if nothing task-specific was picked besides baseline profile skills
  if (selected.size === 0) {
    selected.add('load_periodization');
  }

  // Preserve deterministic canonical order matching COACH_SKILLS
  const skills = COACH_SKILLS.filter((s) => selected.has(s.id));
  const skillIds = skills.map((s) => s.id);
  const promptSnippet = skills.map((s) => s.promptSnippet).join('\n\n');

  return {
    skillIds,
    skills,
    promptSnippet,
  };
}
