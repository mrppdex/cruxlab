import type {
  AthleteProfile,
  Discipline,
  PhaseType,
  PlannedSession,
  SessionBlock,
} from '../types/climbing';

export interface SessionBuildContext {
  idPrefix: string;
  dayOfWeek: number;
  dayLabel: string;
  phaseType: PhaseType;
  volumeMultiplier: number;
  intensityMultiplier: number;
  limiterFocus?: string;
  athlete?: AthleteProfile;
  isYouth?: boolean;
  discipline?: Discipline;
}

const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function getDayLabel(dayOfWeek: number): string {
  return DAY_LABELS[((dayOfWeek % 7) + 7) % 7];
}

function scaleDuration(baseMin: number, volumeMultiplier: number, minFloor = 25): number {
  return Math.max(minFloor, Math.round(baseMin * volumeMultiplier));
}

function scaleSets(baseSets: number, volumeMultiplier: number): number {
  return Math.max(1, Math.round(baseSets * volumeMultiplier));
}

function scaleRpe(baseRpe: number, intensityMultiplier: number): number {
  return Math.min(9.5, Math.max(3.5, Math.round(baseRpe * intensityMultiplier * 10) / 10));
}

function formatSecondsCompact(sec: number): string {
  if (sec >= 60 && sec % 60 === 0) {
    return `${sec / 60} min`;
  }
  return `${sec}s`;
}

export function formatBlockTiming(
  block: Pick<SessionBlock, 'durationMin' | 'sets' | 'reps' | 'workSec' | 'restSec' | 'category'>,
  setsOverride?: number,
): string {
  const sets = setsOverride ?? block.sets;
  const reps = block.reps;
  if (block.restSec === 0 && sets === 1 && reps === 1) {
    return `${block.durationMin} min`;
  }
  const workStr = formatSecondsCompact(block.workSec);
  const restStr = formatSecondsCompact(block.restSec);
  const setsLabel = `${sets} ${sets === 1 ? 'set' : 'sets'}`;
  const isHang = block.category === 'finger_strength' || block.category === 'power_rfd';
  if (reps === 1) {
    return `${setsLabel} · ${workStr} ${isHang ? 'hang' : 'on'} / ${restStr} rest`;
  }
  return `${setsLabel} × ${reps} reps · ${workStr} on / ${restStr} off`;
}

function finalizeSession(
  ctx: SessionBuildContext,
  discipline: PlannedSession['discipline'],
  title: string,
  focus: string,
  blocks: SessionBlock[],
  safetyNotes: string[] = [],
): PlannedSession {
  const targetDurationMin = blocks.reduce((acc, b) => acc + b.durationMin, 0);
  const weightedRpe =
    targetDurationMin > 0
      ? blocks.reduce((acc, b) => acc + b.targetRpe * b.durationMin, 0) / targetDurationMin
      : 6;
  const targetRpe = Math.round(weightedRpe * 10) / 10;
  const estimatedSrpe = Math.round(targetDurationMin * targetRpe);

  const fingerFactor =
    discipline === 'recovery'
      ? 0.15
      : discipline === 'strength'
        ? 0.9
        : discipline === 'competition'
          ? 0.8
          : 0.7;
  const estimatedFingerLoad = Math.round(estimatedSrpe * fingerFactor);

  const studyIds = Array.from(new Set(blocks.flatMap((b) => b.studyIds)));

  return {
    id: `${ctx.idPrefix}-d${ctx.dayOfWeek}`,
    dayOfWeek: ctx.dayOfWeek,
    dayLabel: ctx.dayLabel,
    discipline,
    title,
    focus: ctx.limiterFocus ? `${focus} · Extra focus: ${ctx.limiterFocus}` : focus,
    targetDurationMin,
    targetRpe,
    estimatedSrpe,
    estimatedFingerLoad,
    blocks,
    safetyNotes,
    studyIds,
    completed: false,
  };
}

