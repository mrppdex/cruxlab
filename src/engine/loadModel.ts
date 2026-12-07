import type { BanisterPoint, GripType, LoadDataPoint, SessionLog } from '../types/climbing';

const LAMBDA_ACUTE = 2 / 8; // Williams et al. (2017): 7-day EWMA
const LAMBDA_CHRONIC = 2 / 29; // Williams et al. (2017): 28-day EWMA

const GRIP_WEIGHTS: Record<GripType, number> = {
  full_crimp: 1.35,
  half_crimp: 1.15,
  pinch: 1.05,
  open_hand: 0.95,
  sloper: 0.85,
};

const DISCIPLINE_FINGER_WEIGHTS: Record<SessionLog['discipline'], number> = {
  competition: 1.3,
  boulder: 1.25,
  strength: 1.15,
  lead: 1.05,
  conditioning: 0.45,
  mobility: 0.1,
};

/**
 * Foster (1998, 2001) Session-RPE = Duration (min) * CR-10 RPE.
 */
export function computeSessionSrpe(durationMin: number, rpe: number): number {
  const safeDuration = Math.max(0, durationMin);
  const safeRpe = Math.max(0, Math.min(10, rpe));
  return Math.round(safeDuration * safeRpe);
}

/**
 * Climbing-specific Finger Load Index (FLI) weighted by grip type, hold depth (mm),
 * discipline dynamic/TUT profile, and session sRPE.
 */
export function computeFingerLoadIndex(params: {
  durationMin: number;
  rpe: number;
  discipline: SessionLog['discipline'];
  avgEdgeMm: number;
  gripType: GripType;
}): number {
  const srpe = computeSessionSrpe(params.durationMin, params.rpe);
  const gripWeight = GRIP_WEIGHTS[params.gripType] ?? 1.0;
  const disciplineWeight = DISCIPLINE_FINGER_WEIGHTS[params.discipline] ?? 1.0;
  const clampedEdge = Math.max(6, Math.min(40, params.avgEdgeMm));
  const edgeFactor = Math.max(0.65, Math.min(1.75, 20 / clampedEdge));

  return Number((srpe * gripWeight * disciplineWeight * edgeFactor * 0.35).toFixed(1));
}

/**
 * Foster (1998) 7-day rolling Monotony (mean / SD) and Strain (weekly sum * monotony).
 */
