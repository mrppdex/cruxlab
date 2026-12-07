import type { CompetitionSimInput, CompetitionSimResult } from '../types/climbing';

const DEFAULT_BOULDER_ROUND_BY_LEVEL: Record<CompetitionSimInput['competitionLevel'], number[]> = {
  regional: [17, 18, 19, 20],
  national: [20, 21, 22, 23],
  international: [23, 24, 25, 26],
};

const DEFAULT_LEAD_CRUX_BY_LEVEL: Record<CompetitionSimInput['competitionLevel'], number> = {
  regional: 19,
  national: 22,
  international: 25,
};

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

export interface LeadPacingBudget {
  totalTimeSec: number;
  readingTimeSec: number;
  clipCount: number;
  clipTimeSec: number;
  restCount: number;
  restTimeSec: number;
  climbingMoveTimeSec: number;
  secPerMove: number;
  pacingStatus: 'optimal' | 'tight' | 'over_budget';
}

/**
 * IFSC 6-minute (360s) Lead route pacing & clip/rest budget planner.
 */
export function computeLeadPacingBudget(params: {
  routeLengthMoves: number;
  clipCount?: number;
  secPerClip?: number;
  restCount?: number;
  secPerRest?: number;
  secPerMove?: number;
}): LeadPacingBudget {
  const totalTimeSec = 360;
  const moves = Math.max(15, params.routeLengthMoves);
  const clipCount = params.clipCount ?? Math.max(6, Math.round(moves / 4));
  const secPerClip = params.secPerClip ?? 3.5;
  const restCount = params.restCount ?? 3;
  const secPerRest = params.secPerRest ?? 15;
  const secPerMove = params.secPerMove ?? 4.2;

  const clipTimeSec = Number((clipCount * secPerClip).toFixed(1));
  const restTimeSec = Number((restCount * secPerRest).toFixed(1));
  const climbingMoveTimeSec = Number((moves * secPerMove).toFixed(1));
  const usedSec = clipTimeSec + restTimeSec + climbingMoveTimeSec;

  let pacingStatus: LeadPacingBudget['pacingStatus'] = 'optimal';
  if (usedSec > totalTimeSec) {
    pacingStatus = 'over_budget';
  } else if (usedSec > totalTimeSec * 0.9) {
    pacingStatus = 'tight';
  }

  return {
    totalTimeSec,
    readingTimeSec: 360, // IFSC 6-min observation window prior to climbing
    clipCount,
    clipTimeSec,
    restCount,
    restTimeSec,
    climbingMoveTimeSec,
    secPerMove,
    pacingStatus,
  };
}

/**
 * IFSC Indoor Boulder (25 pts/boulder, 4 boulders = 100 pts) & Lead (0–100 pts)
 * competition simulator.
 */