function buildWarmupBlock(id: string, durationMin = 15, studyIds: string[] = ['levernier_2019']): SessionBlock {
  return {
    id,
    name: 'Warm-Up: Shoulders, Hips & Easy Fingers',
    category: 'warmup',
    durationMin,
    sets: 1,
    reps: 1,
    workSec: durationMin * 60,
    restSec: 0,
    gripType: 'open_hand',
    targetRpe: 4,
    instructions:
      'Roll out your shoulders and hips, climb a few easy jug traverses to get warm, then do 3 short 5-second warm-up hangs on a big 20mm edge—starting easy and building up.',
    studyIds,
  };
}

function buildCooldownBlock(id: string, durationMin = 10): SessionBlock {
  return {
    id,
    name: 'Cool-Down: Shake Out & Stretch',
    category: 'cooldown',
    durationMin,
    sets: 1,
    reps: 1,
    workSec: durationMin * 60,
    restSec: 0,
    targetRpe: 3,
    instructions:
      'Do a few light band exercises for your wrists and shoulders, shake out your forearms, and finish with gentle shoulder and hip stretches.',
    studyIds: ['balas_2016', 'schoffl_2020'],
  };
}

export function buildMaxFingerStrengthSession(ctx: SessionBuildContext): PlannedSession {
  const hangSets = scaleSets(5, ctx.volumeMultiplier);
  const rpe = scaleRpe(8.5, ctx.intensityMultiplier);
  const intensityPctMvc = Math.min(90, Math.round(85 * ctx.intensityMultiplier));

  const blocks: SessionBlock[] = [
    buildWarmupBlock(`${ctx.idPrefix}-wu`, 15, ['levernier_2019', 'michailov_2018']),
    {
      id: `${ctx.idPrefix}-maxhang`,
      name: 'Heavy Half-Crimp Hangs (18–20 mm Edge)',
      category: 'finger_strength',
      durationMin: scaleDuration(25, ctx.volumeMultiplier, 15),
      sets: hangSets,
      reps: 1,
      workSec: 10,
      restSec: 180,
      intensityPctMvc,
      edgeMm: 18,
      gripType: 'half_crimp',
      targetRpe: rpe,
      instructions:
        `Hang for 10 seconds in a clean half-crimp on an 18–20mm edge at ~${intensityPctMvc}% effort, then rest a full 3 minutes between sets. Keep your shoulders engaged and steady.`,
      studyIds: ['lopez_rivera_2012', 'lopez_rivera_2019', 'michailov_2018'],
    },
    {
      id: `${ctx.idPrefix}-pull`,
      name: 'Strong Upper-Body Pull-Ups',
      category: 'max_strength',
      durationMin: scaleDuration(20, ctx.volumeMultiplier, 12),
      sets: scaleSets(4, ctx.volumeMultiplier),
      reps: 3,
      workSec: 15,
      restSec: 180,
      targetRpe: scaleRpe(8.0, ctx.intensityMultiplier),
      instructions:
        'Do 3 heavy, controlled pull-ups (or hold 90°/120° lock-offs with your shoulders tucked down) and rest 3 minutes between sets.',
      studyIds: ['balas_2012', 'stien_2021_rfd'],
    },
    buildCooldownBlock(`${ctx.idPrefix}-cd`, 10),
  ];

  return finalizeSession(
    ctx,
    'strength',
    'Heavy Finger Hangs & Pull-Ups',
    'Build strong, snappy fingers on a flat 18–20mm edge',
    blocks,
    ['Give your fingers at least 48–72 hours of rest before your next heavy finger session.'],
  );
}

