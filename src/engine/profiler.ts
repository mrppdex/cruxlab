import { getBenchmarkForIrcra } from '../data/benchmarks';
import type {
  AthleteProfile,
  BenchmarkTest,
  Discipline,
  GapAnalysis,
  PillarScore,
} from '../types/climbing';

/**
 * Standard normal CDF approximation (Abramowitz & Stegun 7.1.26) returning [0, 1].
 */
function normalCdf(z: number): number {
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
      0.254829592) *
      t) *
      Math.exp(-x * x);
  return 0.5 * (1 + sign * erf);
}

function zToPercentile(z: number): number {
  return Number(Math.max(1, Math.min(99, normalCdf(z) * 100)).toFixed(1));
}

/**
 * Youth Maturity Offset / Peak Height Velocity (PHV) estimator.
 * - Uses Mirwald et al. (2002) female equation when `sittingHeightCm` is provided.
 * - Uses Moore et al. (2015) female (or male) equation when sitting height is unavailable.
 */
export function computeMaturityOffset(athlete: AthleteProfile): number {
  const { age, heightCm, weightKg, sittingHeightCm, sex } = athlete;

  if (sittingHeightCm !== undefined && sittingHeightCm > 0 && sex === 'female') {
    const legLength = Math.max(20, heightCm - sittingHeightCm);
    const offset =
      -9.376 +
      0.0001882 * (legLength * sittingHeightCm) +
      0.0022 * (age * legLength) +
      0.005841 * (age * sittingHeightCm) -
      0.002658 * (age * weightKg) +
      0.07693 * ((weightKg / Math.max(100, heightCm)) * 100);
    return Number(offset.toFixed(2));
  }

  if (sex === 'male') {
    const offset = -7.999994 + 0.0036124 * (age * heightCm);
    return Number(offset.toFixed(2));
  }

  // Moore et al. (2015) female maturity offset
  const offset = -7.709133 + 0.0042232 * (age * heightCm);
  return Number(offset.toFixed(2));
}

/**
 * Realistic sex-adjustment factor for strength/force/power norms relative to female baseline norms.
 * Female athletes remain 1.0 (100% unchanged); male athletes apply a modest 1.10 multiplier.
 */
const MALE_PHYSICAL_NORM_MULTIPLIER = 1.1;

function getSexNormMultiplier(sex: AthleteProfile['sex']): number {
  return sex === 'male' ? MALE_PHYSICAL_NORM_MULTIPLIER : 1.0;
}

/**
 * Computes the 6-pillar z-score and percentile profile relative to target IRCRA grade norms.
 * Discipline-aware via `disciplineOverride ?? athlete.primaryDiscipline ?? 'combined'`.
 */
