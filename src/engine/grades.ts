import type { GradeScale } from '../types/climbing';

/**
 * IRCRA (1–32) to Climbing Grade Scale Conversion
 * Based on Draper et al. (2015) IRCRA Position Statement.
 */

export interface IrcraGradeEntry {
  ircra: number;
  font: string;
  vScale: string;
  french: string;
  yds: string;
}

export const IRCRA_GRADE_TABLE: IrcraGradeEntry[] = [
  { ircra: 1, font: '3', vScale: 'VB', french: '1', yds: '5.1' },
  { ircra: 2, font: '3', vScale: 'VB', french: '2', yds: '5.2' },
  { ircra: 3, font: '3', vScale: 'VB', french: '3', yds: '5.3' },
  { ircra: 4, font: '3', vScale: 'VB', french: '4a', yds: '5.4' },
  { ircra: 5, font: '4-', vScale: 'VB', french: '4b', yds: '5.5' },
  { ircra: 6, font: '4', vScale: 'VB', french: '4c', yds: '5.6' },
  { ircra: 7, font: '4+', vScale: 'VB', french: '5a', yds: '5.7' },
  { ircra: 8, font: '4+', vScale: 'V0', french: '5a+', yds: '5.8' },
  { ircra: 9, font: '5-', vScale: 'V0', french: '5b', yds: '5.8' },
  { ircra: 10, font: '5', vScale: 'V1', french: '5c', yds: '5.9' },
  { ircra: 11, font: '5', vScale: 'V1', french: '5c+', yds: '5.9' },
  { ircra: 12, font: '5+', vScale: 'V2', french: '6a', yds: '5.10a' },
  { ircra: 13, font: '6A', vScale: 'V3', french: '6a+', yds: '5.10b' },
  { ircra: 14, font: '6A+', vScale: 'V3', french: '6b', yds: '5.10c' },
  { ircra: 15, font: '6B', vScale: 'V4', french: '6b+', yds: '5.10d' },
  { ircra: 16, font: '6B+', vScale: 'V4', french: '6c', yds: '5.11a' },
  { ircra: 17, font: '6C', vScale: 'V5', french: '6c+', yds: '5.11b' },
  { ircra: 18, font: '6C+', vScale: 'V5', french: '7a', yds: '5.11d' },
  { ircra: 19, font: '7A', vScale: 'V6', french: '7a+', yds: '5.12a' },
  { ircra: 20, font: '7A+', vScale: 'V7', french: '7b', yds: '5.12b' },
  { ircra: 21, font: '7B', vScale: 'V8', french: '7b+', yds: '5.12c' },
  { ircra: 22, font: '7B+', vScale: 'V8', french: '7c', yds: '5.12d' },
  { ircra: 23, font: '7C', vScale: 'V9', french: '7c+', yds: '5.13a' },
  { ircra: 24, font: '7C+', vScale: 'V10', french: '8a', yds: '5.13b' },
  { ircra: 25, font: '8A', vScale: 'V11', french: '8a+', yds: '5.13c' },
  { ircra: 26, font: '8A+', vScale: 'V12', french: '8b', yds: '5.13d' },
  { ircra: 27, font: '8B', vScale: 'V13', french: '8b+', yds: '5.14a' },
  { ircra: 28, font: '8B+', vScale: 'V14', french: '8c', yds: '5.14b' },
  { ircra: 29, font: '8C', vScale: 'V15', french: '8c+', yds: '5.14c' },
  { ircra: 30, font: '8C+', vScale: 'V16', french: '9a', yds: '5.14d' },
  { ircra: 31, font: '9A', vScale: 'V17', french: '9a+', yds: '5.15a' },
  { ircra: 32, font: '9A+', vScale: 'V18', french: '9b', yds: '5.15b' },
];

export function clampIrcra(ircra: number): number {
  if (!Number.isFinite(ircra)) return 1;
  return Math.max(1, Math.min(32, Math.round(ircra)));
}