export function buildPowerRfdSession(ctx: SessionBuildContext): PlannedSession {
  const isYouth = ctx.isYouth ?? (ctx.athlete ? ctx.athlete.age < 19 : false);
  const isLeadOnly = ctx.discipline === 'lead';

  const blocks: SessionBlock[] = [
    buildWarmupBlock(`${ctx.idPrefix}-wu`, 15, ['levernier_2019']),
    {
      id: `${ctx.idPrefix}-rfd`,
      name: 'Quick Snap Finger Pulls (20 mm Edge)',
      category: 'power_rfd',
      durationMin: scaleDuration(20, ctx.volumeMultiplier, 12),
      sets: scaleSets(4, ctx.volumeMultiplier),
      reps: 3,
      workSec: 3,
      restSec: 120,
      intensityPctMvc: Math.min(85, Math.round(80 * ctx.intensityMultiplier)),
      edgeMm: 20,
      gripType: 'half_crimp',
      targetRpe: scaleRpe(8.5, ctx.intensityMultiplier),
      instructions:
        'On a 20mm edge, pull as fast and hard as you can for 2–3 seconds from a relaxed hang to peak power, then rest 2 minutes.',
      studyIds: ['levernier_2019', 'levernier_2021'],
    },
    {
      id: `${ctx.idPrefix}-footon-power`,
      name: isLeadOnly ? 'Feet-On Explosive Crux Recruitment Moves' : 'Feet-On Explosive Board Moves',
      category: 'power_rfd',
      durationMin: scaleDuration(30, ctx.volumeMultiplier, 15),
      sets: scaleSets(5, ctx.volumeMultiplier),
      reps: 2,
      workSec: 20,
      restSec: 150,
      gripType: 'open_hand',
      targetRpe: scaleRpe(8.5, ctx.intensityMultiplier),
      instructions: isLeadOnly
        ? 'Do crisp dynamic deadpoints and fast latching moves on steep crux terrain while keeping your feet engaged for rapid recruitment.'
        : 'Do dynamic deadpoints and big, snappy catches on a steep 35–45° board while keeping your feet on holds the whole time.',
      studyIds: ['stien_2021_rfd', 'schoffl_2022_ajsm', 'schoffl_2022_csmr'],
    },
    buildCooldownBlock(`${ctx.idPrefix}-cd`, 10),
  ];

  const safetyNote = isYouth
    ? 'We use feet-on explosive bouldering instead of campus jumps to keep growing joints and fingers safe.'
    : 'Feet-on explosive recruitment builds rapid finger force while minimizing shock load on finger pulleys and elbow tendons for long-term tendon longevity.';

  return finalizeSession(
    ctx,
    'strength',
    isLeadOnly
      ? 'Fast Finger Pulls & Explosive Crux Power'
      : 'Fast Finger Pulls & Explosive Bouldering',
    isLeadOnly
      ? 'Train quick, snappy finger power and dynamic crux latching'
      : 'Train quick, snappy finger power and dynamic board moves',
    blocks,
    [safetyNote],
  );
}

export function buildBoulderLimitSession(ctx: SessionBuildContext): PlannedSession {
  const blocks: SessionBlock[] = [
    buildWarmupBlock(`${ctx.idPrefix}-wu`, 18, ['medernach_2016']),
    {
      id: `${ctx.idPrefix}-limit`,
      name: 'Hard Project Bouldering',
      category: 'bouldering',
      durationMin: scaleDuration(45, ctx.volumeMultiplier, 20),
      sets: scaleSets(4, ctx.volumeMultiplier),
      reps: 3,
      workSec: 30,
      restSec: 180,
      gripType: 'half_crimp',
      targetRpe: scaleRpe(8.5, ctx.intensityMultiplier),
      instructions:
        'Pick 3–4 boulders right at or just above your limit (2–5 hard moves). Rest 3 minutes between real tries, and stop before your form gets sloppy.',
      studyIds: ['stien_2019', 'stien_2021_lead_boulder', 'medernach_2016'],
    },
    {
      id: `${ctx.idPrefix}-tech`,
      name: 'Footwork & Body-Tension Drills',
      category: 'technical',
      durationMin: scaleDuration(15, ctx.volumeMultiplier, 10),
      sets: 2,
      reps: 4,
      workSec: 25,
      restSec: 90,
      gripType: 'sloper',
      targetRpe: 6.5,
      instructions:
        'Practice quiet feet, heel hooks, and toe hooks on easier boulders so your movement stays super clean.',
      studyIds: ['winkler_2022', 'draper_2015'],
    },
    buildCooldownBlock(`${ctx.idPrefix}-cd`, 10),
  ];

  return finalizeSession(
    ctx,
    'boulder',
    'Hard Project Bouldering & Body Tension',
    'Try your hardest moves with full rest and sharp technique',
    blocks,
  );
}

