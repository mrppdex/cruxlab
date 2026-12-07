import type {
  AthleteProfile,
  DailyReadiness,
  LoadDataPoint,
  PlannedSession,
  SafetyAssessment,
  SafetyRule,
  SessionBlock,
  SessionLog,
} from '../types/climbing';
import { computeMaturityOffset } from './profiler';

/**
 * Terms that must never appear as prescriptions in youth or female climbing plans
 * per IOC 2023 REDs Consensus Statement (Mountjoy et al. 2023).
 */
export const PROHIBITED_WEIGHT_LOSS_TERMS = [
  'weight loss',
  'lose weight',
  'caloric deficit',
  'calorie deficit',
  'cut weight',
  'cutting weight',
  'fasted training',
  'restrict calories',
  'fat loss',
  'drop weight',
] as const;

/**
 * Computes normalized readiness score (0-100) and Green/Amber/Red zone.
 * Expects 1-5 wellness ratings where 5 = optimal (well-slept, no stiffness, fresh skin, high motivation, low soreness).
 */
export function computeReadinessScore(
  entry: Omit<DailyReadiness, 'score' | 'readinessZone'>,
): { score: number; readinessZone: 'green' | 'amber' | 'red' } {
  // Weight finger stiffness & sleep slightly higher for climbing safety
  const weighted =
    entry.sleepQuality * 0.25 +
    entry.fingerStiffness * 0.30 +
    entry.skinCondition * 0.10 +
    entry.motivation * 0.15 +
    entry.soreness * 0.20;

  const score = Math.round(((weighted - 1) / 4) * 100);

  // Critical finger stiffness (1) or very low overall score (<40) triggers Red
  if (entry.fingerStiffness <= 1 || score < 40) {
    return { score, readinessZone: 'red' };
  }
  if (entry.fingerStiffness <= 2 || score < 70) {
    return { score, readinessZone: 'amber' };
  }
  return { score, readinessZone: 'green' };
}

/**
 * Assesses age-appropriate (youth <19, adult 19-34, masters 35+) tendon & growth-plate risk,
 * IOC 2023 REDs safeguards, EWMA ACWR load spikes, and daily readiness status.
 */