export function computePillarScores(
  athlete: AthleteProfile,
  latestBenchmark: BenchmarkTest,
  targetIrcra: number,
  disciplineOverride?: Discipline
): PillarScore[] {
  const discipline: Discipline = disciplineOverride ?? athlete.primaryDiscipline ?? 'combined';
  const bw = Math.max(25, athlete.weightKg);
  const norm = getBenchmarkForIrcra(targetIrcra);
  const sexMult = getSexNormMultiplier(athlete.sex);

  const maxHangPctBw = ((bw + latestBenchmark.maxHang7sKg) / bw) * 100;
  const rfd200PctBw = (latestBenchmark.rfd200msKgPerSec / bw) * 100;
  const cfPctBw = (latestBenchmark.criticalForceKg / bw) * 100;
  const pullupPctBw = ((bw + latestBenchmark.pullupMaxAddedKg) / bw) * 100;
  const wPrimePctBwSec = (latestBenchmark.wPrimeKgSec / bw) * 100;

  const mobilityPct =
    ((latestBenchmark.shoulderMobilityScore + latestBenchmark.hipMobilityScore) / 2) * 10;

  let efficiencyPct: number;
  if (discipline === 'lead') {
    // Lead onsight-to-redpoint ratio normalized against 0.88 high-efficiency target
    const leadOnsightRatio =
      athlete.currentLeadIrcra > 0
        ? athlete.onsightLeadIrcra / athlete.currentLeadIrcra
        : 0.6;
    efficiencyPct = Math.min(100, (leadOnsightRatio / 0.88) * 100);
  } else {
    // Boulder and combined preserve flashBoulderIrcra / currentBoulderIrcra ratio
    efficiencyPct =
      athlete.currentBoulderIrcra > 0
        ? (athlete.flashBoulderIrcra / athlete.currentBoulderIrcra) * 100
        : 60;
  }
  const movementFlashComposite = 0.6 * efficiencyPct + 0.4 * mobilityPct;

  const scaleNorm = (val: number) =>
    sexMult === 1.0 ? val : Number((val * sexMult).toFixed(1));

  const pillars: {
    key: string;
    label: string;
    athleteValue: number;
    targetNormValue: number;
    sd: number;
    unit: string;
  }[] = [
    {
      key: 'max_finger_mvc',
      label: 'Max Finger MVC',
      athleteValue: Number(maxHangPctBw.toFixed(1)),
      targetNormValue: scaleNorm(norm.femaleMaxHangPctBw),
      sd: 12,
      unit: '%BW',
    },
    {
      key: 'rfd_200ms',
      label: 'RFD 200ms',
      athleteValue: Number(rfd200PctBw.toFixed(1)),
      targetNormValue: scaleNorm(norm.femaleRfd200PctBw),
      sd: 75,
      unit: '%BW/s',
    },
    {
      key: 'critical_force',
      label: 'Critical Force',
      athleteValue: Number(cfPctBw.toFixed(1)),
      targetNormValue: scaleNorm(norm.femaleCfPctBw),
      sd: 6,
      unit: '%BW',
    },
    {
      key: 'pulling_power',
      label: 'Pulling Power',
      athleteValue: Number(pullupPctBw.toFixed(1)),
      targetNormValue: scaleNorm(norm.femalePullupPctBw),
      sd: 12,
      unit: '%BW',
    },
    {
      key: 'movement_flash',
      label: discipline === 'lead' ? 'Movement & Onsight' : 'Movement & Flash',
      athleteValue: Number(movementFlashComposite.toFixed(1)),
      targetNormValue: norm.femaleFlashRatePct,
      sd: 10,
      unit: '%',
    },
    {
      key: 'w_prime_endurance',
      label: "Anaerobic W' & Endurance",
      athleteValue: Number(wPrimePctBwSec.toFixed(1)),
      targetNormValue: scaleNorm(norm.femaleWPrimePctBwSec),
      sd: 65,
      unit: '%BW·s',
    },
  ];

  return pillars.map((p) => {
    const zScore = Number(((p.athleteValue - p.targetNormValue) / p.sd).toFixed(2));
    return {
      key: p.key,
      label: p.label,
      athleteValue: p.athleteValue,
      targetNormValue: p.targetNormValue,
      zScore,
      percentile: zToPercentile(zScore),
      unit: p.unit,
    };
  });
}

const PILLAR_RECS: Record<
  string,
  {
    boulderWeight: number;
    leadWeight: number;
    rec: string;
    boulderRec?: string;
    leadRec?: string;
  }
> = {
  max_finger_mvc: {
    boulderWeight: 0.3,
    leadWeight: 0.2,
    rec: 'Prioritize 2x/week progressive 7s max-hangs (20mm half-crimp, 85–90% MVC, 3–5 min rest).',
  },
  rfd_200ms: {
    boulderWeight: 0.25,
    leadWeight: 0.1,
    rec: 'Add explosive recruitment pulls & rapid-force isometric contractions (200ms RFD focus).',
  },
  critical_force: {
    boulderWeight: 0.1,
    leadWeight: 0.35,
    rec: 'Build forearm aerobic capillarization via 7s:3s submaximal repeaters & ARC traverse blocks.',
    boulderRec:
      'Build between-attempt forearm recovery via 7s:3s submaximal repeaters & dense flash boulder circuits.',
  },
  pulling_power: {
    boulderWeight: 0.15,
    leadWeight: 0.1,
    rec: 'Include low-rep weighted pull-ups (3–5 reps @ 80–85% 1RM) and lock-off isometric holds.',
  },
  movement_flash: {
    boulderWeight: 0.1,
    leadWeight: 0.1,
    rec: 'Schedule onsight/flash volume sessions with pre-climb visualization and hip/shoulder mobility.',
    boulderRec:
      'Schedule flash boulder volume sessions with pre-climb beta reading and hip/shoulder mobility.',
    leadRec:
      'Schedule onsight lead volume sessions with 6-min route reading, rest-stance pacing, and hip/shoulder mobility.',
  },
  w_prime_endurance: {
    boulderWeight: 0.1,
    leadWeight: 0.15,
    rec: 'Target anaerobic capacity with 4x4 boulder intervals or 30–45s high-intensity lead sequences.',
    boulderRec:
      'Target anaerobic capacity with 4x4 boulder intervals and dense sub-limit problem circuits.',
    leadRec:
      'Target anaerobic capacity with 30–45s high-intensity lead sequences and 4x4 route intervals.',
  },
};