export function buildBoulderVolumeSession(ctx: SessionBuildContext): PlannedSession {
  const blocks: SessionBlock[] = [
    buildWarmupBlock(`${ctx.idPrefix}-wu`, 15),
    {
      id: `${ctx.idPrefix}-flash`,
      name: 'Flash & Onsight Boulder Circuit',
      category: 'bouldering',
      durationMin: scaleDuration(45, ctx.volumeMultiplier, 20),
      sets: scaleSets(3, ctx.volumeMultiplier),
      reps: 4,
      workSec: 35,
      restSec: 90,
      gripType: 'open_hand',
      targetRpe: scaleRpe(7.0, ctx.intensityMultiplier),
      instructions:
        'Climb 10–12 different boulders around your flash level. Spend 60 seconds reading each climb from the ground first, then aim to send it cleanly on try one.',
      studyIds: ['medernach_2016', 'winkler_2022', 'draper_2015'],
    },
    buildCooldownBlock(`${ctx.idPrefix}-cd`, 10),
  ];

  return finalizeSession(
    ctx,
    'boulder',
    'Flash-Style Bouldering & Movement Variety',
    'Climb lots of different styles cleanly on your first try',
    blocks,
  );
}

export function buildBoulderPowerEnduranceSession(ctx: SessionBuildContext): PlannedSession {
  const blocks: SessionBlock[] = [
    buildWarmupBlock(`${ctx.idPrefix}-wu`, 15, ['medernach_2016']),
    {
      id: `${ctx.idPrefix}-boulder-4x4`,
      name: 'Boulder 4×4 Power-Endurance & Density Circuits',
      category: 'bouldering',
      durationMin: scaleDuration(35, ctx.volumeMultiplier, 20),
      sets: scaleSets(4, ctx.volumeMultiplier),
      reps: 4,
      workSec: 35,
      restSec: 180,
      gripType: 'half_crimp',
      targetRpe: scaleRpe(8.0, ctx.intensityMultiplier),
      instructions:
        'Pick 4 boulders ~2 grades below your max and climb them back-to-back with minimal rest, then rest 3–4 minutes between sets. Stay crisp and efficient as pump builds.',
      studyIds: ['medernach_2016', 'giles_2019', 'giles_2021', 'macleod_2007'],
    },
    buildCooldownBlock(`${ctx.idPrefix}-cd`, 10),
  ];

  return finalizeSession(
    ctx,
    'boulder',
    'Boulder 4×4 Power-Endurance & Density',
    'Build anaerobic boulder capacity and fast recovery between hard efforts',
    blocks,
  );
}

export function buildLeadOnsightVolumeSession(ctx: SessionBuildContext): PlannedSession {
  const blocks: SessionBlock[] = [
    buildWarmupBlock(`${ctx.idPrefix}-wu`, 15, ['fryer_2015']),
    {
      id: `${ctx.idPrefix}-lead-onsight`,
      name: 'Onsight Lead Volume & Route-Reading Pyramid',
      category: 'lead_climbing',
      durationMin: scaleDuration(45, ctx.volumeMultiplier, 20),
      sets: scaleSets(4, ctx.volumeMultiplier),
      reps: 1,
      workSec: 300,
      restSec: 360,
      gripType: 'open_hand',
      targetRpe: scaleRpe(7.0, ctx.intensityMultiplier),
      instructions:
        'Climb 4 unfamiliar lead routes around your onsight grade. Spend 3–5 minutes reading sequences, clipping stances, and shake-out rests from the ground before tying in.',
      studyIds: ['winkler_2022', 'fryer_2015', 'balas_2021', 'draper_2015'],
    },
    buildCooldownBlock(`${ctx.idPrefix}-cd`, 10),
  ];

  return finalizeSession(
    ctx,
    'lead',
    'Onsight Lead Volume & Pacing Efficiency',
    'Sharpen route reading, relaxed clipping, and first-go execution',
    blocks,
  );
}

