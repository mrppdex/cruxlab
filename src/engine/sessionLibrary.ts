import type {
  AthleteProfile,
  ClimbingBoardType,
  Discipline,
  PhaseType,
  PlannedSession,
  SessionBlock,
} from '../types/climbing';
import { ircraToGradeLabel } from './grades';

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
  preferredBoard?: 'auto' | ClimbingBoardType;
  kilterAngleDeg?: number;
  boardSlotRole?: 'primary' | 'secondary' | 'endurance';
}

export interface BoardPrescription {
  boardType: ClimbingBoardType;
  boardLabel: string;
  boardAngleDeg?: number;
  boardAngleFixed: boolean;
  angleLabel: string;
  targetGradeRange: string;
}

function clampIrcraBound(n: number): number {
  return Math.max(10, Math.min(31, Math.round(n)));
}

function formatBoardGradeRange(minIrcra: number, maxIrcra: number): string {
  const lo = clampIrcraBound(minIrcra);
  const hi = Math.max(lo, clampIrcraBound(maxIrcra));
  const fontLo = ircraToGradeLabel(lo, 'font');
  const fontHi = ircraToGradeLabel(hi, 'font');
  const vLo = ircraToGradeLabel(lo, 'v_scale');
  const vHi = ircraToGradeLabel(hi, 'v_scale');
  const fontPart = fontLo === fontHi ? fontLo : `${fontLo}–${fontHi}`;
  const vPart = vLo === vHi ? vLo : `${vLo}–${vHi}`;
  return `${fontPart} (${vPart})`;
}

export function formatBoardBadge(
  boardType?: ClimbingBoardType,
  boardAngleDeg?: number,
  boardAngleFixed?: boolean,
): string {
  if (!boardType) return '';
  if (boardType === 'kilterboard') {
    return boardAngleDeg !== undefined ? `Kilterboard · ${boardAngleDeg}°` : 'Kilterboard';
  }
  if (boardType === 'moonboard') {
    return `MoonBoard · ${boardAngleDeg ?? 40}°${boardAngleFixed ? ' Fixed' : ''}`;
  }
  return 'Spray Wall';
}

