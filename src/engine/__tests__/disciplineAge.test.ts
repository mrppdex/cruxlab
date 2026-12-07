import { describe, expect, it } from 'vitest';
import { NORMATIVE_BENCHMARKS } from '../../data/benchmarks';
import {
  DEMO_ATHLETE,
  DEMO_BENCHMARKS,
  DEMO_SESSION_LOGS,
} from '../../data/demoAthlete';
import { getStudiesByIds } from '../../data/researchLibrary';
import type {
  AthleteProfile,
  DailyReadiness,
  PeriodizationModel,
  PlannedSession,
  TrainingGoal,
} from '../../types/climbing';
import { computeEwmaAcwrSeries } from '../loadModel';
import { autoRegulateTodaySession, generateTrainingPlan } from '../planner';
import { computeGapAnalysis, computePillarScores } from '../profiler';
import {
  assessYouthAndFemaleSafety,
  PROHIBITED_WEIGHT_LOSS_TERMS,
} from '../safetyGuardrails';

const ADULT_BOULDERER: AthleteProfile = {
  ...DEMO_ATHLETE,
  id: 'athlete-adult-28',
  name: 'Alex Rivera',
  age: 28,
  sex: 'male',
  heightCm: 178,
  weightKg: 72,
  sittingHeightCm: undefined,
  yearsClimbing: 7,
  trainingHoursPerWeek: 9,
  preferredTrainingDays: [0, 2, 4, 5],
  primaryDiscipline: 'boulder',
  currentBoulderIrcra: 23, // 7C / V9
  currentLeadIrcra: 18, // 7a (rarely leads)
  flashBoulderIrcra: 20,
  onsightLeadIrcra: 15,
  injuryNotes: '',
  menarcheAge: undefined,
};

const MASTERS_CLIMBER: AthleteProfile = {
  ...DEMO_ATHLETE,
  id: 'athlete-masters-48',
  name: 'Martin Novak',
  age: 48,
  sex: 'male',
  heightCm: 176,
  weightKg: 74,
  sittingHeightCm: undefined,
  yearsClimbing: 15,
  trainingHoursPerWeek: 7,
  preferredTrainingDays: [0, 2, 4],
  primaryDiscipline: 'lead',
  currentBoulderIrcra: 19,
  currentLeadIrcra: 23,
  flashBoulderIrcra: 16,
  onsightLeadIrcra: 20,
  injuryNotes: 'History of right A2 pulley strain (2 years ago); warms up thoroughly.',
  menarcheAge: undefined,
};

const YOUTH_CIRCA_PHV: AthleteProfile = {
  ...DEMO_ATHLETE,
  id: 'athlete-youth-14',
  name: 'Sam Patel',
  age: 14,
  sex: 'male',
  heightCm: 160,
  weightKg: 49,
  sittingHeightCm: undefined,
  yearsClimbing: 4,
  trainingHoursPerWeek: 10,
  preferredTrainingDays: [0, 2, 4, 5],
  primaryDiscipline: 'combined',
  injuryNotes: '',
  menarcheAge: undefined,
};

const ALL_MODELS: PeriodizationModel[] = ['block', 'conjugate', 'linear'];
const DAY_COUNTS = [3, 4, 5, 6] as const;

