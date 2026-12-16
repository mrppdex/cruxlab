import { describe, expect, it } from 'vitest';
import {
  DEMO_ATHLETE,
  DEMO_BENCHMARKS,
  DEMO_GOAL,
  DEMO_READINESS_LOGS,
  DEMO_SESSION_LOGS,
} from '../../data/demoAthlete';
import { getStudiesByIds } from '../../data/researchLibrary';
import type { AthleteProfile, TrainingGoal } from '../../types/climbing';
import { computeEwmaAcwrSeries } from '../loadModel';
import {
  autoRegulateTodaySession,
  generateTrainingPlan,
  selectPeriodizationModel,
} from '../planner';
import {
  assessYouthAndFemaleSafety,
  checkFingerRecoveryWindow,
  computeReadinessScore,
  PROHIBITED_WEIGHT_LOSS_TERMS,
} from '../safetyGuardrails';

describe('safetyGuardrails & youth/female protection', () => {
  it('blocks full-crimp max hangs and weighted campus double-dynos for circa-PHV / age < 16 athletes', () => {
    const circaPhvAthlete: AthleteProfile = {
      ...DEMO_ATHLETE,
      id: 'athlete-circa-phv',
      age: 11.8,
      heightCm: 150,
      sittingHeightCm: undefined,
    };

    const loadSeries = computeEwmaAcwrSeries(DEMO_SESSION_LOGS);
    const safety = assessYouthAndFemaleSafety(circaPhvAthlete, loadSeries);

    expect(safety.phvStatus).toBe('circa_phv');
    expect(safety.epiphysealRiskLevel).toBe('high');
    expect(safety.redsGuardrailActive).toBe(true);
    expect(safety.blockedModalities).toContain('weighted_campus_double_dyno');
    expect(safety.blockedModalities).toContain('max_full_crimp_hang');

    const boulderGoal: TrainingGoal = {
      id: 'goal-phv-boulder',
      type: 'difficulty_grade',
      discipline: 'boulder',
      targetBoulderIrcra: 24,
      targetDate: '2027-02-28',
      weeksAvailable: 8,
      sessionsPerWeek: 4,
      preferredModel: 'auto',
    };

    const plan = generateTrainingPlan({
      athlete: circaPhvAthlete,
      goal: boulderGoal,
      safety,
      latestBenchmark: DEMO_BENCHMARKS[1],
    });

    for (const week of plan.weeks) {
      for (const session of week.sessions) {
        for (const block of session.blocks) {
          expect(block.gripType).not.toBe('full_crimp');
          expect(block.name.toLowerCase()).not.toContain('double-dyno');
          expect(block.name.toLowerCase()).not.toContain('campus');
        }
      }
    }
  });

  it('never prescribes weight loss or caloric deficits across generated plans', () => {
    const loadSeries = computeEwmaAcwrSeries(DEMO_SESSION_LOGS);
    const safety = assessYouthAndFemaleSafety(DEMO_ATHLETE, loadSeries);

    const plan = generateTrainingPlan({
      athlete: DEMO_ATHLETE,
      goal: DEMO_GOAL,
      safety,
      latestBenchmark: DEMO_BENCHMARKS[1],
    });

    const allTexts: string[] = [
      plan.modelRationale,
      ...safety.activeRules.map((r) => `${r.title} ${r.detail}`),
    ];
    for (const week of plan.weeks) {
      for (const session of week.sessions) {
        allTexts.push(session.title, session.focus, ...session.safetyNotes);
        for (const block of session.blocks) {
          allTexts.push(block.name, block.instructions);
        }
      }
    }

    const combined = allTexts.join(' ').toLowerCase();
    for (const term of PROHIBITED_WEIGHT_LOSS_TERMS) {
      expect(combined).not.toContain(term);
    }
  });

  it('enforces >=48h finger recovery window after high finger-load sessions', () => {
    const lastHighSession = [...DEMO_SESSION_LOGS]
      .reverse()
      .find((s) => s.completed && s.fingerLoadIndex >= 60);
    expect(lastHighSession).toBeDefined();

    if (lastHighSession) {
      const nextDayIso = new Date(
        new Date(`${lastHighSession.date}T00:00:00Z`).getTime() + 24 * 3600 * 1000,
      )
        .toISOString()
        .slice(0, 10);
      const tooSoon = checkFingerRecoveryWindow(DEMO_SESSION_LOGS, nextDayIso, 48);
      expect(tooSoon.ok).toBe(false);

      const threeDaysLaterIso = new Date(
        new Date(`${lastHighSession.date}T00:00:00Z`).getTime() + 72 * 3600 * 1000,
      )
        .toISOString()
        .slice(0, 10);
      const recovered = checkFingerRecoveryWindow(DEMO_SESSION_LOGS, threeDaysLaterIso, 48);
      expect(recovered.ok).toBe(true);
    }
  });
});