export function resolveBoardPrescription(
  ctx: SessionBuildContext,
  intent: 'limit' | 'power' | 'volume' | 'power_endurance',
): BoardPrescription {
  const access = new Set(ctx.athlete?.equipmentAccess ?? []);
  const hasKilter = access.has('kilter_board');
  const hasMoon = access.has('moonboard');
  const hasSpray = access.has('spray_wall');
  const maxIrcra = ctx.athlete?.currentBoulderIrcra ?? 19;
  const flashIrcra = ctx.athlete?.flashBoulderIrcra ?? Math.max(10, maxIrcra - 3);
  const isYouth = ctx.isYouth ?? (ctx.athlete ? ctx.athlete.age < 19 : false);
  const role = ctx.boardSlotRole ?? 'primary';

  let boardType: ClimbingBoardType = 'kilterboard';
  if (
    ctx.preferredBoard === 'kilterboard' ||
    ctx.preferredBoard === 'moonboard' ||
    ctx.preferredBoard === 'spraywall'
  ) {
    boardType = ctx.preferredBoard;
  } else if (role === 'endurance') {
    boardType = hasSpray ? 'spraywall' : hasKilter ? 'kilterboard' : hasMoon ? 'moonboard' : 'kilterboard';
  } else if (role === 'secondary') {
    if (hasMoon && maxIrcra >= 15) {
      boardType = 'moonboard';
    } else if (hasKilter) {
      boardType = 'kilterboard';
    } else if (hasSpray) {
      boardType = 'spraywall';
    }
  } else {
    // Primary slot: Kilterboard is preferred whenever available or as default
    boardType = hasKilter ? 'kilterboard' : hasSpray ? 'spraywall' : hasMoon ? 'moonboard' : 'kilterboard';
  }

  let boardAngleDeg: number | undefined;
  let boardAngleFixed = false;

  if (boardType === 'moonboard') {
    boardAngleDeg = 40;
    boardAngleFixed = true;
  } else if (boardType === 'kilterboard') {
    const explicit = ctx.kilterAngleDeg;
    if (typeof explicit === 'number' && Number.isFinite(explicit)) {
      boardAngleDeg = Math.max(10, Math.min(60, Math.round(explicit / 5) * 5));
    } else {
      let baseAngle = 35;
      if (maxIrcra <= 14) baseAngle = 20;
      else if (maxIrcra <= 16) baseAngle = 30;
      else if (maxIrcra <= 19) baseAngle = 35;
      else if (maxIrcra <= 22) baseAngle = 40;
      else if (maxIrcra <= 25) baseAngle = 45;
      else baseAngle = 50;

      const offset =
        intent === 'volume'
          ? -5
          : intent === 'power_endurance'
            ? 0
            : isYouth || ctx.volumeMultiplier < 0.75
              ? 0
              : 5;
      boardAngleDeg = Math.max(15, Math.min(60, baseAngle + offset));
    }
  }

  let minGrade = maxIrcra - 1;
  let maxGrade = maxIrcra + 1;
  if (intent === 'power') {
    minGrade = maxIrcra - 2;
    maxGrade = maxIrcra;
  } else if (intent === 'volume') {
    minGrade = Math.max(10, flashIrcra - 2);
    maxGrade = flashIrcra;
  } else if (intent === 'power_endurance') {
    minGrade = Math.max(10, maxIrcra - 3);
    maxGrade = Math.max(11, maxIrcra - 2);
  }

  if (boardType === 'moonboard') {
    minGrade = Math.max(16, minGrade);
    maxGrade = Math.max(minGrade + 1, maxGrade);
  }

  const boardLabel =
    boardType === 'kilterboard'
      ? 'Kilterboard'
      : boardType === 'moonboard'
        ? 'MoonBoard'
        : 'Spray Wall';
  const angleLabel =
    boardType === 'kilterboard'
      ? `${boardAngleDeg}°`
      : boardType === 'moonboard'
        ? '40° Fixed'
        : 'Custom Wall Angle';

  return {
    boardType,
    boardLabel,
    boardAngleDeg,
    boardAngleFixed,
    angleLabel,
    targetGradeRange: formatBoardGradeRange(minGrade, maxGrade),
  };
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
  boardMeta?: Pick<PlannedSession, 'boardType' | 'boardAngleDeg' | 'boardAngleFixed' | 'targetGradeRange'>,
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
    ...(boardMeta?.boardType ? { boardType: boardMeta.boardType } : {}),
    ...(boardMeta?.boardAngleDeg !== undefined ? { boardAngleDeg: boardMeta.boardAngleDeg } : {}),
    ...(boardMeta?.boardAngleFixed !== undefined ? { boardAngleFixed: boardMeta.boardAngleFixed } : {}),
    ...(boardMeta?.targetGradeRange ? { targetGradeRange: boardMeta.targetGradeRange } : {}),
    completed: false,
  };
}

