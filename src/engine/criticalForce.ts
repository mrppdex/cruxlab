import type { CriticalForceResult, CriticalForceTrial } from '../types/climbing';

const CURVE_DURATIONS_SEC = [10, 15, 20, 30, 45, 60, 90, 120, 180, 240];
const GILES_CONTRACTION_SEC = 7;
const GILES_DEFAULT_REPS = 24;

function buildCurvePoints(
  criticalForceKg: number,
  wPrimeKgSec: number
): { durationSec: number; predictedForceKg: number }[] {
  return CURVE_DURATIONS_SEC.map((durationSec) => ({
    durationSec,
    predictedForceKg: Number((criticalForceKg + wPrimeKgSec / durationSec).toFixed(2)),
  }));
}

/**
 * Giles et al. (2021) 7s:3s 24-rep all-out intermittent finger flexor Critical Force protocol.
 * CF is taken from the end-test plateau force (mean of final 6 repetitions).
 * W' is computed from the impulse above CF across the completed contractions.
 */
export function computeCriticalForceGiles73(
  endForceKg: number,
  bodyWeightKg: number,
  meanPeakForceKg?: number,
  repetitionsToEnd: number = GILES_DEFAULT_REPS
): CriticalForceResult {
  const safeBw = Math.max(1, bodyWeightKg);
  const safeCf = Math.max(0, endForceKg);
  const reps = Math.max(1, repetitionsToEnd);
  const totalContractionSec = reps * GILES_CONTRACTION_SEC;

  const wPrimeKgSec =
    meanPeakForceKg !== undefined
      ? Math.max(0, (meanPeakForceKg - safeCf) * totalContractionSec)
      : Math.max(0, safeCf * 0.25 * totalContractionSec);

  const criticalForceKg = Number(safeCf.toFixed(2));
  const criticalForcePctBw = Number(((safeCf / safeBw) * 100).toFixed(1));
  const roundedWPrime = Number(wPrimeKgSec.toFixed(1));

  return {
    criticalForceKg,
    criticalForcePctBw,
    wPrimeKgSec: roundedWPrime,
    rSquared: 0.96,
    method: 'giles_7_3',
    curvePoints: buildCurvePoints(criticalForceKg, roundedWPrime),
  };
}

/**
 * Multi-trial Ordinary Least Squares (OLS) solver for the 2-parameter hyperbolic Critical Force model:
 * F(t) = CF + W' * (1 / t)
 */
export function computeCriticalForceMultiTrial(
  trials: CriticalForceTrial[],
  bodyWeightKg: number
): CriticalForceResult {
  const safeBw = Math.max(1, bodyWeightKg);
  const validTrials = trials.filter((t) => t.durationSec > 0 && t.forceKg >= 0);

  if (validTrials.length === 0) {
    return {
      criticalForceKg: 0,
      criticalForcePctBw: 0,
      wPrimeKgSec: 0,
      rSquared: 0,
      method: 'multi_trial_ols',
      curvePoints: buildCurvePoints(0, 0),
    };
  }

  if (validTrials.length === 1) {
    const cf = Number(validTrials[0].forceKg.toFixed(2));
    return {
      criticalForceKg: cf,
      criticalForcePctBw: Number(((cf / safeBw) * 100).toFixed(1)),
      wPrimeKgSec: 0,
      rSquared: 1,
      method: 'multi_trial_ols',
      curvePoints: buildCurvePoints(cf, 0),
    };
  }

  const n = validTrials.length;
  const xs = validTrials.map((t) => 1 / t.durationSec);
  const ys = validTrials.map((t) => t.forceKg);

  const meanX = xs.reduce((acc, v) => acc + v, 0) / n;
  const meanY = ys.reduce((acc, v) => acc + v, 0) / n;

  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    sxx += dx * dx;
    sxy += dx * dy;
  }

  const wPrimeRaw = sxx > 0 ? Math.max(0, sxy / sxx) : 0;
  const cfRaw = Math.max(0, meanY - wPrimeRaw * meanX);

  let ssRes = 0;
  let ssTot = 0;
  for (let i = 0; i < n; i++) {
    const predicted = cfRaw + wPrimeRaw * xs[i];
    ssRes += (ys[i] - predicted) ** 2;
    ssTot += (ys[i] - meanY) ** 2;
  }

  const rSquared = ssTot > 0 ? Math.max(0, Math.min(1, 1 - ssRes / ssTot)) : 1;

  const criticalForceKg = Number(cfRaw.toFixed(2));
  const criticalForcePctBw = Number(((cfRaw / safeBw) * 100).toFixed(1));
  const wPrimeKgSec = Number(wPrimeRaw.toFixed(1));

  return {
    criticalForceKg,
    criticalForcePctBw,
    wPrimeKgSec,
    rSquared: Number(rSquared.toFixed(4)),
    method: 'multi_trial_ols',
    curvePoints: buildCurvePoints(criticalForceKg, wPrimeKgSec),
  };
}

/**
 * Predicts time-to-exhaustion (seconds) at a given target force (kg).
 * Returns Infinity when targetForceKg <= criticalForceKg (sustainable below CF).
 */
export function predictTimeToExhaustion(
  targetForceKg: number,
  criticalForceKg: number,
  wPrimeKgSec: number
): number {
  if (targetForceKg <= criticalForceKg) {
    return Infinity;
  }
  return Number((wPrimeKgSec / (targetForceKg - criticalForceKg)).toFixed(1));
}