export function buildLeadCruxPowerSession(ctx: SessionBuildContext): PlannedSession {
  const blocks: SessionBlock[] = [
    buildWarmupBlock(`${ctx.idPrefix}-wu`, 18, ['winkler_2022']),
    {
      id: `${ctx.idPrefix}-lead-crux`,
      name: 'Lead Redpoint Crux Sequence Links',
      category: 'lead_climbing',
      durationMin: scaleDuration(40, ctx.volumeMultiplier, 20),
      sets: scaleSets(4, ctx.volumeMultiplier),
      reps: 2,
      workSec: 45,
      restSec: 240,
      gripType: 'half_crimp',
      targetRpe: scaleRpe(8.5, ctx.intensityMultiplier),
      instructions:
        'Work 6–10 move crux sections on your target lead routes (or linked high-intensity route sequences). Rest 4 minutes between real tries so recruitment stays crisp.',
      studyIds: ['stien_2021_lead_boulder', 'winkler_2022', 'fryer_2016'],
    },
    buildCooldownBlock(`${ctx.idPrefix}-cd`, 10),
  ];

  return finalizeSession(
    ctx,
    'lead',
    'Lead Crux Sequencing & High-Intensity Links',
    'Build crux-specific power and clean execution for redpoint breakthroughs',
    blocks,
  );
}

export function buildLeadCapacitySession(ctx: SessionBuildContext): PlannedSession {
  const blocks: SessionBlock[] = [
    buildWarmupBlock(`${ctx.idPrefix}-wu`, 15, ['fryer_2015']),
    {
      id: `${ctx.idPrefix}-arc`,
      name: 'Continuous Easy Lead / Traversing',
      category: 'lead_climbing',
      durationMin: scaleDuration(40, ctx.volumeMultiplier, 20),
      sets: scaleSets(3, ctx.volumeMultiplier),
      reps: 1,
      workSec: 600,
      restSec: 300,
      gripType: 'open_hand',
      targetRpe: scaleRpe(6.0, ctx.intensityMultiplier),
      instructions:
        'Do 3 × 10 minutes of easy, steady climbing or traversing—keep the pump light (5–6/10 effort). Shake out your arms on good holds to help your forearms recover while climbing.',
      studyIds: ['fryer_2015', 'fryer_2016', 'balas_2016', 'stien_2021_lead_boulder'],
    },
    {
      id: `${ctx.idPrefix}-clipping`,
      name: 'Smooth Clipping & Rest-Spot Breathing',
      category: 'technical',
      durationMin: 15,
      sets: 2,
      reps: 2,
      workSec: 180,
      restSec: 120,
      gripType: 'open_hand',
      targetRpe: 5.5,
      instructions:
        'Climb moderate lead routes and practice finding relaxed clipping stances and taking slow, steady breaths every 3rd bolt.',
      studyIds: ['winkler_2022', 'balas_2021'],
    },
    buildCooldownBlock(`${ctx.idPrefix}-cd`, 10),
  ];

  return finalizeSession(
    ctx,
    'lead',
    'Easy Continuous Climbing (Aerobic Endurance)',
    'Climb relaxed without getting pumped and practice shaking out',
    blocks,
  );
}

export function buildLeadAnaerobicSession(ctx: SessionBuildContext): PlannedSession {
  const blocks: SessionBlock[] = [
    buildWarmupBlock(`${ctx.idPrefix}-wu`, 15, ['giles_2021']),
    {
      id: `${ctx.idPrefix}-pe`,
      name: 'Route 4×4 Power-Endurance Intervals',
      category: 'endurance',
      durationMin: scaleDuration(40, ctx.volumeMultiplier, 20),
      sets: scaleSets(4, ctx.volumeMultiplier),
      reps: 1,
      workSec: 240,
      restSec: 240,
      gripType: 'half_crimp',
      targetRpe: scaleRpe(8.5, ctx.intensityMultiplier),
      instructions:
        'Climb 4-minute continuous routes (or linked 25–30 move circuits) at ~85–90% of your max effort, then rest 4 minutes between rounds so you can keep pushing hard.',
      studyIds: ['giles_2019', 'giles_2021', 'winkler_2022', 'macleod_2007'],
    },
    buildCooldownBlock(`${ctx.idPrefix}-cd`, 10),
  ];

  return finalizeSession(
    ctx,
    'lead',
    'Hard Route Endurance (4×4 Intervals)',
    'Build power-endurance to push through pumped crux sections',
    blocks,
  );
}