export function assessYouthAndFemaleSafety(
  athlete: AthleteProfile,
  loadSeries: LoadDataPoint[],
  readiness?: DailyReadiness,
): SafetyAssessment {
  const isYouth = athlete.age < 19;
  const isMasters = athlete.age >= 35;
  const ageGroup: SafetyAssessment['ageGroup'] = isYouth
    ? 'youth'
    : isMasters
      ? 'masters'
      : 'adult';

  const maturityOffsetYears = computeMaturityOffset(athlete);

  const phvStatus: SafetyAssessment['phvStatus'] = !isYouth
    ? 'post_phv'
    : maturityOffsetYears < -0.5
      ? 'pre_phv'
      : maturityOffsetYears <= 0.5
        ? 'circa_phv'
        : 'post_phv';

  const latestLoad = loadSeries.length > 0 ? loadSeries[loadSeries.length - 1] : undefined;
  const fingerAcwr = latestLoad?.fingerAcwr ?? 1.0;
  const totalAcwr = latestLoad?.totalAcwr ?? 1.0;

  const isPhvWindowOrYoung = isYouth && (phvStatus === 'circa_phv' || athlete.age < 16);
  const redsGuardrailActive =
    athlete.sex === 'female' || isYouth || athlete.trainingHoursPerWeek >= 14;
  const hasInjuryHistory = Boolean(
    athlete.injuryNotes &&
      athlete.injuryNotes.trim().length > 0 &&
      !/^(none|n\/a|nil|no|-)$/i.test(athlete.injuryNotes.trim()),
  );

  let epiphysealRiskLevel: SafetyAssessment['epiphysealRiskLevel'] = 'low';
  if (isYouth) {
    if (
      isPhvWindowOrYoung ||
      fingerAcwr > 1.5 ||
      readiness?.readinessZone === 'red'
    ) {
      epiphysealRiskLevel = 'high';
    } else if (
      phvStatus === 'pre_phv' ||
      athlete.age < 18 ||
      fingerAcwr > 1.3 ||
      readiness?.readinessZone === 'amber'
    ) {
      epiphysealRiskLevel = 'moderate';
    }
  } else {
    // Adult (19-34) and Masters (35+): no PHV growth-plate risk; driven by ACWR, readiness, and masters 45+ history
    if (
      fingerAcwr > 1.5 ||
      totalAcwr > 1.5 ||
      readiness?.readinessZone === 'red'
    ) {
      epiphysealRiskLevel = 'high';
    } else if (
      fingerAcwr > 1.3 ||
      totalAcwr > 1.3 ||
      readiness?.readinessZone === 'amber' ||
      (isMasters && athlete.age >= 45 && hasInjuryHistory)
    ) {
      epiphysealRiskLevel = 'moderate';
    }
  }

  const activeRules: SafetyRule[] = [];
  const blockedModalities: string[] = [];

  // 1. Age-stratified tendon / growth-plate rules
  if (isYouth) {
    // PHV / Epiphyseal Growth-Plate Protection (Schöffl et al. 2004, 2015, 2018; Moore et al. 2015)
    if (isPhvWindowOrYoung) {
      blockedModalities.push(
        'weighted_campus_double_dyno',
        'max_full_crimp_hang',
        'added_weight_campus',
      );
      activeRules.push({
        id: 'phv-epiphyseal-protection',
        title: 'PHV Growth-Plate & Epiphyseal Protection',
        severity: 'critical',
        detail:
          `Maturity offset ${maturityOffsetYears >= 0 ? '+' : ''}${maturityOffsetYears.toFixed(1)} yrs (${phvStatus}, age ${athlete.age}). ` +
          'Full-crimp maximal loading and weighted/double-dyno campus boarding are blocked to protect proximal interphalangeal (PIP) epiphyses. ' +
          'Replaced with open-hand/half-crimp submaximal hangs (<=85% MVC) and foot-on power, with >=48-72h recovery between finger sessions.',
      });
    } else {
      blockedModalities.push('weighted_campus_double_dyno');
      activeRules.push({
        id: 'youth-epiphyseal-monitoring',
        title: 'Adolescent Epiphyseal Load Guardrail',
        severity: 'warning',
        detail:
          `Post-PHV youth athlete (age ${athlete.age}, offset +${maturityOffsetYears.toFixed(1)} yrs). ` +
          'Campus double-dynos remain restricted; full-crimp volume capped and >=48h finger recovery enforced between high-intensity sessions.',
      });
    }
  } else if (isMasters) {
    // Masters (35+) Tendon & Joint Longevity Protocol
    activeRules.push({
      id: 'masters-tendon-longevity',
      title: 'Masters Tendon & Joint Longevity Protocol',
      severity: athlete.age >= 45 ? 'warning' : 'info',
      detail:
        `Masters athlete (age ${athlete.age}). ` +
        'Space maximal finger-loading sessions by >=48-72h, use a 15-20 min progressive finger warm-up before high-intensity crimping, ' +
        'bias submaximal half-crimp/open-hand grips on amber readiness days, and prioritize joint & tendon collagen recovery.',
    });
  } else {
    // Adult (19-34) Tendon & Pulley Load Management
    activeRules.push({
      id: 'adult-tendon-recovery',
      title: 'Adult Tendon & Pulley Load Management',
      severity: 'info',
      detail:
        `Adult athlete (age ${athlete.age}). ` +
        'Maintain >=48h recovery between maximal finger sessions and complete a progressive warm-up before high-intensity crimping to protect A2/A4 pulleys.',
    });
  }

  // 2. IOC 2023 REDs Safeguard (Mountjoy et al. 2023)
  if (redsGuardrailActive) {
    blockedModalities.push('weight_loss_prescription', 'caloric_deficit_protocol');
    activeRules.push({
      id: 'ioc-2023-reds-safeguard',
      title: 'IOC 2023 REDs Energy-Availability Safeguard',
      severity: athlete.trainingHoursPerWeek >= 14 ? 'warning' : 'info',
      detail:
        'Zero weight-loss, body-composition cutting, or caloric-deficit prescriptions permitted. ' +
        'Training plans prioritize adequate energy availability (>=45 kcal/kg FFM/day), carbohydrate fueling around high-intensity sessions, and bone/menstrual health monitoring.',
    });
  }

  // 3. EWMA ACWR Spike Protection (Williams et al. 2017)
  if (fingerAcwr > 1.5 || totalAcwr > 1.5) {
    blockedModalities.push('high_intensity_finger_loading');
    activeRules.push({
      id: 'acwr-danger-spike',
      title: 'Acute:Chronic Workload Spike (>1.5)',
      severity: 'critical',
      detail:
        `Finger ACWR (${fingerAcwr.toFixed(2)}) or Total ACWR (${totalAcwr.toFixed(2)}) exceeds the 1.50 injury-risk threshold. ` +
        'Triggering immediate volume reduction and prohibiting maximal finger loading until ACWR returns to 0.80-1.30.',
    });
  } else if (fingerAcwr > 1.3 || totalAcwr > 1.3) {
    activeRules.push({
      id: 'acwr-caution-zone',
      title: 'Elevated Workload Ratio (1.3-1.5)',
      severity: 'warning',
      detail:
        `Finger ACWR (${fingerAcwr.toFixed(2)}) / Total ACWR (${totalAcwr.toFixed(2)}) is above the 0.80-1.30 sweet spot. ` +
        'Hold weekly load flat and prioritize sleep and finger recovery.',
    });
  }

  // 4. Daily Readiness / Morning Finger Stiffness Auto-Regulation
  if (readiness?.readinessZone === 'red') {
    blockedModalities.push('high_intensity_finger_loading', 'limit_bouldering');
    activeRules.push({
      id: 'readiness-red-autoreg',
      title: 'Red Readiness Zone: Active Recovery Only',
      severity: 'critical',
      detail:
        `Daily readiness score ${readiness.score}/100 (finger stiffness ${readiness.fingerStiffness}/5). ` +
        'Auto-regulating today’s session to low-intensity mobility, technique drills, or complete rest.',
    });
  } else if (readiness?.readinessZone === 'amber') {
    activeRules.push({
      id: 'readiness-amber-autoreg',
      title: 'Amber Readiness Zone: Volume & Intensity Trim',
      severity: 'warning',
      detail:
        `Daily readiness score ${readiness.score}/100 (finger stiffness ${readiness.fingerStiffness}/5). ` +
        'Reducing working sets by 20%, capping RPE at 7.5, and avoiding full-crimp grips.',
    });
  }

  return {
    ageGroup,
    isYouth,
    isMasters,
    maturityOffsetYears,
    phvStatus,
    epiphysealRiskLevel,
    redsGuardrailActive,
    activeRules,
    blockedModalities: Array.from(new Set(blockedModalities)),
  };
}

