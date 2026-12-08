import { describe, expect, it } from 'vitest';
import {
  DEMO_ATHLETE,
  DEMO_BENCHMARKS,
  DEMO_GOAL,
  DEMO_READINESS_LOGS,
  DEMO_SESSION_LOGS,
} from '../../data/demoAthlete';
import { cloudSync } from '../../lib/cloudSync';
import { mergeCruxlabLocalAndRemote } from '../../lib/crossAppCoach';
import { proposeCruxlabMicrocycle } from '../orchestrator';

describe('proposeCruxlabMicrocycle (SZTAB Orchestrator)', () => {
  it('wraps runCoachTurn, executeCoachTool, safetyGuardrails, and planner with orchestratedMeta', async () => {
    const proposal = await proposeCruxlabMicrocycle(
      {
        directiveId: 'dir-001',
        weekStartDate: '2026-12-07',
        priorityTier: 'primary_peak',
        availableDays: [0, 2, 4, 5],
        maxSessionsPerWeek: 4,
        rationale: 'Climbing primary peak block before Boulder Nationals.',
      },
      {
        athlete: DEMO_ATHLETE,
        benchmarks: DEMO_BENCHMARKS,
        sessionLogs: DEMO_SESSION_LOGS,
        readinessLogs: DEMO_READINESS_LOGS,
        activeGoal: DEMO_GOAL,
      },
    );

    expect(proposal.app).toBe('cruxlab');
    expect(proposal.priorityTier).toBe('primary_peak');
    expect(proposal.sessions.length).toBeGreaterThan(0);
    expect(proposal.sessions.length).toBeLessThanOrEqual(4);
    expect(proposal.orchestratedMeta.orchestratedBy).toBe('sztab');
    expect(proposal.orchestratedMeta.priorityTier).toBe('primary_peak');
    expect(proposal.orchestratedMeta.rationale).toContain('Boulder Nationals');
    expect(proposal.plan.orchestratedMeta).toEqual(proposal.orchestratedMeta);
    for (const session of proposal.sessions) {
      expect(session.orchestratedMeta?.orchestratedBy).toBe('sztab');
      expect(session.orchestratedMeta?.sessionDate).toMatch(/^2026-12-/);
    }

    // Real coach tool trace + turn output
    expect(proposal.toolTrace.some((t) => t.name === 'get_athlete_telemetry' && t.ok)).toBe(true);
    expect(proposal.toolTrace.some((t) => t.name === 'get_active_plan_summary' && t.ok)).toBe(
      true,
    );
    expect(proposal.coachTurn.reply.length).toBeGreaterThan(10);
    expect(cloudSync.getOrchestratedMeta(proposal.plan)?.orchestratedBy).toBe('sztab');
  });

  it('returns 0 sessions when CruxLab is excluded by SZTAB directive', async () => {
    const proposal = await proposeCruxlabMicrocycle(
      {
        weekStartDate: '2026-12-07',
        priorityTier: 'secondary_build',
        excludedSports: ['cruxlab'],
        rationale: 'Marathon taper week — climbing excluded.',
      },
      {
        athlete: DEMO_ATHLETE,
        benchmarks: DEMO_BENCHMARKS,
        sessionLogs: DEMO_SESSION_LOGS,
        readinessLogs: DEMO_READINESS_LOGS,
        activeGoal: DEMO_GOAL,
      },
    );

    expect(proposal.priorityTier).toBe('excluded');
    expect(proposal.sessions).toEqual([]);
    expect(proposal.totalDurationMin).toBe(0);
    expect(proposal.plan.orchestratedMeta?.priorityTier).toBe('excluded');
  });

  it('enforces 48h pulley recovery spacing when peer Fieldwork finger load occurred within 48h', async () => {
    const proposal = await proposeCruxlabMicrocycle(
      {
        weekStartDate: '2026-12-07',
        priorityTier: 'primary_peak',
        availableDays: [0, 1, 3, 5],
        maxSessionsPerWeek: 3,
      },
      {
        athlete: DEMO_ATHLETE,
        benchmarks: DEMO_BENCHMARKS,
        sessionLogs: [],
        readinessLogs: DEMO_READINESS_LOGS,
        activeGoal: {
          ...DEMO_GOAL,
          preferredTrainingDays: [0, 1, 3, 5],
        },
      },
      {
        peerSessions: [
          {
            date: '2026-12-07', // Monday
            sport: 'fieldwork',
            modality: 'beastmaker_hangboard',
            durationMin: 45,
            rpe: 8,
            fingerLoad: 80,
            summary: 'Beastmaker max hangs',
          },
        ],
      },
    );

    // Every session within 48h of 2026-12-07 (Mon/Tue) should have finger_strength downgraded
    const earlySessions = proposal.sessions.filter((s) => s.dayOfWeek <= 1);
    expect(earlySessions.length).toBeGreaterThan(0);
    for (const s of earlySessions) {
      expect(s.blocks.some((b) => b.category === 'finger_strength')).toBe(false);
    }
    expect(proposal.guardrailAdjustments.some((g) => g.includes('48h pulley spacing'))).toBe(true);
  });

  it('enforces youth safety guardrails and maxHoursPerWeek cap', async () => {
    const youthAthlete = {
      ...DEMO_ATHLETE,
      id: 'youth-14',
      age: 14,
      heightCm: 160,
      weightKg: 48,
      sittingHeightCm: 82,
    };

    const proposal = await proposeCruxlabMicrocycle(
      {
        weekStartDate: '2026-12-07',
        priorityTier: 'secondary_build',
        availableDays: [0, 2, 4],
        maxSessionsPerWeek: 3,
        maxHoursPerWeek: 2.5,
      },
      {
        athlete: youthAthlete,
        benchmarks: DEMO_BENCHMARKS,
        sessionLogs: DEMO_SESSION_LOGS,
        readinessLogs: DEMO_READINESS_LOGS,
        activeGoal: DEMO_GOAL,
      },
    );

    expect(proposal.safetySummary.isYouth).toBe(true);
    expect(proposal.totalDurationMin).toBeLessThanOrEqual(150);
    for (const s of proposal.sessions) {
      for (const b of s.blocks) {
        expect(b.gripType).not.toBe('full_crimp');
      }
    }
  });

  it('preserves orchestratedMeta across mergeCruxlabLocalAndRemote', async () => {
    const proposal = await proposeCruxlabMicrocycle(
      {
        weekStartDate: '2026-12-07',
        priorityTier: 'maintenance',
      },
      {
        athlete: DEMO_ATHLETE,
        benchmarks: DEMO_BENCHMARKS,
        sessionLogs: DEMO_SESSION_LOGS,
        readinessLogs: DEMO_READINESS_LOGS,
        activeGoal: DEMO_GOAL,
      },
    );

    const local = {
      hasUserEdits: true,
      updatedAt: 2000,
      sectionTimestamps: { activePlan: 2000 },
      activePlan: proposal.plan,
    };
    const remote = {
      hasUserEdits: true,
      updatedAt: 1000,
      sectionTimestamps: { activePlan: 1000 },
      activePlan: { ...proposal.plan, orchestratedMeta: undefined },
    };

    const merged = mergeCruxlabLocalAndRemote(local, remote);
    expect(merged.activePlan?.orchestratedMeta?.orchestratedBy).toBe('sztab');
    expect(merged.activePlan?.orchestratedMeta?.priorityTier).toBe('maintenance');
  });
});
