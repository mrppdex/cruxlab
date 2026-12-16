import type {
  AthleteProfile,
  BanisterPoint,
  BenchmarkTest,
  DailyReadiness,
  Discipline,
  MacrocyclePhase,
  MicrocycleWeek,
  PeriodizationModel,
  PlannedSession,
  SafetyAssessment,
  TrainingGoal,
  TrainingPlan,
} from '../types/climbing';
import { computeBanisterForecast } from './loadModel';
import { computeGapAnalysis } from './profiler';
import { applySafetyGuardrailsToSession } from './safetyGuardrails';
import {
  buildBoardLimitSession,
  buildBoardPowerSession,
  buildBoardVolumeSession,
  buildBoulderLimitSession,
  buildBoulderPowerEnduranceSession,
  buildBoulderVolumeSession,
  buildIfscBoulderSimSession,
  buildIfscLeadSimSession,
  buildLeadAnaerobicSession,
  buildLeadCapacitySession,
  buildLeadCruxPowerSession,
  buildLeadDynamicCruxSession,
  buildLeadOnsightVolumeSession,
  buildMobilityAntagonistSession,
  buildTaperSharpenerSession,
  buildTuneUpCompSession,
  getDayLabel,
  type SessionBuildContext,
} from './sessionLibrary';

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Aligns an ISO calendar date (YYYY-MM-DD) backward to the Monday of its ISO week
 * so week.startDate always aligns with dayOfWeek: 0 ('Mon') .. 6 ('Sun').
 */