export function buildIntermittentCfSession(ctx: SessionBuildContext): PlannedSession {
  const blocks: SessionBlock[] = [
    buildWarmupBlock(`${ctx.idPrefix}-wu`, 15, ['giles_2021']),
    {
      id: `${ctx.idPrefix}-cf-repeaters`,
      name: '7s On / 3s Off Repeater Hangs (20 mm Edge)',
      category: 'endurance',
      durationMin: scaleDuration(25, ctx.volumeMultiplier, 15),
      sets: scaleSets(4, ctx.volumeMultiplier),
      reps: 8,
      workSec: 7,
      restSec: 3,
      intensityPctMvc: Math.min(75, Math.round(65 * ctx.intensityMultiplier)),
      edgeMm: 20,
      gripType: 'half_crimp',
      targetRpe: scaleRpe(7.5, ctx.intensityMultiplier),
      instructions:
        'Do 4 sets of 8 reps: hang for 7 seconds on a 20mm edge at ~60–70% effort, then shake out for 3 seconds. Rest 3 minutes between sets.',
      studyIds: ['giles_2021', 'balas_2016', 'macleod_2007'],
    },
    buildCooldownBlock(`${ctx.idPrefix}-cd`, 10),
  ];

  return finalizeSession(
    ctx,
    'strength',
    '7s On / 3s Off Forearm Endurance Repeaters',
    'Help your forearms recover faster between hard moves',
    blocks,
  );
}

export function buildMobilityAntagonistSession(ctx: SessionBuildContext): PlannedSession {
  const blocks: SessionBlock[] = [
    {
      id: `${ctx.idPrefix}-mob`,
      name: 'Shoulder, Back & Hip Mobility',
      category: 'mobility',
      durationMin: scaleDuration(25, ctx.volumeMultiplier, 20),
      sets: 3,
      reps: 8,
      workSec: 45,
      restSec: 30,
      targetRpe: 3.5,
      instructions:
        'Move through 90/90 hip switches, frog stretches, wall slides for your shoulders, and gentle wrist stretches.',
      studyIds: ['schoffl_2020', 'elliott_sale_2021'],
    },
    {
      id: `${ctx.idPrefix}-antag`,
      name: 'Push & Core Balance Circuit',
      category: 'conditioning',
      durationMin: 20,
      sets: 3,
      reps: 10,
      workSec: 40,
      restSec: 45,
      targetRpe: 4.5,
      instructions:
        'Do shoulder external rotations, push-ups or dips, reverse wrist curls, and hollow-body holds. Grab a good snack or meal after to refuel!',
      studyIds: ['schoffl_2020', 'mountjoy_2023'],
    },
  ];

  return finalizeSession(
    ctx,
    'recovery',
    'Mobility, Shoulder Balance & Recovery',
    'Keep your joints healthy, muscles balanced, and body fueled',
    blocks,
  );
}

export function buildIfscBoulderSimSession(ctx: SessionBuildContext): PlannedSession {
  const blocks: SessionBlock[] = [
    buildWarmupBlock(`${ctx.idPrefix}-wu`, 20, ['medernach_2016']),
    {
      id: `${ctx.idPrefix}-ifsc-boulder`,
      name: 'IFSC 4-Boulder Comp Rotation',
      category: 'bouldering',
      durationMin: 40,
      sets: 4,
      reps: 1,
      workSec: 300,
      restSec: 300,
      gripType: 'half_crimp',
      targetRpe: 8.5,
      instructions:
        'Try 4 unseen comp-style boulders for 5 minutes each with 5 minutes rest between problems. Aim to reach the Zone in 1–2 tries and Top in 3 tries or less.',
      studyIds: ['medernach_2016', 'winkler_2022', 'mujika_padilla_2003'],
    },
    buildCooldownBlock(`${ctx.idPrefix}-cd`, 10),
  ];

  return finalizeSession(
    ctx,
    'competition',
    'IFSC Comp Practice: 4 Boulders (5 Min On / 5 Min Off)',
    'Practice comp pacing, reading fast, and sending in fewer tries',
    blocks,
  );
}