/**
 * Checks whether sufficient recovery (>= 48-72h) has elapsed since the last high-finger-load session.
 */
export function checkFingerRecoveryWindow(
  logs: SessionLog[],
  targetDate: string,
  minRecoveryHours = 48,
): { ok: boolean; hoursSinceLastHighFingerLoad: number | null; message?: string } {
  const targetMs = new Date(targetDate).getTime();
  if (Number.isNaN(targetMs)) {
    return { ok: true, hoursSinceLastHighFingerLoad: null };
  }

  const highFingerLogs = logs
    .filter((l) => l.completed && l.fingerLoadIndex >= 60)
    .map((l) => new Date(l.date).getTime())
    .filter((ms) => !Number.isNaN(ms) && ms <= targetMs)
    .sort((a, b) => b - a);

  if (highFingerLogs.length === 0) {
    return { ok: true, hoursSinceLastHighFingerLoad: null };
  }

  const hoursSince = (targetMs - highFingerLogs[0]) / (1000 * 60 * 60);
  if (hoursSince < minRecoveryHours) {
    return {
      ok: false,
      hoursSinceLastHighFingerLoad: Math.round(hoursSince),
      message: `Only ${Math.round(hoursSince)}h since last high finger-load session (minimum ${minRecoveryHours}h required).`,
    };
  }
  return { ok: true, hoursSinceLastHighFingerLoad: Math.round(hoursSince) };
}

/**
 * Sanitizes a session block against youth/PHV or adult/masters tendon guardrails:
 * - Converts full_crimp to half_crimp (and caps intensity <= 85% MVC during PHV or finger-fatigue blocks)
 * - Replaces weighted campus / double-dyno exercises with foot-on power when blocked
 */