/**
 * Multivariate grade-prediction regression + physical-vs-technical gap & ROI sensitivity analysis.
 * Discipline-aware via `disciplineOverride ?? athlete.primaryDiscipline ?? 'combined'`.
 */
export function computeGapAnalysis(
  athlete: AthleteProfile,
  latestBenchmark: BenchmarkTest,
  targetIrcra: number,
  disciplineOverride?: Discipline
): GapAnalysis {
  const discipline: Discipline = disciplineOverride ?? athlete.primaryDiscipline ?? 'combined';
  const pillars = computePillarScores(athlete, latestBenchmark, targetIrcra, discipline);
  const sexMult = getSexNormMultiplier(athlete.sex);

  // Convert each pillar's value to an implied IRCRA grade using empirical slope from norms
  const slopesPerIrcra: Record<string, { base12: number; slope: number; physical: boolean }> = {
    max_finger_mvc: { base12: 92, slope: 5.19, physical: true },
    rfd_200ms: { base12: 210, slope: 34.06, physical: true },
    critical_force: { base12: 34, slope: 2.0, physical: true },
    pulling_power: { base12: 95, slope: 4.19, physical: true },
    movement_flash: { base12: 45, slope: 2.19, physical: false },
    w_prime_endurance: { base12: 310, slope: 25.0, physical: true },
  };

  let predictedBoulderIrcra = 0;
  let predictedLeadIrcra = 0;

  const limiters = pillars.map((p) => {
    const model = slopesPerIrcra[p.key];
    const meta = PILLAR_RECS[p.key];
    const normFactor = model.physical ? sexMult : 1.0;
    const effectiveBase12 = model.base12 * normFactor;
    const effectiveSlope = model.slope * normFactor;
    const impliedIrcra = 12 + (p.athleteValue - effectiveBase12) / effectiveSlope;

    predictedBoulderIrcra += meta.boulderWeight * impliedIrcra;
    predictedLeadIrcra += meta.leadWeight * impliedIrcra;

    // Sensitivity: +10% of athlete's current value -> IRCRA grade gain weighted by active discipline
    const tenPctDelta = p.athleteValue * 0.1;
    const activeWeight =
      discipline === 'boulder'
        ? meta.boulderWeight
        : discipline === 'lead'
          ? meta.leadWeight
          : (meta.boulderWeight + meta.leadWeight) / 2;
    const roiGradeGainPer10Pct = Number(
      ((tenPctDelta / effectiveSlope) * activeWeight * 2.2).toFixed(2)
    );

    const gap = Number((p.athleteValue - p.targetNormValue).toFixed(1));
    const recommendation =
      discipline === 'boulder' && meta.boulderRec
        ? meta.boulderRec
        : discipline === 'lead' && meta.leadRec
          ? meta.leadRec
          : meta.rec;

    return {
      pillar: p.label,
      gap,
      roiGradeGainPer10Pct,
      recommendation,
      zScore: p.zScore,
      activeWeight,
    };
  });

  // Sort limiters: for combined preserve raw zScore order; for boulder/lead prioritize discipline-weighted deficits
  if (discipline === 'combined') {
    limiters.sort((a, b) => a.zScore - b.zScore);
  } else {
    const priorityScore = (item: { zScore: number; activeWeight: number }) =>
      item.zScore < 0
        ? item.zScore * item.activeWeight
        : item.zScore * (1 - item.activeWeight);
    limiters.sort((a, b) => priorityScore(a) - priorityScore(b));
  }

  const roundedBoulder = Number(
    Math.max(10, Math.min(30, predictedBoulderIrcra)).toFixed(1)
  );
  const roundedLead = Number(
    Math.max(10, Math.min(30, predictedLeadIrcra)).toFixed(1)
  );

  const actualIrcra =
    discipline === 'boulder'
      ? athlete.currentBoulderIrcra
      : discipline === 'lead'
        ? athlete.currentLeadIrcra
        : (athlete.currentBoulderIrcra + athlete.currentLeadIrcra) / 2;
  const predictedIrcra =
    discipline === 'boulder'
      ? roundedBoulder
      : discipline === 'lead'
        ? roundedLead
        : (roundedBoulder + roundedLead) / 2;
  const physicalVsTechnicalDelta = Number((predictedIrcra - actualIrcra).toFixed(2));

  return {
    predictedBoulderIrcra: roundedBoulder,
    predictedLeadIrcra: roundedLead,
    physicalVsTechnicalDelta,
    limiters: limiters.map(({ pillar, gap, roiGradeGainPer10Pct, recommendation }) => ({
      pillar,
      gap,
      roiGradeGainPer10Pct,
      recommendation,
    })),
  };
}