export function ircraToGradeLabel(ircra: number, scale: GradeScale): string {
  const clamped = clampIrcra(ircra);
  const entry = IRCRA_GRADE_TABLE[clamped - 1];
  switch (scale) {
    case 'font':
      return entry.font;
    case 'v_scale':
      return entry.vScale;
    case 'french':
      return entry.french;
    case 'yds':
      return entry.yds;
  }
}

export function gradeLabelToIrcra(label: string, scale: GradeScale): number | null {
  const normalized = label.trim().toLowerCase();
  if (!normalized) return null;

  for (const entry of IRCRA_GRADE_TABLE) {
    let candidate: string;
    switch (scale) {
      case 'font':
        candidate = entry.font.toLowerCase();
        break;
      case 'v_scale':
        candidate = entry.vScale.toLowerCase();
        break;
      case 'french':
        candidate = entry.french.toLowerCase();
        break;
      case 'yds':
        candidate = entry.yds.toLowerCase();
        break;
    }
    if (candidate === normalized) {
      return entry.ircra;
    }
  }
  return null;
}

export function formatBoulderAndLead(
  boulderIrcra: number,
  leadIrcra: number,
  scale: GradeScale
): { boulder: string; lead: string } {
  // When user selects a boulder scale (font/v_scale), lead still formats in french/yds sensibly if needed,
  // or uses the requested scale directly when compatible.
  const boulderScale: GradeScale = scale === 'v_scale' || scale === 'font' ? scale : 'font';
  const leadScale: GradeScale = scale === 'yds' || scale === 'french' ? scale : 'french';

  return {
    boulder: ircraToGradeLabel(boulderIrcra, boulderScale),
    lead: ircraToGradeLabel(leadIrcra, leadScale),
  };
}

export interface FlashRedpointAnalysis {
  boulderDeltaIrcra: number;
  leadDeltaIrcra: number;
  boulderFlashRatio: number;
  leadOnsightRatio: number;
  technicalEfficiencyRating: 'high' | 'balanced' | 'project_heavy';
  summary: string;
}

/**
 * Analyzes the gap between flash/onsight ability and max redpoint ability.
 * Smaller delta (1–2 IRCRA grades) indicates strong onsight/flash execution and movement literacy.
 * Larger delta (>= 4 IRCRA grades) indicates strong projecting/limit strength but room to improve route reading & flash efficiency.
 */
export function analyzeFlashRedpointDelta(params: {
  currentBoulderIrcra: number;
  flashBoulderIrcra: number;
  currentLeadIrcra: number;
  onsightLeadIrcra: number;
}): FlashRedpointAnalysis {
  const boulderDeltaIrcra = Math.max(0, params.currentBoulderIrcra - params.flashBoulderIrcra);
  const leadDeltaIrcra = Math.max(0, params.currentLeadIrcra - params.onsightLeadIrcra);

  const boulderFlashRatio =
    params.currentBoulderIrcra > 0
      ? Number((params.flashBoulderIrcra / params.currentBoulderIrcra).toFixed(3))
      : 0;
  const leadOnsightRatio =
    params.currentLeadIrcra > 0
      ? Number((params.onsightLeadIrcra / params.currentLeadIrcra).toFixed(3))
      : 0;

  const avgDelta = (boulderDeltaIrcra + leadDeltaIrcra) / 2;

  let technicalEfficiencyRating: FlashRedpointAnalysis['technicalEfficiencyRating'] = 'balanced';
  let summary = 'Balanced flash/onsight-to-redpoint gap (2–3 IRCRA grades).';

  if (avgDelta <= 2.0) {
    technicalEfficiencyRating = 'high';
    summary =
      'High movement literacy and route-reading efficiency: flash/onsight level sits within 2 IRCRA grades of redpoint.';
  } else if (avgDelta >= 4.0) {
    technicalEfficiencyRating = 'project_heavy';
    summary =
      'Wide flash/onsight-to-redpoint gap (>= 4 IRCRA grades): prioritize onsight/flash volume, visualization, and first-attempt execution.';
  }

  return {
    boulderDeltaIrcra,
    leadDeltaIrcra,
    boulderFlashRatio,
    leadOnsightRatio,
    technicalEfficiencyRating,
    summary,
  };
}