describe('discipline-specific plan generation (boulder-only & lead-only)', () => {
  it('generates ZERO lead sessions in boulder-only 3, 4, 5, and 6-day plans across all periodization models', () => {
    const safety = assessYouthAndFemaleSafety(ADULT_BOULDERER, []);

    for (const model of ALL_MODELS) {
      for (const sessionsPerWeek of DAY_COUNTS) {
        const goal: TrainingGoal = {
          id: `goal-boulder-${model}-${sessionsPerWeek}d`,
          type: 'difficulty_grade',
          discipline: 'boulder',
          targetBoulderIrcra: 25,
          targetLeadIrcra: 18,
          targetDate: '2027-04-18',
          weeksAvailable: 12,
          sessionsPerWeek,
          preferredTrainingDays: Array.from({ length: sessionsPerWeek }, (_, i) => i),
          preferredModel: model,
        };

        const plan = generateTrainingPlan({
          athlete: ADULT_BOULDERER,
          goal,
          safety,
          latestBenchmark: DEMO_BENCHMARKS[1],
        });

        expect(plan.selectedModel).toBe(model);
        expect(plan.weeks).toHaveLength(12);

        const allSessions = plan.weeks.flatMap((w) => w.sessions);
        expect(allSessions.length).toBe(12 * sessionsPerWeek);

        // ZERO lead sessions and ZERO lead_climbing blocks
        for (const session of allSessions) {
          expect(session.discipline).not.toBe('lead');
          for (const block of session.blocks) {
            expect(block.category).not.toBe('lead_climbing');
          }
          // Adult plans must never use youth growth-plate wording
          for (const note of session.safetyNotes) {
            expect(note.toLowerCase()).not.toContain('growing joints');
            expect(note.toLowerCase()).not.toContain('growth-safe');
          }
        }

        // Must schedule real boulder sessions
        expect(allSessions.some((s) => s.discipline === 'boulder')).toBe(true);

        // Verify all cited study IDs resolve cleanly in RESEARCH_LIBRARY
        const studyIds = Array.from(new Set(allSessions.flatMap((s) => s.studyIds)));
        expect(getStudiesByIds(studyIds)).toHaveLength(studyIds.length);
      }
    }
  });

  it('generates ZERO lead sessions in boulder-only competition plans across all models & day counts', () => {
    const safety = assessYouthAndFemaleSafety(ADULT_BOULDERER, []);

    for (const model of ALL_MODELS) {
      for (const sessionsPerWeek of DAY_COUNTS) {
        const goal: TrainingGoal = {
          id: `goal-boulder-comp-${model}-${sessionsPerWeek}d`,
          type: 'competition',
          discipline: 'boulder',
          targetBoulderIrcra: 25,
          competitionName: 'National Bouldering Open',
          competitionLevel: 'national',
          targetDate: '2027-04-18',
          weeksAvailable: 12,
          sessionsPerWeek,
          preferredTrainingDays: Array.from({ length: sessionsPerWeek }, (_, i) => i),
          preferredModel: model,
          tuneUpCompDates: ['2027-03-14'],
        };

        const plan = generateTrainingPlan({
          athlete: ADULT_BOULDERER,
          goal,
          safety,
          latestBenchmark: DEMO_BENCHMARKS[1],
        });

        const allSessions = plan.weeks.flatMap((w) => w.sessions);
        for (const session of allSessions) {
          expect(session.discipline).not.toBe('lead');
          for (const block of session.blocks) {
            expect(block.category).not.toBe('lead_climbing');
          }
        }
        expect(allSessions.some((s) => s.discipline === 'competition')).toBe(true);
      }
    }
  });

  it('generates lead-focused plans with ZERO boulder sessions in lead-only 3, 4, 5, and 6-day plans across all models', () => {
    const safety = assessYouthAndFemaleSafety(MASTERS_CLIMBER, []);

    for (const model of ALL_MODELS) {
      for (const sessionsPerWeek of DAY_COUNTS) {
        const goal: TrainingGoal = {
          id: `goal-lead-${model}-${sessionsPerWeek}d`,
          type: 'difficulty_grade',
          discipline: 'lead',
          targetBoulderIrcra: 19,
          targetLeadIrcra: 25,
          targetDate: '2027-04-18',
          weeksAvailable: 12,
          sessionsPerWeek,
          preferredTrainingDays: Array.from({ length: sessionsPerWeek }, (_, i) => i),
          preferredModel: model,
        };

        const plan = generateTrainingPlan({
          athlete: MASTERS_CLIMBER,
          goal,
          safety,
          latestBenchmark: DEMO_BENCHMARKS[1],
        });

        const allSessions = plan.weeks.flatMap((w) => w.sessions);
        const leadSessions = allSessions.filter((s) => s.discipline === 'lead');
        const boulderSessions = allSessions.filter((s) => s.discipline === 'boulder');

        expect(boulderSessions).toHaveLength(0);
        expect(leadSessions.length).toBeGreaterThan(allSessions.length * 0.4);

        // Verify all cited study IDs resolve cleanly
        const studyIds = Array.from(new Set(allSessions.flatMap((s) => s.studyIds)));
        expect(getStudiesByIds(studyIds)).toHaveLength(studyIds.length);

        // Verify 6-day tendon spacing invariant holds for lead-only too
        if (sessionsPerWeek === 6) {
          for (const week of plan.weeks) {
            let consecutiveHigh = 0;
            for (const session of week.sessions) {
              const isHighFinger =
                session.discipline !== 'recovery' &&
                (session.discipline === 'strength' ||
                  session.discipline === 'competition' ||
                  session.targetRpe >= 7.5);
              if (isHighFinger) {
                consecutiveHigh += 1;
                expect(consecutiveHigh).toBeLessThan(3);
              } else {
                consecutiveHigh = 0;
              }
            }
          }
        }
      }
    }
  });
});