function sanitizeBlockForSafety(
  block: SessionBlock,
  safety: SafetyAssessment,
  notes: Set<string>,
): SessionBlock {
  const updated: SessionBlock = { ...block };
  const swapPrefix = safety.isYouth ? 'Growth-safe swap' : 'Tendon-safe swap';
  const isFingerRestricted =
    safety.blockedModalities.includes('weighted_campus_double_dyno') ||
    safety.blockedModalities.includes('max_full_crimp_hang') ||
    safety.blockedModalities.includes('high_intensity_finger_loading');

  if (isFingerRestricted && updated.gripType === 'full_crimp') {
    updated.gripType = 'half_crimp';
    if (updated.intensityPctMvc && updated.intensityPctMvc > 85) {
      updated.intensityPctMvc = 85;
    }
    updated.instructions = `${updated.instructions} (${swapPrefix}: switched from full-crimp to half-crimp at <=85% effort.)`;
    notes.add(`${swapPrefix}: Switched full-crimp to half-crimp (<=85% effort).`);
  }

  if (
    !safety.isYouth &&
    safety.blockedModalities.includes('high_intensity_finger_loading') &&
    updated.category === 'finger_strength'
  ) {
    if (updated.intensityPctMvc && updated.intensityPctMvc > 75) {
      updated.intensityPctMvc = 75;
    }
    updated.targetRpe = Math.min(updated.targetRpe, 7.0);
    updated.instructions = `${updated.instructions} (Tendon-safe swap: capped finger load intensity due to elevated tendon fatigue or ACWR.)`;
    notes.add('Tendon-safe swap: Capped finger loading intensity to protect pulleys and tendons.');
  }

  const lowerName = updated.name.toLowerCase();
  const lowerInst = updated.instructions.toLowerCase();
  if (
    safety.blockedModalities.includes('weighted_campus_double_dyno') &&
    (lowerName.includes('campus') ||
      lowerName.includes('double-dyno') ||
      lowerName.includes('double dyno') ||
      lowerInst.includes('campus') ||
      lowerInst.includes('double-dyno'))
  ) {
    updated.name = safety.isYouth
      ? 'Feet-On Explosive Power Bouldering (Growth-Safe)'
      : 'Feet-On Explosive Power Bouldering (Tendon-Safe)';
    updated.category = 'power_rfd';
    updated.intensityPctMvc = undefined;
    updated.targetRpe = Math.min(updated.targetRpe, 7.5);
    updated.instructions = safety.isYouth
      ? 'Do dynamic deadpoints and big, snappy moves on steep walls WITH YOUR FEET ON to build power safely while your fingers and joints are growing.'
      : 'Do dynamic deadpoints and big, snappy moves on steep walls WITH YOUR FEET ON to build power while minimizing pulley and tendon shock load.';
    notes.add(`${swapPrefix}: Replaced jumping board drills with feet-on power.`);
  }

  return updated;
}

/**
 * Applies youth/PHV safety guardrails and daily Green/Amber/Red readiness auto-regulation
 * to a planned training session.
 */
export function applySafetyGuardrailsToSession(
  session: PlannedSession,
  safety: SafetyAssessment,
  readiness?: DailyReadiness,
): PlannedSession {
  const notes = new Set<string>(session.safetyNotes);
  let blocks = session.blocks.map((b) => sanitizeBlockForSafety(b, safety, notes));
  let targetDurationMin = session.targetDurationMin;
  let targetRpe = session.targetRpe;
  let discipline = session.discipline;
  let title = session.title;
  let focus = session.focus;

  const zone = readiness?.readinessZone ?? 'green';

  if (zone === 'red' && discipline !== 'recovery') {
    discipline = 'recovery';
    title = `${session.title} — Easy Recovery Day`;
    focus = 'Red Zone: Easy mobility, light movement, and zero hard finger stress';
    targetDurationMin = Math.min(45, session.targetDurationMin);
    targetRpe = 4;
    blocks = [
      {
        id: `${session.id}-red-recovery`,
        name: 'Easy Recovery: Mobility & Light Traverse',
        category: 'mobility',
        durationMin: targetDurationMin,
        sets: 3,
        reps: 1,
        workSec: 300,
        restSec: 120,
        gripType: 'open_hand',
        targetRpe: 4,
        instructions:
          'Climb easy jugs with open hands, stretch your shoulders and hips, and do light band work. Stop right away if your fingers still feel stiff.',
        studyIds: session.studyIds.slice(0, 2),
      },
    ];
    notes.add('Red Zone adjustment: Switched to easy recovery & mobility (effort <=4/10).');
  } else if (zone === 'amber' && discipline !== 'recovery') {
    targetDurationMin = Math.round(session.targetDurationMin * 0.8);
    targetRpe = Math.min(7.5, session.targetRpe);
    let swappedFullCrimp = false;
    blocks = blocks.map((b) => {
      if (b.gripType === 'full_crimp') swappedFullCrimp = true;
      return {
        ...b,
        sets: Math.max(1, Math.round(b.sets * 0.8)),
        targetRpe: Math.min(7.5, b.targetRpe),
        gripType: b.gripType === 'full_crimp' ? 'half_crimp' : b.gripType,
      };
    });
    notes.add('Amber Zone adjustment: Cut sets by 20% and capped effort at 7.5/10.');
    if (!safety.isYouth && (swappedFullCrimp || safety.isMasters)) {
      notes.add('Tendon-safe swap: Biased submaximal half-crimp/open-hand grips for tendon longevity.');
    }
  }

  const estimatedSrpe = Math.round(targetDurationMin * targetRpe);
  const fingerMultiplier =
    discipline === 'recovery' ? 0.15 : discipline === 'strength' ? 0.9 : 0.7;
  const estimatedFingerLoad = Math.round(estimatedSrpe * fingerMultiplier);

  return {
    ...session,
    discipline,
    title,
    focus,
    targetDurationMin,
    targetRpe,
    estimatedSrpe,
    estimatedFingerLoad,
    blocks,
    safetyNotes: Array.from(notes),
  };
}
