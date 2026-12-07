import { describe, expect, it } from 'vitest';
import { DEMO_ATHLETE, DEMO_BENCHMARKS, DEMO_SESSION_LOGS } from '../../data/demoAthlete';
import {
  analyzeFlashRedpointDelta,
  formatBoulderAndLead,
  gradeLabelToIrcra,
  ircraToGradeLabel,
} from '../grades';
import {
  computeCriticalForceGiles73,
  computeCriticalForceMultiTrial,
  predictTimeToExhaustion,
} from '../criticalForce';
import {
  computeBanisterForecast,
  computeEwmaAcwrSeries,
  computeFingerLoadIndex,
  computeMonotonyAndStrain,
  computeSessionSrpe,
} from '../loadModel';
import {
  computeGapAnalysis,
  computeMaturityOffset,
  computePillarScores,
} from '../profiler';
import {
  computeLeadPacingBudget,
  simulateIfscCompetition,
} from '../competition';

describe('grades.ts', () => {
  it('converts IRCRA 1-32 accurately across Font, V-scale, French, and YDS', () => {
    expect(ircraToGradeLabel(19, 'font')).toBe('7A');
    expect(ircraToGradeLabel(19, 'v_scale')).toBe('V6');
    expect(ircraToGradeLabel(19, 'french')).toBe('7a+');
    expect(ircraToGradeLabel(19, 'yds')).toBe('5.12a');

    expect(ircraToGradeLabel(25, 'font')).toBe('8A');
    expect(ircraToGradeLabel(25, 'v_scale')).toBe('V11');
    expect(ircraToGradeLabel(25, 'french')).toBe('8a+');
    expect(ircraToGradeLabel(25, 'yds')).toBe('5.13c');
  });

  it('round-trips grade labels back to IRCRA and handles invalid labels', () => {
    expect(gradeLabelToIrcra('7A', 'font')).toBe(19);
    expect(gradeLabelToIrcra('v11', 'v_scale')).toBe(25);
    expect(gradeLabelToIrcra('8a', 'french')).toBe(24);
    expect(gradeLabelToIrcra('5.12d', 'yds')).toBe(22);
    expect(gradeLabelToIrcra('invalid', 'font')).toBeNull();
  });

  it('formats boulder and lead pairs and analyzes flash/onsight delta', () => {
    const formatted = formatBoulderAndLead(21, 20, 'v_scale');
    expect(formatted.boulder).toBe('V8');
    expect(formatted.lead).toBe('7b');

    const tight = analyzeFlashRedpointDelta({
      currentBoulderIrcra: 21,
      flashBoulderIrcra: 20,
      currentLeadIrcra: 20,
      onsightLeadIrcra: 18,
    });
    expect(tight.technicalEfficiencyRating).toBe('high');
    expect(tight.boulderDeltaIrcra).toBe(1);

    const wide = analyzeFlashRedpointDelta({
      currentBoulderIrcra: 23,
      flashBoulderIrcra: 18,
      currentLeadIrcra: 22,
      onsightLeadIrcra: 17,
    });
    expect(wide.technicalEfficiencyRating).toBe('project_heavy');
  });
});

describe('criticalForce.ts', () => {
  it('computes Giles et al. (2021) 7s:3s 24-rep Critical Force & W-prime', () => {
    const res = computeCriticalForceGiles73(27.5, 52, 34.0, 24);
    expect(res.method).toBe('giles_7_3');
    expect(res.criticalForceKg).toBe(27.5);
    expect(res.criticalForcePctBw).toBeCloseTo(52.9, 1);
    // (34 - 27.5) * 24 * 7 = 6.5 * 168 = 1092
    expect(res.wPrimeKgSec).toBeCloseTo(1092, 0);
    expect(res.curvePoints.length).toBeGreaterThan(5);
  });

  it('solves multi-trial OLS F(t) = CF + W\'/t with high R^2 and predicts TTE', () => {
    // Exact synthetic hyperbolic data: CF = 25 kg, W' = 900 kg*s
    const trials = [
      { durationSec: 20, forceKg: 25 + 900 / 20 }, // 70
      { durationSec: 45, forceKg: 25 + 900 / 45 }, // 45
      { durationSec: 90, forceKg: 25 + 900 / 90 }, // 35
      { durationSec: 180, forceKg: 25 + 900 / 180 }, // 30
    ];
    const res = computeCriticalForceMultiTrial(trials, 50);
    expect(res.method).toBe('multi_trial_ols');
    expect(res.criticalForceKg).toBeCloseTo(25, 1);
    expect(res.wPrimeKgSec).toBeCloseTo(900, 0);
    expect(res.rSquared).toBeCloseTo(1, 3);

    expect(predictTimeToExhaustion(40, res.criticalForceKg, res.wPrimeKgSec)).toBeCloseTo(60, 0);
    expect(predictTimeToExhaustion(20, res.criticalForceKg, res.wPrimeKgSec)).toBe(Infinity);
  });
});