describe('discipline-specific & sex-adjusted profiler / gap analysis', () => {
  it('uses boulder weights, boulder IRCRA, and flash ratio for boulder-only gap analysis', () => {
    const benchmark = DEMO_BENCHMARKS[1];
    const boulderGap = computeGapAnalysis(ADULT_BOULDERER, benchmark, 24, 'boulder');
    const leadGap = computeGapAnalysis(ADULT_BOULDERER, benchmark, 24, 'lead');

    // Boulder-only physicalVsTechnicalDelta compares predictedBoulderIrcra vs currentBoulderIrcra (23)
    expect(boulderGap.physicalVsTechnicalDelta).toBeCloseTo(
      boulderGap.predictedBoulderIrcra - ADULT_BOULDERER.currentBoulderIrcra,
      2,
    );

    // Lead-only physicalVsTechnicalDelta compares predictedLeadIrcra vs currentLeadIrcra (18)
    expect(leadGap.physicalVsTechnicalDelta).toBeCloseTo(
      leadGap.predictedLeadIrcra - ADULT_BOULDERER.currentLeadIrcra,
      2,
    );
    expect(boulderGap.physicalVsTechnicalDelta).not.toBeCloseTo(
      leadGap.physicalVsTechnicalDelta,
      1,
    );

    // ROI weights reflect boulder vs lead weighting:
    // Max Finger MVC & RFD 200ms have higher ROI in boulder; Critical Force has higher ROI in lead
    const boulderMaxFinger = boulderGap.limiters.find((l) => l.pillar === 'Max Finger MVC')!;
    const leadMaxFinger = leadGap.limiters.find((l) => l.pillar === 'Max Finger MVC')!;
    const boulderRfd = boulderGap.limiters.find((l) => l.pillar === 'RFD 200ms')!;
    const leadRfd = leadGap.limiters.find((l) => l.pillar === 'RFD 200ms')!;
    const boulderCf = boulderGap.limiters.find((l) => l.pillar === 'Critical Force')!;
    const leadCf = leadGap.limiters.find((l) => l.pillar === 'Critical Force')!;

    expect(boulderMaxFinger.roiGradeGainPer10Pct).toBeGreaterThan(
      leadMaxFinger.roiGradeGainPer10Pct,
    );
    expect(boulderRfd.roiGradeGainPer10Pct).toBeGreaterThan(leadRfd.roiGradeGainPer10Pct);
    expect(leadCf.roiGradeGainPer10Pct).toBeGreaterThan(boulderCf.roiGradeGainPer10Pct);
  });

  it('uses onsightLeadIrcra / currentLeadIrcra (vs 0.88 target) for lead movement efficiency and flashBoulderIrcra for boulder', () => {
    const benchmark = DEMO_BENCHMARKS[1];
    const strongOnsightLead: AthleteProfile = {
      ...MASTERS_CLIMBER,
      currentLeadIrcra: 24,
      onsightLeadIrcra: 21, // 0.875 ratio (~0.88 target)
      currentBoulderIrcra: 20,
      flashBoulderIrcra: 12, // poor boulder flash
    };
    const weakOnsightLead: AthleteProfile = {
      ...strongOnsightLead,
      onsightLeadIrcra: 15, // 0.625 ratio
    };

    const strongLeadPillars = computePillarScores(strongOnsightLead, benchmark, 24, 'lead');
    const weakLeadPillars = computePillarScores(weakOnsightLead, benchmark, 24, 'lead');
    const boulderPillars = computePillarScores(strongOnsightLead, benchmark, 20, 'boulder');

    const strongLeadMove = strongLeadPillars.find((p) => p.key === 'movement_flash')!;
    const weakLeadMove = weakLeadPillars.find((p) => p.key === 'movement_flash')!;
    const boulderMove = boulderPillars.find((p) => p.key === 'movement_flash')!;

    expect(strongLeadMove.athleteValue).toBeGreaterThan(weakLeadMove.athleteValue);
    // Changing onsightLeadIrcra does NOT change boulder movement score
    const boulderPillars2 = computePillarScores(weakOnsightLead, benchmark, 20, 'boulder');
    expect(boulderPillars2.find((p) => p.key === 'movement_flash')!.athleteValue).toBe(
      boulderMove.athleteValue,
    );
  });

  it('falls back to athlete.primaryDiscipline when disciplineOverride is omitted', () => {
    const benchmark = DEMO_BENCHMARKS[1];
    const implicitBoulder = computeGapAnalysis(ADULT_BOULDERER, benchmark, 24);
    const explicitBoulder = computeGapAnalysis(ADULT_BOULDERER, benchmark, 24, 'boulder');
    expect(implicitBoulder).toEqual(explicitBoulder);

    const implicitLead = computeGapAnalysis(MASTERS_CLIMBER, benchmark, 24);
    const explicitLead = computeGapAnalysis(MASTERS_CLIMBER, benchmark, 24, 'lead');
    expect(implicitLead).toEqual(explicitLead);
  });

  it('applies ~1.10x physical norm multiplier for male athletes while leaving female norms 100% unchanged', () => {
    const benchmark = DEMO_BENCHMARKS[1];
    const targetIrcra = 23;
    const baseNorm = NORMATIVE_BENCHMARKS.find((n) => n.ircra === targetIrcra)!;

    const femalePillars = computePillarScores(DEMO_ATHLETE, benchmark, targetIrcra, 'combined');
    const maleClone: AthleteProfile = { ...DEMO_ATHLETE, sex: 'male' };
    const malePillars = computePillarScores(maleClone, benchmark, targetIrcra, 'combined');

    // Female norms exact match to NORMATIVE_BENCHMARKS
    expect(femalePillars.find((p) => p.key === 'max_finger_mvc')!.targetNormValue).toBe(
      baseNorm.femaleMaxHangPctBw,
    );
    expect(femalePillars.find((p) => p.key === 'critical_force')!.targetNormValue).toBe(
      baseNorm.femaleCfPctBw,
    );
    expect(femalePillars.find((p) => p.key === 'pulling_power')!.targetNormValue).toBe(
      baseNorm.femalePullupPctBw,
    );

    // Male physical norms scaled by 1.10x; movement_flash stays sex-neutral
    expect(malePillars.find((p) => p.key === 'max_finger_mvc')!.targetNormValue).toBeCloseTo(
      baseNorm.femaleMaxHangPctBw * 1.1,
      1,
    );
    expect(malePillars.find((p) => p.key === 'critical_force')!.targetNormValue).toBeCloseTo(
      baseNorm.femaleCfPctBw * 1.1,
      1,
    );
    expect(malePillars.find((p) => p.key === 'pulling_power')!.targetNormValue).toBeCloseTo(
      baseNorm.femalePullupPctBw * 1.1,
      1,
    );
    expect(malePillars.find((p) => p.key === 'movement_flash')!.targetNormValue).toBe(
      baseNorm.femaleFlashRatePct,
    );
  });
});