export function computeMonotonyAndStrain(weeklySrpe: number[]): {
  monotony: number;
  strain: number;
} {
  if (weeklySrpe.length === 0) {
    return { monotony: 0, strain: 0 };
  }

  const n = weeklySrpe.length;
  const total = weeklySrpe.reduce((acc, v) => acc + Math.max(0, v), 0);
  const mean = total / n;

  const variance =
    weeklySrpe.reduce((acc, v) => acc + (Math.max(0, v) - mean) ** 2, 0) / n;
  const sd = Math.sqrt(variance);

  if (mean === 0) {
    return { monotony: 0, strain: 0 };
  }

  const monotony = sd > 0 ? Math.min(10, mean / sd) : 10;
  const strain = total * monotony;

  return {
    monotony: Number(monotony.toFixed(2)),
    strain: Number(strain.toFixed(1)),
  };
}

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function diffDaysIso(startIso: string, endIso: string): number {
  const start = new Date(`${startIso.slice(0, 10)}T00:00:00Z`).getTime();
  const end = new Date(`${endIso.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.max(0, Math.round((end - start) / 86_400_000));
}

/**
 * Williams et al. (2017) EWMA ACWR tracked separately for Total Load (sRPE)
 * and Finger Load (FLI), filling rest days with 0 load so decay is accurate.
 */
export function computeEwmaAcwrSeries(logs: SessionLog[]): LoadDataPoint[] {
  if (logs.length === 0) return [];

  const dailyTotals = new Map<string, { srpe: number; fingerLoad: number }>();
  let minDate = logs[0].date.slice(0, 10);
  let maxDate = logs[0].date.slice(0, 10);

  for (const log of logs) {
    const day = log.date.slice(0, 10);
    if (day < minDate) minDate = day;
    if (day > maxDate) maxDate = day;

    const existing = dailyTotals.get(day) ?? { srpe: 0, fingerLoad: 0 };
    dailyTotals.set(day, {
      srpe: existing.srpe + Math.max(0, log.srpe),
      fingerLoad: existing.fingerLoad + Math.max(0, log.fingerLoadIndex),
    });
  }

  const totalDays = diffDaysIso(minDate, maxDate) + 1;
  const result: LoadDataPoint[] = [];
  const srpeWindow: number[] = [];

  let totalAcute = 0;
  let totalChronic = 0;
  let fingerAcute = 0;
  let fingerChronic = 0;

  for (let i = 0; i < totalDays; i++) {
    const date = addDaysIso(minDate, i);
    const dayLoad = dailyTotals.get(date) ?? { srpe: 0, fingerLoad: 0 };

    if (i === 0) {
      totalAcute = dayLoad.srpe;
      totalChronic = Math.max(1, dayLoad.srpe);
      fingerAcute = dayLoad.fingerLoad;
      fingerChronic = Math.max(1, dayLoad.fingerLoad);
    } else {
      totalAcute = dayLoad.srpe * LAMBDA_ACUTE + (1 - LAMBDA_ACUTE) * totalAcute;
      totalChronic = dayLoad.srpe * LAMBDA_CHRONIC + (1 - LAMBDA_CHRONIC) * totalChronic;
      fingerAcute = dayLoad.fingerLoad * LAMBDA_ACUTE + (1 - LAMBDA_ACUTE) * fingerAcute;
      fingerChronic = dayLoad.fingerLoad * LAMBDA_CHRONIC + (1 - LAMBDA_CHRONIC) * fingerChronic;
    }

    srpeWindow.push(dayLoad.srpe);
    if (srpeWindow.length > 7) {
      srpeWindow.shift();
    }
    const { monotony, strain } = computeMonotonyAndStrain(srpeWindow);

    const totalAcwr = totalChronic > 0 ? totalAcute / totalChronic : 1;
    const fingerAcwr = fingerChronic > 0 ? fingerAcute / fingerChronic : 1;

    result.push({
      date,
      srpe: Number(dayLoad.srpe.toFixed(1)),
      fingerLoad: Number(dayLoad.fingerLoad.toFixed(1)),
      totalAcute: Number(totalAcute.toFixed(1)),
      totalChronic: Number(totalChronic.toFixed(1)),
      totalAcwr: Number(totalAcwr.toFixed(2)),
      fingerAcute: Number(fingerAcute.toFixed(1)),
      fingerChronic: Number(fingerChronic.toFixed(1)),
      fingerAcwr: Number(fingerAcwr.toFixed(2)),
      monotony,
      strain,
    });
  }

  return result;
}

/**
 * Banister et al. (1975) Impulse-Response Fitness-Fatigue model.
 * Default time constants: tau1 = 42d (fitness), tau2 = 12d (fatigue), k1 = 1.0, k2 = 1.85.
 */
export function computeBanisterForecast(params: {
  dailyLoads: number[];
  startDate: string;
  taperStartDay?: number;
  tau1?: number;
  tau2?: number;
  k1?: number;
  k2?: number;
}): BanisterPoint[] {
  const tau1 = params.tau1 ?? 42;
  const tau2 = params.tau2 ?? 12;
  const k1 = params.k1 ?? 1.0;
  const k2 = params.k2 ?? 1.85;

  const decay1 = Math.exp(-1 / tau1);
  const decay2 = Math.exp(-1 / tau2);

  let fitness = 0;
  let fatigue = 0;

  return params.dailyLoads.map((rawLoad, dayIndex) => {
    const load = Math.max(0, rawLoad);
    fitness = fitness * decay1 + load;
    fatigue = fatigue * decay2 + load;
    const performance = k1 * fitness - k2 * fatigue;

    return {
      date: addDaysIso(params.startDate, dayIndex),
      dayIndex,
      fitness: Number(fitness.toFixed(2)),
      fatigue: Number(fatigue.toFixed(2)),
      performance: Number(performance.toFixed(2)),
      isTaper:
        params.taperStartDay !== undefined ? dayIndex >= params.taperStartDay : undefined,
    };
  });
}