describe('loadModel.ts', () => {
  it('computes sRPE and grip/edge-weighted Finger Load Index', () => {
    expect(computeSessionSrpe(75, 8)).toBe(600);

    const fullCrimpSmall = computeFingerLoadIndex({
      durationMin: 60,
      rpe: 7,
      discipline: 'boulder',
      avgEdgeMm: 10,
      gripType: 'full_crimp',
    });
    const openHandLarge = computeFingerLoadIndex({
      durationMin: 60,
      rpe: 7,
      discipline: 'lead',
      avgEdgeMm: 25,
      gripType: 'open_hand',
    });
    expect(fullCrimpSmall).toBeGreaterThan(openHandLarge * 2);
  });

  it('computes Williams et al. (2017) EWMA ACWR separately for Total & Finger load', () => {
    const series = computeEwmaAcwrSeries(DEMO_SESSION_LOGS);
    expect(series.length).toBeGreaterThanOrEqual(30);
    const latest = series[series.length - 1];
    expect(latest.totalAcwr).toBeGreaterThan(0.4);
    expect(latest.totalAcwr).toBeLessThan(2.5);
    expect(latest.fingerAcwr).toBeGreaterThan(0.4);
    expect(latest.monotony).toBeGreaterThanOrEqual(0);
    expect(latest.strain).toBeGreaterThanOrEqual(0);
  });

  it('computes Foster Monotony & Strain', () => {
    const varied = computeMonotonyAndStrain([500, 0, 450, 0, 600, 300, 0]);
    const uniform = computeMonotonyAndStrain([400, 400, 400, 400, 400, 400, 400]);
    expect(varied.monotony).toBeLessThan(2.0);
    expect(uniform.monotony).toBeGreaterThan(2.0);
    expect(uniform.strain).toBeGreaterThan(varied.strain);
  });

  it('models Banister Impulse-Response taper peak', () => {
    // 42 days build @ 400 load/day, then 14 days taper @ 160 load/day
    const dailyLoads = [
      ...Array.from({ length: 42 }, () => 400),
      ...Array.from({ length: 14 }, () => 160),
    ];
    const forecast = computeBanisterForecast({
      dailyLoads,
      startDate: '2026-01-01',
      taperStartDay: 42,
    });
    expect(forecast).toHaveLength(56);
    const preTaperPerf = forecast[41].performance;
    const taperPeaks = forecast.slice(42).map((p) => p.performance);
    const maxTaperPerf = Math.max(...taperPeaks);
    expect(maxTaperPerf).toBeGreaterThan(preTaperPerf);
    expect(forecast[42].isTaper).toBe(true);
    expect(forecast[41].isTaper).toBe(false);
  });
});

describe('profiler.ts', () => {
  it('computes Moore (2015) and Mirwald (2002) female maturity offset', () => {
    const withoutSitting = { ...DEMO_ATHLETE, sittingHeightCm: undefined };
    const mooreOffset = computeMaturityOffset(withoutSitting);
    // 16.2yo female, ~163cm -> well post-PHV (> +2.5 years)
    expect(mooreOffset).toBeGreaterThan(2.0);

    const mirwaldOffset = computeMaturityOffset(DEMO_ATHLETE);
    expect(mirwaldOffset).toBeGreaterThan(2.0);

    const youngPrePhv = computeMaturityOffset({
      ...DEMO_ATHLETE,
      age: 10.5,
      heightCm: 140,
      weightKg: 34,
      sittingHeightCm: undefined,
    });
    expect(youngPrePhv).toBeLessThan(-0.5);
  });

  it('computes 6-pillar z-scores/percentiles and multivariate gap analysis', () => {
    const latest = DEMO_BENCHMARKS[DEMO_BENCHMARKS.length - 1];
    const pillars = computePillarScores(DEMO_ATHLETE, latest, 23);
    expect(pillars).toHaveLength(6);
    for (const p of pillars) {
      expect(p.percentile).toBeGreaterThanOrEqual(1);
      expect(p.percentile).toBeLessThanOrEqual(99);
    }

    const gap = computeGapAnalysis(DEMO_ATHLETE, latest, 23);
    expect(gap.predictedBoulderIrcra).toBeGreaterThan(15);
    expect(gap.predictedLeadIrcra).toBeGreaterThan(15);
    expect(gap.limiters).toHaveLength(6);
    expect(gap.limiters[0].roiGradeGainPer10Pct).toBeGreaterThan(0);
  });
});

describe('competition.ts', () => {
  it('simulates IFSC Boulder, Lead & Combined scoring and Lead 6-min pacing', () => {
    const sim = simulateIfscCompetition({
      discipline: 'combined',
      boulderIrcra: 22,
      leadIrcra: 21,
      flashBoulderIrcra: 20,
      onsightLeadIrcra: 19,
      criticalForcePctBw: 52,
      rfd200PctBw: 480,
      readinessScore: 82,
      competitionLevel: 'national',
    });

    expect(sim.boulderExpectedScore).toBeGreaterThan(0);
    expect(sim.boulderExpectedScore).toBeLessThanOrEqual(100);
    expect(sim.leadExpectedScore).toBeGreaterThan(0);
    expect(sim.leadExpectedScore).toBeLessThanOrEqual(100);
    expect(sim.combinedExpectedScore).toBeCloseTo(
      sim.boulderExpectedScore + sim.leadExpectedScore,
      1
    );
    expect(sim.keyInsights.length).toBeGreaterThan(0);

    const pacing = computeLeadPacingBudget({ routeLengthMoves: 45 });
    expect(pacing.totalTimeSec).toBe(360);
    expect(pacing.pacingStatus).toBe('optimal');
  });
});