export function alignToMondayIso(isoDate: string): string {
  const clean = String(isoDate || '').slice(0, 10);
  const d = new Date(`${clean}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return clean;
  const mondayOffset = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - mondayOffset);
  return d.toISOString().slice(0, 10);
}

function diffDaysIso(startIso: string, endIso: string): number {
  const start = new Date(`${startIso.slice(0, 10)}T00:00:00Z`).getTime();
  const end = new Date(`${endIso.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.round((end - start) / 86_400_000);
}

/**
 * Selects the optimal periodization model (Block, Conjugate, or Linear)
 * based on goal type, discipline, weeks available, and athlete experience.
 */
export function selectPeriodizationModel(
  goal: TrainingGoal,
  athlete: AthleteProfile,
): { model: PeriodizationModel; rationale: string } {
  if (goal.preferredModel !== 'auto') {
    const rationaleMap: Record<PeriodizationModel, string> = {
      block:
        'Manual selection: Sequential Block Periodization concentrates max finger strength, RFD, and endurance into dedicated mesocycles for maximal adaptation.',
      conjugate:
        'Manual selection: Conjugate/Undulating Periodization trains finger strength, power, and climbing capacity concurrently each week.',
      linear:
        'Manual selection: Linear Peaking progressively shifts from higher-volume capacity to high-intensity specificity and pre-target taper.',
    };
    return {
      model: goal.preferredModel,
      rationale: rationaleMap[goal.preferredModel],
    };
  }

  if (goal.weeksAvailable >= 10 && (goal.discipline === 'combined' || goal.type === 'competition')) {
    return {
      model: 'block',
      rationale:
        `Auto-selected Block Periodization (${goal.weeksAvailable} weeks, ${goal.discipline}): ` +
        'Sequential mesocycles (Max Strength -> Power/RFD -> Strength-Endurance -> Taper) prevent interference between neural finger gains and aerobic forearm capacity (López-Rivera & González-Badillo 2019).',
    };
  }

  if (goal.weeksAvailable < 10 || athlete.yearsClimbing < 3) {
    return {
      model: 'linear',
      rationale:
        `Auto-selected Linear Peaking (${goal.weeksAvailable} weeks, ${athlete.yearsClimbing.toFixed(1)} yrs climbing): ` +
        'Clean progressive overload from base movement & aerobic capillarization into high-intensity crux specificity and an exponential 10–14 day taper.',
    };
  }

  return {
    model: 'conjugate',
    rationale:
      `Auto-selected Conjugate/Undulating Periodization (${goal.weeksAvailable} weeks, ${goal.discipline}): ` +
      'Maintains maximal finger MVC, early-phase RFD, and climbing-specific power simultaneously across each microcycle.',
  };
}

/**
 * Builds the macrocycle phase schedule spanning week 1..weeksCount,
 * always reserving the final 2 weeks (or 1 week for 4-week plans) for peaking_taper.
 */
function buildMacrocyclePhases(
  weeksCount: number,
  model: PeriodizationModel,
  goal: TrainingGoal,
): MacrocyclePhase[] {
  const taperWeeks = weeksCount >= 6 ? 2 : 1;
  const buildWeeks = weeksCount - taperWeeks;
  const phases: MacrocyclePhase[] = [];

  if (model === 'block') {
    const aaWeeks = buildWeeks >= 8 ? 2 : 1;
    const rem = buildWeeks - aaWeeks;
    const maxStrWeeks = Math.max(1, Math.round(rem * 0.35));
    const powerWeeks = Math.max(1, Math.round(rem * 0.3));
    const seWeeks = Math.max(1, rem - maxStrWeeks - powerWeeks);

    let cursor = 1;
    phases.push({
      id: 'phase-aa',
      name: 'Anatomical Adaptation & Base Capacity',
      phaseType: 'anatomical_adaptation',
      startWeek: cursor,
      endWeek: cursor + aaWeeks - 1,
      focus: 'Tendon tolerance, open-hand volume, and aerobic forearm capillarization',
      volumeMultiplier: 1.0,
      intensityMultiplier: 0.85,
    });
    cursor += aaWeeks;

    phases.push({
      id: 'phase-max',
      name: 'Limit Climbing & Max Recruitment',
      phaseType: 'max_strength',
      startWeek: cursor,
      endWeek: cursor + maxStrWeeks - 1,
      focus:
        goal.discipline === 'lead'
          ? 'Hard lead crux sequencing and high-intensity route links'
          : 'Limit Kilterboard / MoonBoard / gym bouldering at high recruitment',
      volumeMultiplier: 0.95,
      intensityMultiplier: 1.0,
    });
    cursor += maxStrWeeks;

    phases.push({
      id: 'phase-rfd',
      name: 'Explosive Power & Dynamic Crux Latching',
      phaseType: 'power_rfd',
      startWeek: cursor,
      endWeek: cursor + powerWeeks - 1,
      focus:
        goal.discipline === 'lead'
          ? 'Explosive feet-on lead crux recruitment and dynamic sequence linking'
          : 'Explosive board deadpoints (Kilterboard / MoonBoard) and limit bouldering',
      volumeMultiplier: 0.9,
      intensityMultiplier: 1.05,
    });
    cursor += powerWeeks;

    if (seWeeks > 0) {
      phases.push({
        id: 'phase-se',
        name: goal.type === 'competition' ? 'Specificity & IFSC Simulation' : 'Power-Endurance & Crux Specificity',
        phaseType: 'strength_endurance',
        startWeek: cursor,
        endWeek: cursor + seWeeks - 1,
        focus:
          goal.type === 'competition'
            ? 'IFSC round pacing, board/route power-endurance, and onsight execution'
            : goal.discipline === 'boulder'
              ? 'Board & spray-wall 4×4 power-endurance and limit project sending'
              : '4×4 route tolerance, anaerobic capacity, and redpoint project linking',
        volumeMultiplier: 1.0,
        intensityMultiplier: 1.0,
      });
      cursor += seWeeks;
    }

    phases.push({
      id: 'phase-taper',
      name: goal.type === 'competition' ? 'Exponential Taper & Competition Peak' : 'Exponential Taper & Send Peak',
      phaseType: 'peaking_taper',
      startWeek: cursor,
      endWeek: weeksCount,
      focus: '41–60% volume reduction with preserved intensity (Mujika & Padilla 2003)',
      volumeMultiplier: 0.55,
      intensityMultiplier: 0.98,
    });
  } else if (model === 'conjugate') {
    const baseWeeks = Math.max(1, Math.round(buildWeeks * 0.35));
    const peakBuildWeeks = buildWeeks - baseWeeks;
    let cursor = 1;

    phases.push({
      id: 'phase-conj-1',
      name: 'Conjugate Accumulation (Limit + Volume)',
      phaseType: 'max_strength',
      startWeek: cursor,
      endWeek: cursor + baseWeeks - 1,
      focus:
        goal.discipline === 'lead'
          ? 'Concurrent lead crux power, onsight route volume, and aerobic capacity'
          : 'Concurrent limit board bouldering, flash density, and movement variety',
      volumeMultiplier: 1.05,
      intensityMultiplier: 0.92,
    });
    cursor += baseWeeks;

    phases.push({
      id: 'phase-conj-2',
      name: 'Conjugate Intensification (Power + Crux Specificity)',
      phaseType: 'power_rfd',
      startWeek: cursor,
      endWeek: cursor + peakBuildWeeks - 1,
      focus:
        goal.discipline === 'lead'
          ? 'Concurrent explosive lead crux moves, 4×4 route tolerance, and onsight tactics'
          : 'Concurrent explosive board power, limit bouldering, and 4×4 boulder density',
      volumeMultiplier: 0.92,
      intensityMultiplier: 1.05,
    });
    cursor += peakBuildWeeks;

    phases.push({
      id: 'phase-taper',
      name: 'Exponential Taper & Peak',
      phaseType: 'peaking_taper',
      startWeek: cursor,
      endWeek: weeksCount,
      focus: 'Fatigue dissipation while preserving neural sharpness',
      volumeMultiplier: 0.55,
      intensityMultiplier: 0.98,
    });
  } else {
    // Linear
    const p1 = Math.max(1, Math.round(buildWeeks * 0.35));
    const p2 = Math.max(1, Math.round(buildWeeks * 0.35));
    const p3 = Math.max(0, buildWeeks - p1 - p2);
    let cursor = 1;

    phases.push({
      id: 'phase-lin-base',
      name: 'Base Volume & Movement Economy',
      phaseType: 'anatomical_adaptation',
      startWeek: cursor,
      endWeek: cursor + p1 - 1,
      focus: 'High-quality movement mileage and forearm aerobic foundation',
      volumeMultiplier: 1.1,
      intensityMultiplier: 0.85,
    });
    cursor += p1;

    phases.push({
      id: 'phase-lin-str',
      name: 'Progressive Strength & Power',
      phaseType: 'max_strength',
      startWeek: cursor,
      endWeek: cursor + p2 - 1,
      focus: 'Increasing edge intensity and crux movement difficulty',
      volumeMultiplier: 0.95,
      intensityMultiplier: 1.0,
    });
    cursor += p2;

    if (p3 > 0) {
      phases.push({
        id: 'phase-lin-spec',
        name: 'Goal Specificity & Peak Prep',
        phaseType: 'power_rfd',
        startWeek: cursor,
        endWeek: cursor + p3 - 1,
        focus: 'Project/competition simulation at target grade intensity',
        volumeMultiplier: 0.85,
        intensityMultiplier: 1.05,
      });
      cursor += p3;
    }

    phases.push({
      id: 'phase-taper',
      name: 'Exponential Taper & Peak',
      phaseType: 'peaking_taper',
      startWeek: cursor,
      endWeek: weeksCount,
      focus: 'Exponential volume drop (41–60%) for peak readiness on targetDate',
      volumeMultiplier: 0.55,
      intensityMultiplier: 0.98,
    });
  }

  return phases;
}

/**
 * Returns spaced day-of-week indices (0=Mon .. 6=Sun) to guarantee >=48h recovery
 * between high-intensity finger-loading sessions.
 */
export function getTrainingDaySlots(
  sessionsPerWeek: number,
  preferredTrainingDays?: number[],
): number[] {
  if (Array.isArray(preferredTrainingDays)) {
    const uniqueSorted = Array.from(
      new Set(
        preferredTrainingDays.filter(
          (d) => Number.isInteger(d) && d >= 0 && d <= 6,
        ),
      ),
    ).sort((a, b) => a - b);
    if (uniqueSorted.length >= 2 && uniqueSorted.length <= 6) {
      return uniqueSorted;
    }
  }

  const clamped = Math.max(2, Math.min(6, Math.round(sessionsPerWeek)));
  switch (clamped) {
    case 2:
      return [1, 4]; // Tue, Fri
    case 3:
      return [0, 2, 4]; // Mon, Wed, Fri
    case 4:
      return [0, 1, 3, 5]; // Mon, Tue(light/lead), Thu, Sat
    case 5:
      return [0, 1, 2, 4, 5]; // Mon, Tue, Wed(mobility/capacity), Fri, Sat
    default:
      return [0, 1, 2, 3, 4, 5];
  }
}

function selectSixDaySessionForSlot(
  slotIndex: number,
  ctx: SessionBuildContext,
  goal: TrainingGoal,
): PlannedSession {
  const disc: Discipline = goal.discipline;
  const compSimSession = () => {
    if (disc === 'lead') return buildIfscLeadSimSession(ctx);
    if (disc === 'boulder') return buildIfscBoulderSimSession(ctx);
    return ctx.dayOfWeek % 2 === 0
      ? buildIfscBoulderSimSession(ctx)
      : buildIfscLeadSimSession(ctx);
  };

  if (slotIndex === 2) {
    return buildMobilityAntagonistSession(ctx);
  }

  if (ctx.phaseType === 'anatomical_adaptation') {
    if (slotIndex === 0) {
      return disc === 'lead'
        ? buildLeadCapacitySession(ctx)
        : buildBoardVolumeSession({ ...ctx, boardSlotRole: 'primary' });
    }
    if (slotIndex === 1) {
      return disc === 'boulder'
        ? buildBoulderVolumeSession(ctx)
        : buildLeadCapacitySession(ctx);
    }
    if (slotIndex === 3) {
      return disc === 'lead'
        ? buildLeadOnsightVolumeSession(ctx)
        : buildBoardVolumeSession({ ...ctx, boardSlotRole: 'secondary' });
    }
    if (slotIndex === 4) {
      return disc === 'boulder'
        ? buildMobilityAntagonistSession(ctx)
        : buildLeadCapacitySession(ctx);
    }
    return disc === 'lead'
      ? buildLeadOnsightVolumeSession(ctx)
      : buildBoulderVolumeSession(ctx);
  }

  if (ctx.phaseType === 'max_strength') {
    if (slotIndex === 0) {
      return disc === 'lead'
        ? buildLeadCruxPowerSession(ctx)
        : buildBoardLimitSession({ ...ctx, boardSlotRole: 'primary' });
    }
    if (slotIndex === 1) {
      return disc === 'lead'
        ? buildLeadCapacitySession(ctx)
        : buildBoulderVolumeSession(ctx);
    }
    if (slotIndex === 3) {
      return disc === 'lead'
        ? buildLeadCruxPowerSession(ctx)
        : buildBoardLimitSession({ ...ctx, boardSlotRole: 'secondary' });
    }
    if (slotIndex === 4) {
      return disc === 'lead' || disc === 'combined'
        ? buildLeadCapacitySession(ctx)
        : buildBoulderVolumeSession(ctx);
    }
    return disc === 'lead'
      ? buildLeadAnaerobicSession(ctx)
      : buildBoulderLimitSession(ctx);
  }

  if (ctx.phaseType === 'power_rfd') {
    if (slotIndex === 0) {
      return disc === 'lead'
        ? buildLeadDynamicCruxSession(ctx)
        : buildBoardPowerSession({ ...ctx, boardSlotRole: 'primary' });
    }
    if (slotIndex === 1) {
      return disc === 'lead'
        ? buildLeadCapacitySession(ctx)
        : buildBoulderVolumeSession(ctx);
    }
    if (slotIndex === 3) {
      return disc === 'lead'
        ? buildLeadCruxPowerSession(ctx)
        : buildBoardLimitSession({ ...ctx, boardSlotRole: 'secondary' });
    }
    if (slotIndex === 4) {
      return disc === 'lead' || disc === 'combined'
        ? buildLeadCapacitySession(ctx)
        : buildBoulderVolumeSession(ctx);
    }
    if (goal.type === 'competition') return compSimSession();
    return disc === 'lead'
      ? buildLeadAnaerobicSession(ctx)
      : buildBoulderLimitSession(ctx);
  }

  // strength_endurance
  if (slotIndex === 0) {
    return disc === 'lead'
      ? buildLeadAnaerobicSession(ctx)
      : buildBoulderPowerEnduranceSession({ ...ctx, boardSlotRole: 'endurance' });
  }
  if (slotIndex === 1) {
    return disc === 'boulder'
      ? buildBoulderVolumeSession(ctx)
      : buildLeadCapacitySession(ctx);
  }
  if (slotIndex === 3) {
    return disc === 'boulder'
      ? buildBoardLimitSession({ ...ctx, boardSlotRole: 'secondary' })
      : buildLeadAnaerobicSession(ctx);
  }
  if (slotIndex === 4) {
    return disc === 'lead' || disc === 'combined'
      ? buildLeadCapacitySession(ctx)
      : buildBoardVolumeSession({ ...ctx, boardSlotRole: 'primary' });
  }
  if (goal.type === 'competition') return compSimSession();
  return disc === 'lead'
    ? buildLeadAnaerobicSession(ctx)
    : buildBoulderLimitSession(ctx);
}

function selectSessionForSlot(
  slotIndex: number,
  totalSlots: number,
  ctx: SessionBuildContext,
  goal: TrainingGoal,
  isTaper: boolean,
): PlannedSession {
  const disc: Discipline = goal.discipline;

  if (isTaper) {
    if (slotIndex === 0 || slotIndex === totalSlots - 1) {
      return buildTaperSharpenerSession(ctx, disc);
    }
    if (slotIndex === 1 && goal.type === 'competition') {
      return disc === 'lead' ? buildIfscLeadSimSession(ctx) : buildIfscBoulderSimSession(ctx);
    }
    return buildMobilityAntagonistSession(ctx);
  }

  if (totalSlots === 6) {
    return selectSixDaySessionForSlot(slotIndex, ctx, goal);
  }

  // Competition simulation in specificity/power phases
  if (goal.type === 'competition' && (ctx.phaseType === 'strength_endurance' || ctx.phaseType === 'power_rfd')) {
    if (slotIndex === totalSlots - 1) {
      if (disc === 'lead') return buildIfscLeadSimSession(ctx);
      if (disc === 'boulder') return buildIfscBoulderSimSession(ctx);
      return ctx.dayOfWeek % 2 === 0 ? buildIfscBoulderSimSession(ctx) : buildIfscLeadSimSession(ctx);
    }
  }

  // Mid-week recovery/mobility slot on 5+ day weeks
  if (totalSlots >= 5 && slotIndex === 2) {
    return buildMobilityAntagonistSession(ctx);
  }

  // Phase-driven session selection
  if (ctx.phaseType === 'anatomical_adaptation') {
    if (slotIndex % 3 === 0) {
      return disc === 'lead'
        ? buildLeadCapacitySession(ctx)
        : buildBoardVolumeSession({ ...ctx, boardSlotRole: 'primary' });
    }
    if (slotIndex % 3 === 1) {
      return disc === 'lead' ? buildLeadOnsightVolumeSession(ctx) : buildBoulderVolumeSession(ctx);
    }
    return buildMobilityAntagonistSession(ctx);
  }

  if (ctx.phaseType === 'max_strength') {
    if (slotIndex === 0) {
      return disc === 'lead'
        ? buildLeadCruxPowerSession(ctx)
        : buildBoardLimitSession({ ...ctx, boardSlotRole: 'primary' });
    }
    if (slotIndex === 1) {
      return disc === 'lead' ? buildLeadCapacitySession(ctx) : buildBoulderLimitSession(ctx);
    }
    if (slotIndex === 3) {
      return disc === 'lead'
        ? buildLeadOnsightVolumeSession(ctx)
        : buildBoardVolumeSession({ ...ctx, boardSlotRole: 'primary' });
    }
    return disc === 'boulder'
      ? buildBoardLimitSession({ ...ctx, boardSlotRole: 'secondary' })
      : buildLeadAnaerobicSession(ctx);
  }

  if (ctx.phaseType === 'power_rfd') {
    if (slotIndex === 0) {
      return disc === 'lead'
        ? buildLeadDynamicCruxSession(ctx)
        : buildBoardPowerSession({ ...ctx, boardSlotRole: 'primary' });
    }
    if (slotIndex === 1) {
      return disc === 'lead' ? buildLeadAnaerobicSession(ctx) : buildBoulderLimitSession(ctx);
    }
    if (slotIndex === 3) {
      return disc === 'lead'
        ? buildLeadOnsightVolumeSession(ctx)
        : buildBoardVolumeSession({ ...ctx, boardSlotRole: 'primary' });
    }
    return disc === 'lead'
      ? buildLeadCruxPowerSession(ctx)
      : buildBoardLimitSession({ ...ctx, boardSlotRole: 'secondary' });
  }

  // strength_endurance
  if (slotIndex === 0) {
    return disc === 'lead'
      ? buildLeadAnaerobicSession(ctx)
      : buildBoulderPowerEnduranceSession({ ...ctx, boardSlotRole: 'endurance' });
  }
  if (slotIndex === 1) {
    return disc === 'boulder' ? buildBoulderVolumeSession(ctx) : buildLeadCapacitySession(ctx);
  }
  if (slotIndex === 3) {
    return disc === 'boulder'
      ? buildBoardLimitSession({ ...ctx, boardSlotRole: 'secondary' })
      : buildLeadOnsightVolumeSession(ctx);
  }
  return disc === 'lead' ? buildLeadAnaerobicSession(ctx) : buildBoulderLimitSession(ctx);
}

function computeTargetIrcra(goal: TrainingGoal, athlete: AthleteProfile): number {
  if (goal.discipline === 'boulder') {
    return goal.targetBoulderIrcra ?? athlete.currentBoulderIrcra + 1;
  }
  if (goal.discipline === 'lead') {
    return goal.targetLeadIrcra ?? athlete.currentLeadIrcra + 1;
  }
  return Math.max(
    goal.targetBoulderIrcra ?? athlete.currentBoulderIrcra + 1,
    goal.targetLeadIrcra ?? athlete.currentLeadIrcra + 1,
  );
}

/**
 * Generates a complete, periodized, safety-verified training plan with Banister taper peak alignment.
 */
export function generateTrainingPlan(params: {
  athlete: AthleteProfile;
  goal: TrainingGoal;
  safety: SafetyAssessment;
  latestBenchmark?: BenchmarkTest;
  startDate?: string;
}): TrainingPlan {
  const { athlete, goal, safety, latestBenchmark } = params;
  const weeksCount = Math.max(4, Math.min(24, Math.round(goal.weeksAvailable)));
  const totalDays = weeksCount * 7;

  // Anchor plan to Monday of the first week so every week.startDate is a Monday
  // (matching dayOfWeek: 0 => Mon .. 6 => Sun) and the final week contains goal.targetDate.
  const startDate = params.startDate
    ? alignToMondayIso(params.startDate)
    : addDaysIso(alignToMondayIso(goal.targetDate), -(weeksCount - 1) * 7);

  const { model, rationale } = selectPeriodizationModel(goal, athlete);
  const phases = buildMacrocyclePhases(weeksCount, model, goal);

  // Identify top athlete limiter if benchmark is available
  let topLimiterFocus: string | undefined;
  if (latestBenchmark) {
    const targetIrcra = computeTargetIrcra(goal, athlete);
    const gap = computeGapAnalysis(athlete, latestBenchmark, targetIrcra, goal.discipline);
    if (gap.limiters.length > 0) {
      topLimiterFocus = gap.limiters[0].pillar;
    }
  }

  const activeDays =
    goal.preferredTrainingDays && goal.preferredTrainingDays.length >= 2
      ? goal.preferredTrainingDays
      : athlete.preferredTrainingDays;
  const daySlots = getTrainingDaySlots(goal.sessionsPerWeek, activeDays);
  const tuneUpDates = new Set((goal.tuneUpCompDates ?? []).map((d) => d.slice(0, 10)));

  const weeks: MicrocycleWeek[] = [];
  const dailyLoads: number[] = new Array(totalDays).fill(0);
  const taperDays = weeksCount >= 6 ? 12 : 7;
  const taperStartDay = Math.max(0, totalDays - taperDays);

  for (let w = 1; w <= weeksCount; w++) {
    const phase =
      phases.find((p) => w >= p.startWeek && w <= p.endWeek) ?? phases[phases.length - 1];
    const isTaper = phase.phaseType === 'peaking_taper';
    const isDeload = !isTaper && w % 4 === 0;

    const volMult = isDeload ? phase.volumeMultiplier * 0.65 : phase.volumeMultiplier;
    const intMult = isDeload ? phase.intensityMultiplier * 0.85 : phase.intensityMultiplier;

    const weekStartDate = addDaysIso(startDate, (w - 1) * 7);
    const sessions: PlannedSession[] = [];

    // Check if any B-priority tune-up comp falls in this week
    let tuneUpDayInWeek: number | null = null;
    for (const td of tuneUpDates) {
      const offset = diffDaysIso(weekStartDate, td);
      if (offset >= 0 && offset < 7) {
        tuneUpDayInWeek = offset;
        break;
      }
    }

    for (let sIdx = 0; sIdx < daySlots.length; sIdx++) {
      const isLastSlot = sIdx === daySlots.length - 1;
      const dayOfWeek =
        tuneUpDayInWeek !== null && isLastSlot && !daySlots.includes(tuneUpDayInWeek)
          ? tuneUpDayInWeek
          : daySlots[sIdx];
      const dayIndex = (w - 1) * 7 + dayOfWeek;
      const sessionDate = addDaysIso(startDate, dayIndex);
      const isLastDayOfPlan = dayIndex === totalDays - 1;

      const ctx: SessionBuildContext = {
        idPrefix: `w${w}`,
        dayOfWeek,
        dayLabel: getDayLabel(dayOfWeek),
        phaseType: phase.phaseType,
        volumeMultiplier: volMult,
        intensityMultiplier: intMult,
        limiterFocus: sIdx === 0 ? topLimiterFocus : undefined,
        athlete,
        isYouth: athlete.age < 19,
        discipline: goal.discipline,
        preferredBoard: goal.preferredBoard ?? athlete.preferredBoard ?? 'auto',
        kilterAngleDeg: goal.kilterAngleDeg ?? athlete.kilterAngleDeg,
      };

      let rawSession: PlannedSession;
      if (
        (tuneUpDates.has(sessionDate) || (tuneUpDayInWeek !== null && dayOfWeek === tuneUpDayInWeek)) &&
        !isLastDayOfPlan
      ) {
        rawSession = buildTuneUpCompSession(ctx, goal.discipline);
      } else {
        rawSession = selectSessionForSlot(sIdx, daySlots.length, ctx, goal, isTaper);
      }

      // Apply exponential taper scaling in the final 10-14 day taper window
      if (dayIndex >= taperStartDay) {
        const taperProgress = (dayIndex - taperStartDay) / Math.max(1, totalDays - 1 - taperStartDay);
        // Exponential decay from ~0.75 down to ~0.32 (Mujika & Padilla 2003)
        const expFactor = 0.75 * Math.exp(-0.85 * taperProgress);
        if (dayIndex >= totalDays - 2) {
          // Final 48h rest before targetDate so fatigue dissipates for peak
          rawSession = {
            ...rawSession,
            discipline: 'recovery',
            title: isLastDayOfPlan
              ? 'Goal Day — Fresh & Ready to Climb!'
              : 'Day-Before Easy Shakeout & Mental Prep',
            focus: 'Stay fresh and rested: light stretching, picture your climbs, hydrate, and eat well',
            targetDurationMin: 20,
            targetRpe: 2.5,
            estimatedSrpe: 50,
            estimatedFingerLoad: 8,
          };
        } else {
          const scaledDur = Math.max(25, Math.round(rawSession.targetDurationMin * expFactor));
          const scaledSrpe = Math.round(scaledDur * rawSession.targetRpe);
          rawSession = {
            ...rawSession,
            targetDurationMin: scaledDur,
            estimatedSrpe: scaledSrpe,
            estimatedFingerLoad: Math.round(rawSession.estimatedFingerLoad * expFactor),
          };
        }
      }

      const safeSession = applySafetyGuardrailsToSession(rawSession, safety);
      if (daySlots.length === 6) {
        const sixDayNote =
          '6-day High/Low/Prehab rhythm: hard finger days are spaced at least 48 hours apart so your tendons stay strong and fresh.';
        if (!safeSession.safetyNotes.includes(sixDayNote)) {
          safeSession.safetyNotes = [...safeSession.safetyNotes, sixDayNote];
        }
      }
      sessions.push(safeSession);
      dailyLoads[dayIndex] = safeSession.estimatedSrpe;
    }

    const targetTotalLoad = sessions.reduce((acc, s) => acc + s.estimatedSrpe, 0);
    const targetFingerLoad = sessions.reduce((acc, s) => acc + s.estimatedFingerLoad, 0);

    weeks.push({
      weekNumber: w,
      startDate: weekStartDate,
      phaseName: isDeload ? `${phase.name} (Deload)` : phase.name,
      phaseType: phase.phaseType,
      isDeload,
      isTaper,
      targetTotalLoad,
      targetFingerLoad,
      sessions,
    });
  }

  const banisterForecast: BanisterPoint[] = computeBanisterForecast({
    dailyLoads,
    startDate,
    taperStartDay,
  });

  return {
    id: `plan-${athlete.id}-${Date.now()}`,
    athleteId: athlete.id,
    createdAt: new Date().toISOString(),
    goal,
    selectedModel: model,
    modelRationale: rationale,
    phases,
    weeks,
    banisterForecast,
    safetySummary: safety,
  };
}

/**
 * Adaptive readiness auto-regulator for today's planned session.
 * Applies both PHV/REDs safety guardrails and Green/Amber/Red daily readiness adjustments.
 */
export function autoRegulateTodaySession(
  session: PlannedSession,
  safety: SafetyAssessment,
  readiness?: DailyReadiness,
): PlannedSession {
  return applySafetyGuardrailsToSession(session, safety, readiness);
}

export { diffDaysIso };