function buildWarmupBlock(id: string, durationMin = 15, studyIds: string[] = ['levernier_2019']): SessionBlock {
  return {
    id,
    name: 'Warm-Up: Shoulders, Hips & Progressive Easy Climbing',
    category: 'warmup',
    durationMin,
    sets: 1,
    reps: 1,
    workSec: durationMin * 60,
    restSec: 0,
    gripType: 'open_hand',
    targetRpe: 4,
    instructions:
      'Mobilize shoulders and hips, climb 3–4 easy jug traverses to raise blood flow, then climb 3–4 progressive warm-up problems or easy board moves starting open-handed before trying hard crimps.',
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

export function buildBoardLimitSession(ctx: SessionBuildContext): PlannedSession {
  const board = resolveBoardPrescription(ctx, 'limit');
  const boardBadge = formatBoardBadge(board.boardType, board.boardAngleDeg, board.boardAngleFixed);

  const blocks: SessionBlock[] = [
    buildWarmupBlock(`${ctx.idPrefix}-wu`, 18, ['medernach_2016', 'levernier_2019']),
    {
      id: `${ctx.idPrefix}-board-limit`,
      name: `${boardBadge} Limit Bouldering (${board.targetGradeRange})`,
      category: 'bouldering',
      durationMin: scaleDuration(45, ctx.volumeMultiplier, 20),
      sets: scaleSets(4, ctx.volumeMultiplier),
      reps: 3,
      workSec: 30,
      restSec: 180,
      gripType: 'half_crimp',
      boardType: board.boardType,
      boardAngleDeg: board.boardAngleDeg,
      boardAngleFixed: board.boardAngleFixed,
      targetGradeRange: board.targetGradeRange,
      targetRpe: scaleRpe(8.5, ctx.intensityMultiplier),
      instructions:
        board.boardType === 'kilterboard'
          ? `Set the Kilterboard to ${board.boardAngleDeg}° and project 3–4 hard problems in the ${board.targetGradeRange} range (3–6 hard moves). Rest 3 minutes between quality burns.`
          : board.boardType === 'moonboard'
            ? `On the fixed 40° MoonBoard, project 3–4 benchmark problems in the ${board.targetGradeRange} range. Rest 3 minutes between burns and keep form crisp.`
            : `On the Spray Wall, pick 3–4 limit 3–6 move sequences in the ${board.targetGradeRange} range. Rest 3 minutes between tries.`,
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
      gripType: 'open_hand',
      targetRpe: 6.0,
      instructions:
        'Practice quiet feet, heel hooks, and toe-in body tension on submax problems so movement stays precise.',
      studyIds: ['winkler_2022', 'draper_2015'],
    },
    buildCooldownBlock(`${ctx.idPrefix}-cd`, 10),
  ];

  return finalizeSession(
    ctx,
    'boulder',
    `${boardBadge} Limit Bouldering`,
    `High-recruitment limit problems (${board.targetGradeRange}) with full rest`,
    blocks,
    ['Give your fingers at least 48 hours of recovery before your next limit board session.'],
    board,
  );
}

export function buildBoardPowerSession(ctx: SessionBuildContext): PlannedSession {
  const isYouth = ctx.isYouth ?? (ctx.athlete ? ctx.athlete.age < 19 : false);
  const board = resolveBoardPrescription(ctx, 'power');
  const boardBadge = formatBoardBadge(board.boardType, board.boardAngleDeg, board.boardAngleFixed);

  const blocks: SessionBlock[] = [
    buildWarmupBlock(`${ctx.idPrefix}-wu`, 15, ['levernier_2019']),
    {
      id: `${ctx.idPrefix}-board-power`,
      name: `${boardBadge} Feet-On Explosive Moves (${board.targetGradeRange})`,
      category: 'power_rfd',
      durationMin: scaleDuration(40, ctx.volumeMultiplier, 20),
      sets: scaleSets(5, ctx.volumeMultiplier),
      reps: 2,
      workSec: 20,
      restSec: 150,
      gripType: 'open_hand',
      boardType: board.boardType,
      boardAngleDeg: board.boardAngleDeg,
      boardAngleFixed: board.boardAngleFixed,
      targetGradeRange: board.targetGradeRange,
      targetRpe: scaleRpe(8.5, ctx.intensityMultiplier),
      instructions:
        board.boardType === 'kilterboard'
          ? `Set the Kilterboard to ${board.boardAngleDeg}° and perform dynamic deadpoints and fast, accurate latches on ${board.targetGradeRange} boulders while keeping feet engaged.`
          : board.boardType === 'moonboard'
            ? `On the fixed 40° MoonBoard, climb snappy dynamic problems (${board.targetGradeRange}) focusing on explosive hip drive and fast hand latching with feet on.`
            : `On the Spray Wall, link 2–4 explosive feet-on deadpoints and dynamic catches (${board.targetGradeRange}) with 2.5 minutes rest.`,
      studyIds: ['stien_2021_rfd', 'levernier_2019', 'schoffl_2022_ajsm'],
    },
    buildCooldownBlock(`${ctx.idPrefix}-cd`, 10),
  ];

  const safetyNote = isYouth
    ? 'We use feet-on explosive board bouldering instead of campus jumps to keep growing joints and fingers safe.'
    : 'Feet-on explosive board moves build rapid recruitment while minimizing shock load on finger pulleys and elbow tendons.';

  return finalizeSession(
    ctx,
    'boulder',
    `${boardBadge} Explosive Power`,
    `Train snappy recruitment and dynamic latching (${board.targetGradeRange})`,
    blocks,
    [safetyNote],
    board,
  );
}

export function buildBoardVolumeSession(ctx: SessionBuildContext): PlannedSession {
  const board = resolveBoardPrescription(ctx, 'volume');
  const boardBadge = formatBoardBadge(board.boardType, board.boardAngleDeg, board.boardAngleFixed);

  const blocks: SessionBlock[] = [
    buildWarmupBlock(`${ctx.idPrefix}-wu`, 15),
    {
      id: `${ctx.idPrefix}-board-flash`,
      name: `${boardBadge} Flash & Mileage Circuit (${board.targetGradeRange})`,
      category: 'bouldering',
      durationMin: scaleDuration(40, ctx.volumeMultiplier, 20),
      sets: scaleSets(3, ctx.volumeMultiplier),
      reps: 4,
      workSec: 35,
      restSec: 90,
      gripType: 'open_hand',
      boardType: board.boardType,
      boardAngleDeg: board.boardAngleDeg,
      boardAngleFixed: board.boardAngleFixed,
      targetGradeRange: board.targetGradeRange,
      targetRpe: scaleRpe(6.5, ctx.intensityMultiplier),
      instructions:
        board.boardType === 'kilterboard'
          ? `Set the Kilterboard to ${board.boardAngleDeg}° and climb 10–12 flash-level boulders (${board.targetGradeRange}) with clean, controlled feet and 90s rest.`
          : board.boardType === 'moonboard'
            ? `On the fixed 40° MoonBoard, climb 8–10 submaximal problems (${board.targetGradeRange}) prioritizing first-try precision.`
            : `On the Spray Wall, link 10–12 submax 5–7 move boulders (${board.targetGradeRange}) focusing on smooth pacing and open-hand efficiency.`,
      studyIds: ['medernach_2016', 'winkler_2022', 'draper_2015'],
    },
    buildCooldownBlock(`${ctx.idPrefix}-cd`, 10),
  ];

  return finalizeSession(
    ctx,
    'boulder',
    `${boardBadge} Flash Volume`,
    `Build movement mileage and first-try efficiency (${board.targetGradeRange})`,
    blocks,
    [],
    board,
  );
}

export function buildLeadDynamicCruxSession(ctx: SessionBuildContext): PlannedSession {
  const isYouth = ctx.isYouth ?? (ctx.athlete ? ctx.athlete.age < 19 : false);
  const blocks: SessionBlock[] = [
    buildWarmupBlock(`${ctx.idPrefix}-wu`, 15, ['levernier_2019']),
    {
      id: `${ctx.idPrefix}-lead-dyn-crux`,
      name: 'Feet-On Explosive Lead Crux Recruitment',
      category: 'lead_climbing',
      durationMin: scaleDuration(40, ctx.volumeMultiplier, 20),
      sets: scaleSets(4, ctx.volumeMultiplier),
      reps: 2,
      workSec: 35,
      restSec: 180,
      gripType: 'open_hand',
      targetRpe: scaleRpe(8.5, ctx.intensityMultiplier),
      instructions:
        'Practice crisp dynamic deadpoints and fast latching through steep lead crux sequences (6–8 moves) while keeping feet engaged and resting 3 minutes between efforts.',
      studyIds: ['stien_2021_rfd', 'levernier_2021', 'winkler_2022'],
    },
    buildCooldownBlock(`${ctx.idPrefix}-cd`, 10),
  ];

  const safetyNote = isYouth
    ? 'Feet-on crux recruitment keeps dynamic lead power safe for growing joints and fingers.'
    : 'Feet-on crux recruitment builds rapid latching power while protecting finger pulleys and elbow tendons.';

  return finalizeSession(
    ctx,
    'lead',
    'Explosive Lead Crux Power',
    'Train fast crux latching and dynamic movement on steep lead terrain',
    blocks,
    [safetyNote],
  );
}

export function buildBoulderLimitSession(ctx: SessionBuildContext): PlannedSession {
  const maxIrcra = ctx.athlete?.currentBoulderIrcra ?? 19;
  const targetGradeRange = formatBoardGradeRange(maxIrcra - 1, maxIrcra + 1);
  const blocks: SessionBlock[] = [
    buildWarmupBlock(`${ctx.idPrefix}-wu`, 18, ['medernach_2016']),
    {
      id: `${ctx.idPrefix}-limit`,
      name: `Hard Project Bouldering (${targetGradeRange})`,
      category: 'bouldering',
      durationMin: scaleDuration(45, ctx.volumeMultiplier, 20),
      sets: scaleSets(4, ctx.volumeMultiplier),
      reps: 3,
      workSec: 30,
      restSec: 180,
      gripType: 'half_crimp',
      targetGradeRange,
      targetRpe: scaleRpe(8.5, ctx.intensityMultiplier),
      instructions:
        `Pick 3–4 gym boulders in the ${targetGradeRange} range (2–5 hard moves). Rest 3 minutes between real tries, and stop before your form gets sloppy.`,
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
    `Try your hardest gym moves (${targetGradeRange}) with full rest and sharp technique`,
    blocks,
    [],
    { targetGradeRange },
  );
}

export function buildBoulderVolumeSession(ctx: SessionBuildContext): PlannedSession {
  const maxIrcra = ctx.athlete?.currentBoulderIrcra ?? 19;
  const flashIrcra = ctx.athlete?.flashBoulderIrcra ?? Math.max(10, maxIrcra - 3);
  const targetGradeRange = formatBoardGradeRange(Math.max(10, flashIrcra - 2), flashIrcra);
  const blocks: SessionBlock[] = [
    buildWarmupBlock(`${ctx.idPrefix}-wu`, 15),
    {
      id: `${ctx.idPrefix}-flash`,
      name: `Flash & Onsight Boulder Circuit (${targetGradeRange})`,
      category: 'bouldering',
      durationMin: scaleDuration(45, ctx.volumeMultiplier, 20),
      sets: scaleSets(3, ctx.volumeMultiplier),
      reps: 4,
      workSec: 35,
      restSec: 90,
      gripType: 'open_hand',
      targetGradeRange,
      targetRpe: scaleRpe(6.5, ctx.intensityMultiplier),
      instructions:
        `Climb 10–12 different gym boulders around ${targetGradeRange}. Spend 60 seconds reading each climb from the ground first, then aim to send it cleanly on try one.`,
      studyIds: ['medernach_2016', 'winkler_2022', 'draper_2015'],
    },
    buildCooldownBlock(`${ctx.idPrefix}-cd`, 10),
  ];

  return finalizeSession(
    ctx,
    'boulder',
    'Flash-Style Bouldering & Movement Variety',
    `Climb lots of different styles cleanly on your first try (${targetGradeRange})`,
    blocks,
    [],
    { targetGradeRange },
  );
}

export function buildBoulderPowerEnduranceSession(ctx: SessionBuildContext): PlannedSession {
  const board = resolveBoardPrescription(ctx, 'power_endurance');
  const boardBadge = formatBoardBadge(board.boardType, board.boardAngleDeg, board.boardAngleFixed);
  const blocks: SessionBlock[] = [
    buildWarmupBlock(`${ctx.idPrefix}-wu`, 15, ['medernach_2016']),
    {
      id: `${ctx.idPrefix}-boulder-4x4`,
      name: `${boardBadge} 4×4 Power-Endurance & Density (${board.targetGradeRange})`,
      category: 'bouldering',
      durationMin: scaleDuration(35, ctx.volumeMultiplier, 20),
      sets: scaleSets(4, ctx.volumeMultiplier),
      reps: 4,
      workSec: 35,
      restSec: 180,
      gripType: 'half_crimp',
      boardType: board.boardType,
      boardAngleDeg: board.boardAngleDeg,
      boardAngleFixed: board.boardAngleFixed,
      targetGradeRange: board.targetGradeRange,
      targetRpe: scaleRpe(8.0, ctx.intensityMultiplier),
      instructions:
        board.boardType === 'kilterboard'
          ? `Set the Kilterboard to ${board.boardAngleDeg}° and pick 4 problems in the ${board.targetGradeRange} range. Climb them back-to-back with minimal rest, then rest 3–4 minutes between sets.`
          : board.boardType === 'moonboard'
            ? `On the fixed 40° MoonBoard, link 4 problems in the ${board.targetGradeRange} range back-to-back with minimal rest, then rest 3–4 minutes between sets.`
            : `On the Spray Wall, link 4 circuits in the ${board.targetGradeRange} range back-to-back with minimal rest, then rest 3–4 minutes between sets.`,
      studyIds: ['medernach_2016', 'giles_2019', 'giles_2021', 'macleod_2007'],
    },
    buildCooldownBlock(`${ctx.idPrefix}-cd`, 10),
  ];

  return finalizeSession(
    ctx,
    'boulder',
    `${boardBadge} 4×4 Power-Endurance & Density`,
    `Build anaerobic boulder capacity (${board.targetGradeRange}) and fast recovery between hard efforts`,
    blocks,
    [],
    board,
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
      targetRpe: scaleRpe(6.5, ctx.intensityMultiplier),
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
      id: `${ctx.idPrefix}-traverse`,
      name: 'Easy Open-Hand Movement & Recovery Traverse',
      category: 'technical',
      durationMin: 20,
      sets: 3,
      reps: 1,
      workSec: 240,
      restSec: 90,
      gripType: 'open_hand',
      targetRpe: 4.0,
      instructions:
        'Climb easy open-hand traverses focusing on quiet feet and relaxed breathing. (Dedicated fingerboard & strength sessions are scheduled in Fieldwork.)',
      studyIds: ['schoffl_2020', 'mountjoy_2023'],
    },
  ];

  return finalizeSession(
    ctx,
    'recovery',
    'Mobility, Easy Traverse & Active Recovery',
    'Keep your joints mobile, movement relaxed, and body fueled',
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