export function simulateIfscCompetition(input: CompetitionSimInput): CompetitionSimResult {
  const readinessModifier = (input.readinessScore - 75) / 50; // -1.5 to +0.5
  const rfdBonus = (input.rfd200PctBw - 450) / 300; // centered around 450 %BW/s
  const cfBonus = (input.criticalForcePctBw - 50) / 15; // centered around 50 %BW

  // --- Boulder Simulation (4 boulders * 25 pts max) ---
  const roundGrades =
    input.boulderRoundGradesIrcra && input.boulderRoundGradesIrcra.length > 0
      ? input.boulderRoundGradesIrcra
      : DEFAULT_BOULDER_ROUND_BY_LEVEL[input.competitionLevel];

  let totalBoulderPts = 0;
  let sumTopProb = 0;
  let sumZoneProb = 0;
  let sumAttempts = 0;

  // Blend flash ability (65%) and max redpoint (35%) for 4-5 min IFSC round
  const effectiveBoulderAbility =
    0.65 * input.flashBoulderIrcra + 0.35 * input.boulderIrcra + readinessModifier * 0.6 + rfdBonus * 0.4;

  for (const problemIrcra of roundGrades) {
    const diff = effectiveBoulderAbility - problemIrcra;
    const topProb = sigmoid(diff * 0.95);
    const zoneProb = sigmoid((diff + 1.6) * 1.05);

    // Expected attempts if topped: 1 (flash) to ~4.5
    const expectedAttempts = Math.max(1, Math.min(5, 2.4 - diff * 0.65));

    // IFSC scoring: Top = 25 - 0.1 * (attempts - 1), Zone = 10 - 0.1 * (zoneAttempts - 1)
    const topPts = 25 - 0.1 * Math.max(0, expectedAttempts - 1);
    const zonePts = 10 - 0.1 * Math.max(0, expectedAttempts * 0.6 - 1);

    const expectedProblemPts =
      topProb * topPts + Math.max(0, zoneProb - topProb) * zonePts;

    totalBoulderPts += expectedProblemPts;
    sumTopProb += topProb;
    sumZoneProb += zoneProb;
    sumAttempts += expectedAttempts;
  }

  const nBoulders = roundGrades.length;
  const boulderExpectedScore = Number(
    Math.min(100, (totalBoulderPts / nBoulders) * 4).toFixed(1)
  );
  const boulderTopProbabilityPct = Number(((sumTopProb / nBoulders) * 100).toFixed(1));
  const boulderZoneProbabilityPct = Number(((sumZoneProb / nBoulders) * 100).toFixed(1));
  const boulderExpectedAttemptsPerTop = Number((sumAttempts / nBoulders).toFixed(2));

  // --- Lead Simulation (0–100 pts) ---
  const leadCruxIrcra = input.leadRouteCruxIrcra ?? DEFAULT_LEAD_CRUX_BY_LEVEL[input.competitionLevel];
  const effectiveLeadAbility =
    0.6 * input.onsightLeadIrcra + 0.4 * input.leadIrcra + readinessModifier * 0.5 + cfBonus * 0.7;

  const leadDiff = effectiveLeadAbility - leadCruxIrcra;
  const cruxPassProb = sigmoid(leadDiff * 0.9);

  // Highpoint %: base progression up to crux (~65%), plus crux + headwall (35%)
  const baseProgressPct = Math.max(30, Math.min(72, 58 + leadDiff * 6));
  const leadExpectedHighpointPct = Number(
    Math.min(100, baseProgressPct + cruxPassProb * 32).toFixed(1)
  );
  const leadExpectedScore = leadExpectedHighpointPct;

  const combinedExpectedScore = Number(
    (boulderExpectedScore + leadExpectedScore).toFixed(1)
  );

  // Projected rank percentile based on discipline & competition level
  const primaryScore =
    input.discipline === 'boulder'
      ? boulderExpectedScore
      : input.discipline === 'lead'
      ? leadExpectedScore
      : combinedExpectedScore / 2;

  const levelBar =
    input.competitionLevel === 'international'
      ? 62
      : input.competitionLevel === 'national'
      ? 55
      : 48;
  const projectedRankPercentile = Number(
    Math.max(5, Math.min(99, sigmoid((primaryScore - levelBar) / 14) * 100)).toFixed(1)
  );

  const keyInsights: string[] = [];
  if (input.boulderIrcra - input.flashBoulderIrcra >= 3) {
    keyInsights.push(
      'Boulder flash gap (>= 3 IRCRA grades) limits 4–5 min round efficiency; prioritize first-attempt beta reading.'
    );
  } else {
    keyInsights.push(
      `Strong boulder flash efficiency (${boulderExpectedAttemptsPerTop} avg attempts/top) supports high IFSC round scoring.`
    );
  }

  if (input.criticalForcePctBw < 48) {
    keyInsights.push(
      'Critical Force below 48% BW increases pump risk on 40+ move Lead routes; budget 2–3 strategic shake-out rests.'
    );
  } else {
    keyInsights.push(
      `High Critical Force (${input.criticalForcePctBw}% BW) supports sustained forearm recovery through the Lead crux.`
    );
  }

  if (input.readinessScore < 65) {
    keyInsights.push(
      'Low readiness score (< 65) is dampening projected execution; prioritize taper/sleep before round.'
    );
  }

  return {
    boulderExpectedScore,
    boulderTopProbabilityPct,
    boulderZoneProbabilityPct,
    boulderExpectedAttemptsPerTop,
    leadExpectedScore,
    leadExpectedHighpointPct,
    leadCruxPassProbabilityPct: Number((cruxPassProb * 100).toFixed(1)),
    combinedExpectedScore,
    projectedRankPercentile,
    keyInsights,
  };
}