describe('age-stratified safety guardrails (Youth <19, Adult 19-34, Masters 35+)', () => {
  it('classifies Adult (28y) with post_phv, zero PHV blocks, low risk, and adult-tendon-recovery info rule', () => {
    const safety = assessYouthAndFemaleSafety(ADULT_BOULDERER, []);

    expect(safety.ageGroup).toBe('adult');
    expect(safety.isYouth).toBe(false);
    expect(safety.isMasters).toBe(false);
    expect(safety.phvStatus).toBe('post_phv');
    expect(safety.epiphysealRiskLevel).toBe('low');
    expect(safety.redsGuardrailActive).toBe(false);
    expect(safety.blockedModalities).not.toContain('weighted_campus_double_dyno');
    expect(safety.blockedModalities).not.toContain('max_full_crimp_hang');
    expect(safety.blockedModalities).not.toContain('added_weight_campus');

    const adultRule = safety.activeRules.find((r) => r.id === 'adult-tendon-recovery');
    expect(adultRule).toBeDefined();
    expect(adultRule?.severity).toBe('info');
    expect(safety.activeRules.some((r) => r.id === 'phv-epiphyseal-protection')).toBe(false);
    expect(safety.activeRules.some((r) => r.id === 'youth-epiphyseal-monitoring')).toBe(false);

    // Adult female or high-volume (>=14h/wk) keeps IOC 2023 REDs safeguard active
    const adultFemale = assessYouthAndFemaleSafety(
      { ...ADULT_BOULDERER, sex: 'female' },
      [],
    );
    expect(adultFemale.redsGuardrailActive).toBe(true);
    expect(adultFemale.activeRules.some((r) => r.id === 'ioc-2023-reds-safeguard')).toBe(true);

    const adultHighVol = assessYouthAndFemaleSafety(
      { ...ADULT_BOULDERER, trainingHoursPerWeek: 15 },
      [],
    );
    expect(adultHighVol.redsGuardrailActive).toBe(true);
  });

  it('classifies Masters (48y) with zero PHV blocks, warning masters-tendon-longevity rule, and risk bump on injury history or amber readiness', () => {
    const safetyWithHistory = assessYouthAndFemaleSafety(MASTERS_CLIMBER, []);

    expect(safetyWithHistory.ageGroup).toBe('masters');
    expect(safetyWithHistory.isYouth).toBe(false);
    expect(safetyWithHistory.isMasters).toBe(true);
    expect(safetyWithHistory.phvStatus).toBe('post_phv');
    expect(safetyWithHistory.blockedModalities).not.toContain('weighted_campus_double_dyno');
    expect(safetyWithHistory.blockedModalities).not.toContain('max_full_crimp_hang');

    const mastersRule = safetyWithHistory.activeRules.find(
      (r) => r.id === 'masters-tendon-longevity',
    );
    expect(mastersRule).toBeDefined();
    expect(mastersRule?.severity).toBe('warning');
    expect(mastersRule?.detail).toContain('48-72h');
    expect(mastersRule?.detail).toContain('15-20 min');
    expect(mastersRule?.detail.toLowerCase()).toContain('collagen');

    // Age >= 45 with injury history bumps risk level to at least moderate
    expect(safetyWithHistory.epiphysealRiskLevel).toBe('moderate');

    // Healthy 48y with no injury notes & green readiness stays low
    const healthyMasters = assessYouthAndFemaleSafety(
      { ...MASTERS_CLIMBER, injuryNotes: '' },
      [],
    );
    expect(healthyMasters.epiphysealRiskLevel).toBe('low');

    // Age 38 masters gets info severity for masters-tendon-longevity
    const youngerMasters = assessYouthAndFemaleSafety(
      { ...MASTERS_CLIMBER, age: 38, injuryNotes: '' },
      [],
    );
    expect(youngerMasters.ageGroup).toBe('masters');
    expect(youngerMasters.isMasters).toBe(true);
    expect(
      youngerMasters.activeRules.find((r) => r.id === 'masters-tendon-longevity')?.severity,
    ).toBe('info');
  });

  it('retains full PHV growth-plate blocks and youth ageGroup for Youth (14y circa-PHV)', () => {
    const loadSeries = computeEwmaAcwrSeries(DEMO_SESSION_LOGS);
    const safety = assessYouthAndFemaleSafety(YOUTH_CIRCA_PHV, loadSeries);

    expect(safety.ageGroup).toBe('youth');
    expect(safety.isYouth).toBe(true);
    expect(safety.isMasters).toBe(false);
    expect(safety.phvStatus).toBe('circa_phv');
    expect(safety.epiphysealRiskLevel).toBe('high');
    expect(safety.redsGuardrailActive).toBe(true);
    expect(safety.blockedModalities).toContain('weighted_campus_double_dyno');
    expect(safety.blockedModalities).toContain('max_full_crimp_hang');
    expect(safety.blockedModalities).toContain('added_weight_campus');
    expect(safety.activeRules.some((r) => r.id === 'phv-epiphyseal-protection')).toBe(true);
  });

  it('uses Tendon-safe swap wording for adult/masters and Growth-safe swap wording only for youth', () => {
    const fullCrimpSession: PlannedSession = {
      id: 'sess-full-crimp',
      dayOfWeek: 0,
      dayLabel: 'Mon',
      discipline: 'strength',
      title: 'Heavy Finger Session',
      focus: 'Max finger recruitment',
      targetDurationMin: 60,
      targetRpe: 8.5,
      estimatedSrpe: 510,
      estimatedFingerLoad: 459,
      blocks: [
        {
          id: 'blk-fc',
          name: 'Full-Crimp Limit Hangs',
          category: 'finger_strength',
          durationMin: 25,
          sets: 5,
          reps: 1,
          workSec: 10,
          restSec: 180,
          intensityPctMvc: 90,
          edgeMm: 18,
          gripType: 'full_crimp',
          targetRpe: 8.5,
          instructions: 'Hang on 18mm edge.',
          studyIds: ['lopez_rivera_2012'],
        },
      ],
      safetyNotes: [],
      studyIds: ['lopez_rivera_2012'],
    };

    const amberReadiness: DailyReadiness = {
      date: '2026-12-07',
      sleepQuality: 3,
      fingerStiffness: 2,
      skinCondition: 3,
      motivation: 3,
      soreness: 3,
      readinessZone: 'amber',
      score: 52,
    };

    // Youth gets Growth-safe swap
    const youthSafety = assessYouthAndFemaleSafety(YOUTH_CIRCA_PHV, []);
    const youthSession = autoRegulateTodaySession(fullCrimpSession, youthSafety);
    expect(youthSession.blocks[0].gripType).toBe('half_crimp');
    expect(youthSession.safetyNotes.some((n) => n.includes('Growth-safe swap'))).toBe(true);
    expect(youthSession.blocks[0].instructions).toContain('Growth-safe swap');

    // Masters with cross-app/ACWR finger block gets Tendon-safe swap (NEVER Growth-safe swap)
    const mastersSafety = assessYouthAndFemaleSafety(MASTERS_CLIMBER, [], amberReadiness);
    const mastersWithFingerBlock = {
      ...mastersSafety,
      blockedModalities: [...mastersSafety.blockedModalities, 'high_intensity_finger_loading'],
    };
    const mastersSession = autoRegulateTodaySession(
      fullCrimpSession,
      mastersWithFingerBlock,
      amberReadiness,
    );
    expect(mastersSession.blocks[0].gripType).toBe('half_crimp');
    expect(mastersSession.safetyNotes.some((n) => n.includes('Tendon-safe swap'))).toBe(true);
    expect(mastersSession.safetyNotes.some((n) => n.includes('Growth-safe swap'))).toBe(false);
    expect(mastersSession.blocks[0].instructions).toContain('Tendon-safe swap');
    expect(mastersSession.blocks[0].instructions).not.toContain('Growth-safe swap');

    // Ensure no prohibited weight-loss language appears in any generated rule text
    const allRuleTexts = [
      ...assessYouthAndFemaleSafety(ADULT_BOULDERER, []).activeRules,
      ...mastersSafety.activeRules,
      ...youthSafety.activeRules,
    ]
      .map((r) => `${r.title} ${r.detail}`)
      .join(' ')
      .toLowerCase();
    for (const term of PROHIBITED_WEIGHT_LOSS_TERMS) {
      expect(allRuleTexts).not.toContain(term);
    }
  });
});