export function buildIfscLeadSimSession(ctx: SessionBuildContext): PlannedSession {
  const blocks: SessionBlock[] = [
    buildWarmupBlock(`${ctx.idPrefix}-wu`, 20, ['winkler_2022']),
    {
      id: `${ctx.idPrefix}-ifsc-lead`,
      name: 'IFSC 6-Min Route Read + Onsight Lead',
      category: 'lead_climbing',
      durationMin: 35,
      sets: 2,
      reps: 1,
      workSec: 360,
      restSec: 900,
      gripType: 'half_crimp',
      targetRpe: 8.5,
      instructions:
        'Spend 6 minutes reading the route from the ground to plan clips and rests, then take one 6-minute max attempt to climb as high as you can. Rest 15 minutes before route two.',
      studyIds: ['winkler_2022', 'fryer_2016', 'mujika_padilla_2003'],
    },
    buildCooldownBlock(`${ctx.idPrefix}-cd`, 10),
  ];

  return finalizeSession(
    ctx,
    'competition',
    'IFSC Comp Practice: 6-Min Route Read & Lead Climb',
    'Practice 6-minute route reading, smart pacing, and fighting for highpoint',
    blocks,
  );
}

export function buildTuneUpCompSession(ctx: SessionBuildContext, discipline: Discipline): PlannedSession {
  const blocks: SessionBlock[] = [
    buildWarmupBlock(`${ctx.idPrefix}-wu`, 20, ['winkler_2022']),
    {
      id: `${ctx.idPrefix}-tuneup`,
      name: `Practice Tune-Up Comp (${discipline.toUpperCase()})`,
      category: discipline === 'lead' ? 'lead_climbing' : 'bouldering',
      durationMin: 60,
      sets: 1,
      reps: 4,
      workSec: 300,
      restSec: 300,
      gripType: 'half_crimp',
      targetRpe: 8.5,
      instructions:
        'Run through your full comp warm-up, isolation routine, and pacing strategy just like a real event. Afterward, jot down what worked and what to tweak.',
      studyIds: ['winkler_2022', 'medernach_2016', 'banister_1975'],
    },
    buildCooldownBlock(`${ctx.idPrefix}-cd`, 10),
  ];

  return finalizeSession(
    ctx,
    'competition',
    'Practice Tune-Up Competition',
    'Rehearse your comp warm-up, nerves, and game plan before the main event',
    blocks,
  );
}

export function buildTaperSharpenerSession(ctx: SessionBuildContext, discipline: Discipline): PlannedSession {
  const blocks: SessionBlock[] = [
    buildWarmupBlock(`${ctx.idPrefix}-wu`, 15, ['mujika_padilla_2003']),
    {
      id: `${ctx.idPrefix}-sharpener`,
      name: 'Short & Crisp Quality Climbing',
      category: discipline === 'lead' ? 'lead_climbing' : 'bouldering',
      durationMin: 25,
      sets: 3,
      reps: 2,
      workSec: 25,
      restSec: 180,
      gripType: 'half_crimp',
      targetRpe: 7.5,
      instructions:
        discipline === 'boulder'
          ? 'Cut your total climbing in half today—just do 2–3 snappy boulder problems with a full 3–4 minutes rest so you feel sharp, not tired.'
          : discipline === 'lead'
            ? 'Cut your total climbing in half today—just climb 2 short lead crux sequences with a full 3–4 minutes rest so you feel sharp, not tired.'
            : 'Cut your total climbing in half today—just do 2–3 snappy boulder problems or 2 short crux sequences with a full 3–4 minutes rest so you feel sharp, not tired.',
      studyIds: ['mujika_padilla_2003', 'banister_1975', 'levernier_2019'],
    },
    buildCooldownBlock(`${ctx.idPrefix}-cd`, 10),
  ];

  return finalizeSession(
    ctx,
    discipline === 'lead' ? 'lead' : 'boulder',
    'Pre-Goal Sharpener (Short & Snappy)',
    'Shake off tiredness while keeping your climbing crisp and confident',
    blocks,
  );
}
