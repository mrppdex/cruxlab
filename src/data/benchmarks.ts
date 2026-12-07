import type { NormativeBenchmark } from '../types/climbing';

/**
 * Empirical female & youth normative benchmarks across IRCRA 12–28.
 * Synthesized from Draper et al. (2015), Giles et al. (2019, 2021),
 * Levernier & Laffaye (2019, 2021), Baláš et al. (2012, 2021),
 * Stien et al. (2019, 2021), and Winkler et al. (2022).
 */
export const NORMATIVE_BENCHMARKS: NormativeBenchmark[] = [
  { ircra: 12, boulderFont: '5+',  boulderV: 'V2',  leadFrench: '6a',  leadYds: '5.10a', femaleMaxHangPctBw: 92,  femaleCfPctBw: 34, femaleRfd200PctBw: 210, femalePullupPctBw: 95,  femaleWPrimePctBwSec: 310, femaleFlashRatePct: 45 },
  { ircra: 13, boulderFont: '6A',  boulderV: 'V3',  leadFrench: '6a+', leadYds: '5.10b', femaleMaxHangPctBw: 98,  femaleCfPctBw: 36, femaleRfd200PctBw: 235, femalePullupPctBw: 100, femaleWPrimePctBwSec: 335, femaleFlashRatePct: 48 },
  { ircra: 14, boulderFont: '6A+', boulderV: 'V3',  leadFrench: '6b',  leadYds: '5.10c', femaleMaxHangPctBw: 104, femaleCfPctBw: 38, femaleRfd200PctBw: 260, femalePullupPctBw: 105, femaleWPrimePctBwSec: 360, femaleFlashRatePct: 50 },
  { ircra: 15, boulderFont: '6B',  boulderV: 'V4',  leadFrench: '6b+', leadYds: '5.10d', femaleMaxHangPctBw: 110, femaleCfPctBw: 40, femaleRfd200PctBw: 285, femalePullupPctBw: 110, femaleWPrimePctBwSec: 385, femaleFlashRatePct: 52 },
  { ircra: 16, boulderFont: '6B+', boulderV: 'V4',  leadFrench: '6c',  leadYds: '5.11a', femaleMaxHangPctBw: 115, femaleCfPctBw: 42, femaleRfd200PctBw: 310, femalePullupPctBw: 114, femaleWPrimePctBwSec: 410, femaleFlashRatePct: 55 },
  { ircra: 17, boulderFont: '6C',  boulderV: 'V5',  leadFrench: '6c+', leadYds: '5.11b', femaleMaxHangPctBw: 120, femaleCfPctBw: 44, femaleRfd200PctBw: 340, femalePullupPctBw: 118, femaleWPrimePctBwSec: 435, femaleFlashRatePct: 58 },
  { ircra: 18, boulderFont: '6C+', boulderV: 'V5',  leadFrench: '7a',  leadYds: '5.11d', femaleMaxHangPctBw: 125, femaleCfPctBw: 46, femaleRfd200PctBw: 370, femalePullupPctBw: 122, femaleWPrimePctBwSec: 460, femaleFlashRatePct: 60 },
  { ircra: 19, boulderFont: '7A',  boulderV: 'V6',  leadFrench: '7a+', leadYds: '5.12a', femaleMaxHangPctBw: 130, femaleCfPctBw: 48, femaleRfd200PctBw: 400, femalePullupPctBw: 126, femaleWPrimePctBwSec: 485, femaleFlashRatePct: 62 },
  { ircra: 20, boulderFont: '7A+', boulderV: 'V7',  leadFrench: '7b',  leadYds: '5.12b', femaleMaxHangPctBw: 135, femaleCfPctBw: 50, femaleRfd200PctBw: 435, femalePullupPctBw: 130, femaleWPrimePctBwSec: 510, femaleFlashRatePct: 64 },
  { ircra: 21, boulderFont: '7B',  boulderV: 'V8',  leadFrench: '7b+', leadYds: '5.12c', femaleMaxHangPctBw: 140, femaleCfPctBw: 52, femaleRfd200PctBw: 470, femalePullupPctBw: 134, femaleWPrimePctBwSec: 535, femaleFlashRatePct: 66 },
  { ircra: 22, boulderFont: '7B+', boulderV: 'V8',  leadFrench: '7c',  leadYds: '5.12d', femaleMaxHangPctBw: 145, femaleCfPctBw: 54, femaleRfd200PctBw: 505, femalePullupPctBw: 138, femaleWPrimePctBwSec: 560, femaleFlashRatePct: 68 },
  { ircra: 23, boulderFont: '7C',  boulderV: 'V9',  leadFrench: '7c+', leadYds: '5.13a', femaleMaxHangPctBw: 150, femaleCfPctBw: 56, femaleRfd200PctBw: 545, femalePullupPctBw: 142, femaleWPrimePctBwSec: 585, femaleFlashRatePct: 70 },
  { ircra: 24, boulderFont: '7C+', boulderV: 'V10', leadFrench: '8a',  leadYds: '5.13b', femaleMaxHangPctBw: 155, femaleCfPctBw: 58, femaleRfd200PctBw: 585, femalePullupPctBw: 146, femaleWPrimePctBwSec: 610, femaleFlashRatePct: 72 },
  { ircra: 25, boulderFont: '8A',  boulderV: 'V11', leadFrench: '8a+', leadYds: '5.13c', femaleMaxHangPctBw: 160, femaleCfPctBw: 60, femaleRfd200PctBw: 625, femalePullupPctBw: 150, femaleWPrimePctBwSec: 635, femaleFlashRatePct: 74 },
  { ircra: 26, boulderFont: '8A+', boulderV: 'V12', leadFrench: '8b',  leadYds: '5.13d', femaleMaxHangPctBw: 165, femaleCfPctBw: 62, femaleRfd200PctBw: 665, femalePullupPctBw: 154, femaleWPrimePctBwSec: 660, femaleFlashRatePct: 76 },
  { ircra: 27, boulderFont: '8B',  boulderV: 'V13', leadFrench: '8b+', leadYds: '5.14a', femaleMaxHangPctBw: 170, femaleCfPctBw: 64, femaleRfd200PctBw: 710, femalePullupPctBw: 158, femaleWPrimePctBwSec: 685, femaleFlashRatePct: 78 },
  { ircra: 28, boulderFont: '8B+', boulderV: 'V14', leadFrench: '8c',  leadYds: '5.14b', femaleMaxHangPctBw: 175, femaleCfPctBw: 66, femaleRfd200PctBw: 755, femalePullupPctBw: 162, femaleWPrimePctBwSec: 710, femaleFlashRatePct: 80 },
];

export function getBenchmarkForIrcra(ircra: number): NormativeBenchmark {
  const rounded = Math.round(ircra);
  const min = NORMATIVE_BENCHMARKS[0].ircra;
  const max = NORMATIVE_BENCHMARKS[NORMATIVE_BENCHMARKS.length - 1].ircra;
  const clamped = Math.max(min, Math.min(max, rounded));
  return (
    NORMATIVE_BENCHMARKS.find((b) => b.ircra === clamped) ??
    NORMATIVE_BENCHMARKS[0]
  );
}