describe('planner & periodization engine', () => {
  it('generates Difficulty Grade Goal plans (Boulder, Lead, Combined) with valid citations and deloads', () => {
    const loadSeries = computeEwmaAcwrSeries(DEMO_SESSION_LOGS);
    const safety = assessYouthAndFemaleSafety(DEMO_ATHLETE, loadSeries);

    for (const discipline of ['boulder', 'lead', 'combined'] as const) {
      const goal: TrainingGoal = {
        id: `goal-grade-${discipline}`,
        type: 'difficulty_grade',
        discipline,
        targetBoulderIrcra: 25,
        targetLeadIrcra: 26,
        targetDate: '2027-03-14',
        weeksAvailable: 10,
        sessionsPerWeek: 4,
        preferredModel: 'auto',
      };

      const plan = generateTrainingPlan({
        athlete: DEMO_ATHLETE,
        goal,
        safety,
        latestBenchmark: DEMO_BENCHMARKS[1],
      });

      expect(plan.weeks).toHaveLength(10);
      expect(plan.weeks.some((w) => w.isDeload)).toBe(true);
      expect(plan.weeks.some((w) => w.isTaper)).toBe(true);

      // Verify all cited study IDs resolve in RESEARCH_LIBRARY
      const allStudyIds = Array.from(
        new Set(plan.weeks.flatMap((w) => w.sessions.flatMap((s) => s.studyIds))),
      );
      expect(allStudyIds.length).toBeGreaterThan(3);
      const resolved = getStudiesByIds(allStudyIds);
      expect(resolved.length).toBe(allStudyIds.length);
    }
  });

  it('generates Competition Goal plans with block periodization, tune-up comps, and IFSC simulation', () => {
    const loadSeries = computeEwmaAcwrSeries(DEMO_SESSION_LOGS);
    const safety = assessYouthAndFemaleSafety(DEMO_ATHLETE, loadSeries);

    const { model } = selectPeriodizationModel(DEMO_GOAL, DEMO_ATHLETE);
    expect(model).toBe('block');

    const plan = generateTrainingPlan({
      athlete: DEMO_ATHLETE,
      goal: DEMO_GOAL,
      safety,
      latestBenchmark: DEMO_BENCHMARKS[1],
    });

    expect(plan.weeks).toHaveLength(DEMO_GOAL.weeksAvailable);
    const allSessions = plan.weeks.flatMap((w) => w.sessions);
    expect(allSessions.some((s) => s.discipline === 'competition')).toBe(true);
    expect(allSessions.some((s) => s.title.toLowerCase().includes('ifsc'))).toBe(true);
    expect(allSessions.some((s) => s.title.toLowerCase().includes('tune-up'))).toBe(true);
  });

  it('aligns the Banister taper performance peak on targetDate', () => {
    const loadSeries = computeEwmaAcwrSeries(DEMO_SESSION_LOGS);
    const safety = assessYouthAndFemaleSafety(DEMO_ATHLETE, loadSeries);

    const plan = generateTrainingPlan({
      athlete: DEMO_ATHLETE,
      goal: DEMO_GOAL,
      safety,
      latestBenchmark: DEMO_BENCHMARKS[1],
    });

    const forecast = plan.banisterForecast;
    expect(forecast.length).toBe(DEMO_GOAL.weeksAvailable * 7);

    const finalPoint = forecast[forecast.length - 1];
    expect(finalPoint.date).toBe(DEMO_GOAL.targetDate);
    expect(finalPoint.isTaper).toBe(true);

    const preTaperPoints = forecast.filter((p) => !p.isTaper);
    const preTaperAvgPerf =
      preTaperPoints.reduce((acc, p) => acc + p.performance, 0) / preTaperPoints.length;

    // Performance on targetDate after exponential taper must exceed pre-taper average
    expect(finalPoint.performance).toBeGreaterThan(preTaperAvgPerf);

    // Peak performance should land in the final taper window (on or right before targetDate)
    const maxPerf = Math.max(...forecast.map((p) => p.performance));
    const peakPoint = forecast.find((p) => p.performance === maxPerf);
    expect(peakPoint?.isTaper).toBe(true);
  });

  it('auto-regulates today session across Green, Amber, and Red readiness zones', () => {
    const loadSeries = computeEwmaAcwrSeries(DEMO_SESSION_LOGS);
    const safety = assessYouthAndFemaleSafety(DEMO_ATHLETE, loadSeries);
    const plan = generateTrainingPlan({
      athlete: DEMO_ATHLETE,
      goal: DEMO_GOAL,
      safety,
      latestBenchmark: DEMO_BENCHMARKS[1],
    });

    const baseSession = plan.weeks[2].sessions[0];

    const greenEntry = {
      date: '2026-12-07',
      sleepQuality: 5 as const,
      fingerStiffness: 5 as const,
      skinCondition: 4 as const,
      motivation: 5 as const,
      soreness: 5 as const,
    };
    const greenScore = computeReadinessScore(greenEntry);
    expect(greenScore.readinessZone).toBe('green');
    const greenSession = autoRegulateTodaySession(baseSession, safety, {
      ...greenEntry,
      ...greenScore,
    });
    expect(greenSession.targetDurationMin).toBe(baseSession.targetDurationMin);

    const amberEntry = {
      date: '2026-12-07',
      sleepQuality: 3 as const,
      fingerStiffness: 2 as const,
      skinCondition: 3 as const,
      motivation: 3 as const,
      soreness: 3 as const,
    };
    const amberScore = computeReadinessScore(amberEntry);
    expect(amberScore.readinessZone).toBe('amber');
    const amberSession = autoRegulateTodaySession(baseSession, safety, {
      ...amberEntry,
      ...amberScore,
    });
    expect(amberSession.targetDurationMin).toBeLessThan(baseSession.targetDurationMin);
    expect(amberSession.targetRpe).toBeLessThanOrEqual(7.5);

    const redEntry = {
      date: '2026-12-07',
      sleepQuality: 2 as const,
      fingerStiffness: 1 as const,
      skinCondition: 2 as const,
      motivation: 2 as const,
      soreness: 2 as const,
    };
    const redScore = computeReadinessScore(redEntry);
    expect(redScore.readinessZone).toBe('red');
    const redSession = autoRegulateTodaySession(baseSession, safety, {
      ...redEntry,
      ...redScore,
    });
    expect(redSession.discipline).toBe('recovery');
    expect(redSession.targetRpe).toBeLessThanOrEqual(4);
    expect(redSession.targetDurationMin).toBeLessThanOrEqual(45);
    expect(DEMO_READINESS_LOGS.length).toBe(42);
  });

  it('generates 6 sessions/wk on Mon-Sat ([0, 1, 2, 3, 4, 5]) for the default demo goal and athlete', () => {
    const loadSeries = computeEwmaAcwrSeries(DEMO_SESSION_LOGS);
    const safety = assessYouthAndFemaleSafety(DEMO_ATHLETE, loadSeries);

    expect(DEMO_ATHLETE.preferredTrainingDays).toEqual([0, 1, 2, 3, 4, 5]);
    expect(DEMO_GOAL.sessionsPerWeek).toBe(6);
    expect(DEMO_GOAL.preferredTrainingDays).toEqual([0, 1, 2, 3, 4, 5]);

    const plan = generateTrainingPlan({
      athlete: DEMO_ATHLETE,
      goal: DEMO_GOAL,
      safety,
      latestBenchmark: DEMO_BENCHMARKS[1],
    });

    for (const week of plan.weeks) {
      expect(week.sessions).toHaveLength(6);
      const isTuneUpWeek = week.sessions.some((s) =>
        s.title.toLowerCase().includes('tune-up'),
      );
      if (isTuneUpWeek) {
        expect(week.sessions.map((s) => s.dayOfWeek)).toEqual([0, 1, 2, 3, 4, 6]);
      } else {
        expect(week.sessions.map((s) => s.dayOfWeek)).toEqual([0, 1, 2, 3, 4, 5]);
      }
    }
  });

  it('places every week sessions on custom preferredTrainingDays (e.g. [0, 1, 2, 3, 5, 6] with Friday rest)', () => {
    const loadSeries = computeEwmaAcwrSeries(DEMO_SESSION_LOGS);
    const safety = assessYouthAndFemaleSafety(DEMO_ATHLETE, loadSeries);

    const customDays = [0, 1, 2, 3, 5, 6];
    const customGoal: TrainingGoal = {
      ...DEMO_GOAL,
      id: 'goal-custom-days',
      sessionsPerWeek: 6,
      preferredTrainingDays: customDays,
      tuneUpCompDates: [],
    };

    const plan = generateTrainingPlan({
      athlete: DEMO_ATHLETE,
      goal: customGoal,
      safety,
      latestBenchmark: DEMO_BENCHMARKS[1],
    });

    for (const week of plan.weeks) {
      expect(week.sessions).toHaveLength(6);
      expect(week.sessions.map((s) => s.dayOfWeek)).toEqual(customDays);
      expect(week.sessions.some((s) => s.dayOfWeek === 4)).toBe(false);
    }
  });

  it('maintains high/low tendon spacing on 6-day weeks (mobility/low-finger slots, never 3 consecutive high-finger-load sessions)', () => {
    const loadSeries = computeEwmaAcwrSeries(DEMO_SESSION_LOGS);
    const safety = assessYouthAndFemaleSafety(DEMO_ATHLETE, loadSeries);

    const plan = generateTrainingPlan({
      athlete: DEMO_ATHLETE,
      goal: DEMO_GOAL,
      safety,
      latestBenchmark: DEMO_BENCHMARKS[1],
    });

    for (const week of plan.weeks) {
      expect(week.sessions).toHaveLength(6);
      // Every 6-day week includes a mobility/recovery slot and low-finger-load sessions
      expect(week.sessions.some((s) => s.discipline === 'recovery')).toBe(true);
      expect(
        week.sessions.some((s) =>
          s.safetyNotes.some((n) => n.includes('High/Low/Prehab')),
        ),
      ).toBe(true);

      // Never 3 consecutive high-finger-load sessions (strength/competition or targetRpe >= 7.5 with high finger load)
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
  });

  it('aligns every week startDate to Monday even for mid-week targetDate or startDate (#74)', () => {
    const loadSeries = computeEwmaAcwrSeries(DEMO_SESSION_LOGS);
    const safety = assessYouthAndFemaleSafety(DEMO_ATHLETE, loadSeries);
    const dayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

    // Mid-week targetDate (Wednesday 2027-03-03)
    const midWeekGoal: TrainingGoal = {
      ...DEMO_GOAL,
      id: 'goal-midweek-target',
      targetDate: '2027-03-03',
      weeksAvailable: 8,
      tuneUpCompDates: [],
    };
    const planFromTarget = generateTrainingPlan({
      athlete: DEMO_ATHLETE,
      goal: midWeekGoal,
      safety,
      latestBenchmark: DEMO_BENCHMARKS[1],
    });
    expect(planFromTarget.weeks).toHaveLength(8);
    for (const week of planFromTarget.weeks) {
      const startDow = (new Date(`${week.startDate}T00:00:00Z`).getUTCDay() + 6) % 7;
      expect(startDow).toBe(0); // Monday
      for (const s of week.sessions) {
        const sessDate = new Date(`${week.startDate}T00:00:00Z`);
        sessDate.setUTCDate(sessDate.getUTCDate() + s.dayOfWeek);
        const actualDow = (sessDate.getUTCDay() + 6) % 7;
        expect(dayLabels[actualDow]).toBe(s.dayLabel);
      }
    }
    // Final week contains the mid-week targetDate (2027-03-03 is in week starting 2027-03-01)
    expect(planFromTarget.weeks[planFromTarget.weeks.length - 1].startDate).toBe('2027-03-01');

    // Explicit mid-week startDate (Wednesday 2026-12-09)
    const planFromStart = generateTrainingPlan({
      athlete: DEMO_ATHLETE,
      goal: midWeekGoal,
      safety,
      startDate: '2026-12-09',
    });
    expect(planFromStart.weeks[0].startDate).toBe('2026-12-07');
    expect(planFromStart.weeks[1].startDate).toBe('2026-12-14');
    expect(planFromStart.weeks[2].startDate).toBe('2026-12-21');
  });

  it('emits ZERO strength sessions or finger_strength/max_strength blocks across all disciplines, models, and day counts', () => {
    const loadSeries = computeEwmaAcwrSeries(DEMO_SESSION_LOGS);
    const safety = assessYouthAndFemaleSafety(DEMO_ATHLETE, loadSeries);

    for (const discipline of ['boulder', 'lead', 'combined'] as const) {
      for (const preferredModel of ['block', 'conjugate', 'linear'] as const) {
        for (const sessionsPerWeek of [2, 3, 4, 5, 6] as const) {
          const goal: TrainingGoal = {
            id: `goal-no-strength-${discipline}-${preferredModel}-${sessionsPerWeek}`,
            type: 'difficulty_grade',
            discipline,
            targetBoulderIrcra: 25,
            targetLeadIrcra: 26,
            targetDate: '2027-04-18',
            weeksAvailable: 12,
            sessionsPerWeek,
            preferredModel,
          };
          const plan = generateTrainingPlan({
            athlete: DEMO_ATHLETE,
            goal,
            safety,
            latestBenchmark: DEMO_BENCHMARKS[1],
          });
          for (const week of plan.weeks) {
            for (const session of week.sessions) {
              expect(session.discipline).not.toBe('strength');
              for (const block of session.blocks) {
                expect(block.category).not.toBe('finger_strength');
                expect(block.category).not.toBe('max_strength');
              }
            }
          }
        }
      }
    }
  });

  it('prefers Kilterboard by default, honors explicit kilterAngleDeg, and adjusts auto angle/difficulty by ability', () => {
    const loadSeries = computeEwmaAcwrSeries(DEMO_SESSION_LOGS);
    const safety = assessYouthAndFemaleSafety(DEMO_ATHLETE, loadSeries);

    const beginner: AthleteProfile = {
      ...DEMO_ATHLETE,
      id: 'athlete-beg',
      age: 26,
      currentBoulderIrcra: 13,
      flashBoulderIrcra: 11,
      equipmentAccess: ['kilter_board', 'moonboard', 'spray_wall'],
      preferredBoard: 'auto',
    };
    const elite: AthleteProfile = {
      ...DEMO_ATHLETE,
      id: 'athlete-elite',
      age: 26,
      currentBoulderIrcra: 25,
      flashBoulderIrcra: 22,
      equipmentAccess: ['kilter_board', 'moonboard', 'spray_wall'],
      preferredBoard: 'auto',
    };

    const baseGoal: TrainingGoal = {
      id: 'goal-kilter-auto',
      type: 'difficulty_grade',
      discipline: 'boulder',
      targetBoulderIrcra: 20,
      targetDate: '2027-04-18',
      weeksAvailable: 12,
      sessionsPerWeek: 4,
      preferredModel: 'block',
    };

    const begPlan = generateTrainingPlan({ athlete: beginner, goal: baseGoal, safety });
    const elitePlan = generateTrainingPlan({ athlete: elite, goal: baseGoal, safety });

    const begKilter = begPlan.weeks.flatMap((w) => w.sessions).filter((s) => s.boardType === 'kilterboard');
    const eliteKilter = elitePlan.weeks.flatMap((w) => w.sessions).filter((s) => s.boardType === 'kilterboard');

    expect(begKilter.length).toBeGreaterThan(0);
    expect(eliteKilter.length).toBeGreaterThan(0);
    expect(eliteKilter[0].boardAngleDeg!).toBeGreaterThan(begKilter[0].boardAngleDeg!);
    expect(begKilter[0].targetGradeRange).not.toBe(eliteKilter[0].targetGradeRange);

    // Explicit kilterAngleDeg overrides auto angle
    const explicitPlan = generateTrainingPlan({
      athlete: elite,
      goal: { ...baseGoal, preferredBoard: 'kilterboard', kilterAngleDeg: 30 },
      safety,
    });
    const explicitKilter = explicitPlan.weeks.flatMap((w) => w.sessions).filter((s) => s.boardType === 'kilterboard');
    expect(explicitKilter.length).toBeGreaterThan(0);
    for (const s of explicitKilter) {
      expect(s.boardAngleDeg).toBe(30);
      expect(s.boardAngleFixed).toBe(false);
    }
  });

  it('keeps MoonBoard fixed at 40° regardless of ability or kilterAngleDeg and supports Spray Wall', () => {
    const loadSeries = computeEwmaAcwrSeries(DEMO_SESSION_LOGS);
    const safety = assessYouthAndFemaleSafety(DEMO_ATHLETE, loadSeries);

    const lowClimber: AthleteProfile = {
      ...DEMO_ATHLETE,
      id: 'athlete-moon-low',
      age: 27,
      currentBoulderIrcra: 14,
      flashBoulderIrcra: 12,
      equipmentAccess: ['moonboard'],
    };

    const moonPlan = generateTrainingPlan({
      athlete: lowClimber,
      goal: {
        id: 'goal-moon',
        type: 'difficulty_grade',
        discipline: 'boulder',
        targetBoulderIrcra: 17,
        targetDate: '2027-04-18',
        weeksAvailable: 12,
        sessionsPerWeek: 4,
        preferredModel: 'block',
        preferredBoard: 'moonboard',
        kilterAngleDeg: 55,
      },
      safety,
    });
    const moonSessions = moonPlan.weeks.flatMap((w) => w.sessions).filter((s) => s.boardType === 'moonboard');
    expect(moonSessions.length).toBeGreaterThan(0);
    for (const s of moonSessions) {
      expect(s.boardAngleDeg).toBe(40);
      expect(s.boardAngleFixed).toBe(true);
      expect(s.targetGradeRange).toContain('6B+');
    }

    const sprayPlan = generateTrainingPlan({
      athlete: { ...lowClimber, equipmentAccess: ['spray_wall'] },
      goal: {
        id: 'goal-spray',
        type: 'difficulty_grade',
        discipline: 'boulder',
        targetBoulderIrcra: 17,
        targetDate: '2027-04-18',
        weeksAvailable: 12,
        sessionsPerWeek: 4,
        preferredModel: 'block',
        preferredBoard: 'spraywall',
      },
      safety,
    });
    const spraySessions = sprayPlan.weeks.flatMap((w) => w.sessions).filter((s) => s.boardType === 'spraywall');
    expect(spraySessions.length).toBeGreaterThan(0);
    for (const s of spraySessions) {
      expect(s.boardAngleDeg).toBeUndefined();
      expect(s.boardAngleFixed).toBe(false);
    }
  });
});
