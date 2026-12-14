import { describe, expect, it, vi } from 'vitest';
import { executeCoachTool } from '../../coach/tools';
import type { CoachRuntimeContext } from '../../coach/types';
import { isMcpCoachPlan, resolvePlanOriginKind } from '../../components/CoachPlanStatusBar';
import { DEMO_ATHLETE, DEMO_BENCHMARKS, DEMO_GOAL } from '../../data/demoAthlete';
import { cloudSync } from '../../lib/cloudSync';
import { getClimbingStoreState } from '../../store/useClimbingStore';
import type { TrainingPlan } from '../../types/climbing';
import { assessYouthAndFemaleSafety } from '../safetyGuardrails';

function makeMcpPlan(overrides: Partial<TrainingPlan> = {}): TrainingPlan {
  return {
    id: 'mcp-plan-1',
    athleteId: DEMO_ATHLETE.id,
    createdAt: '2026-12-14T08:00:00Z',
    goal: {
      ...DEMO_GOAL,
      discipline: 'boulder',
      sessionsPerWeek: 2,
      preferredTrainingDays: [1, 4],
    },
    selectedModel: 'conjugate',
    modelRationale: 'MCP Coach periodized microcycle',
    orchestratedMeta: {
      orchestratedBy: 'climbing',
      origin: 'coach',
      ownership: 'coach_authored',
      rationale: 'Focus on finger recruitment and limit bouldering.',
      syncedAt: '2026-12-14T08:00:00Z',
    },
    phases: [],
    banisterForecast: [],
    safetySummary: assessYouthAndFemaleSafety(DEMO_ATHLETE, []),
    weeks: [
      {
        weekNumber: 1,
        startDate: '2026-12-14',
        phaseName: 'MCP Max Strength',
        phaseType: 'max_strength',
        isDeload: false,
        isTaper: false,
        targetTotalLoad: 800,
        targetFingerLoad: 300,
        sessions: [
          {
            id: 'mcp-s1',
            dayOfWeek: 1,
            dayLabel: 'Tue',
            discipline: 'boulder',
            title: 'MCP Limit Boulder',
            focus: 'Max recruitment on 20mm edge & board',
            targetDurationMin: 75,
            targetRpe: 8,
            estimatedSrpe: 600,
            estimatedFingerLoad: 220,
            blocks: [],
            safetyNotes: [],
            studyIds: [],
            completed: false,
            orchestratedMeta: {
              orchestratedBy: 'climbing',
              origin: 'coach',
              sessionDate: '2026-12-15',
              syncedAt: '2026-12-14T08:00:00Z',
            },
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe('MCP plan protection & standalone origin metadata', () => {
  it('preserves MCP-authored plans (origin=coach, origin=prior_plan, orchestratedBy=climbing/coach, hasUserEdits) across hydration even on stale planCopyVersion or goal mismatch', () => {
    const store = getClimbingStoreState();
    store.resetToDemo();
    const base = JSON.parse(store.exportStateJson());

    const variants: Array<{ label: string; patch: Partial<TrainingPlan>; hasUserEdits?: boolean }> = [
      {
        label: 'origin=coach',
        patch: {
          id: 'mcp-origin-coach',
          orchestratedMeta: { orchestratedBy: 'climbing', origin: 'coach', syncedAt: '2026-12-14T08:00:00Z' },
        },
      },
      {
        label: 'origin=prior_plan',
        patch: {
          id: 'mcp-origin-prior',
          orchestratedMeta: { orchestratedBy: 'athlete', origin: 'prior_plan', syncedAt: '2026-12-14T08:00:00Z' },
        },
      },
      {
        label: 'orchestratedBy=coach',
        patch: {
          id: 'mcp-by-coach',
          orchestratedMeta: { orchestratedBy: 'coach', syncedAt: '2026-12-14T08:00:00Z' },
        },
      },
      {
        label: 'hasUserEdits=true',
        patch: {
          id: 'user-edited-plan',
          orchestratedMeta: { orchestratedBy: 'athlete', origin: 'athlete', syncedAt: '2026-12-14T08:00:00Z' },
        },
        hasUserEdits: true,
      },
    ];

    for (const v of variants) {
      const snapshot = {
        ...base,
        planCopyVersion: 1, // stale version that would trigger rebuild for unprotected plans
        updatedAt: v.hasUserEdits ? 1700000000000 : 0,
        hasUserEdits: Boolean(v.hasUserEdits),
        activeGoal: {
          ...base.activeGoal,
          discipline: 'lead',
          sessionsPerWeek: 5,
        },
        activePlan: makeMcpPlan(v.patch),
      };

      expect(store.importStateJson(JSON.stringify(snapshot))).toBe(true);
      const hydrated = getClimbingStoreState().activePlan;
      expect(hydrated?.id, v.label).toBe(v.patch.id);
      expect(hydrated?.weeks[0].sessions[0].title, v.label).toBe('MCP Limit Boulder');
    }
  });

  it('stamps athlete-owned orchestratedMeta when regenerating a local plan', () => {
    const store = getClimbingStoreState();
    store.resetToDemo();
    store.regeneratePlan();

    const plan = getClimbingStoreState().activePlan;
    expect(plan?.orchestratedMeta?.orchestratedBy).toBe('athlete');
    expect(plan?.orchestratedMeta?.origin).toBe('athlete');
    expect(plan?.orchestratedMeta?.ownership).toBe('athlete_owned');
    expect(typeof plan?.orchestratedMeta?.syncedAt).toBe('string');
  });

  it('cloudSync.getOrchestratedMeta recognizes all origin and orchestratedBy values', () => {
    const mcpPlan = makeMcpPlan();
    expect(cloudSync.getOrchestratedMeta(mcpPlan)?.origin).toBe('coach');

    const priorPlan = makeMcpPlan({
      orchestratedMeta: { orchestratedBy: 'athlete', origin: 'prior_plan', syncedAt: '2026-12-14T08:00:00Z' },
    });
    expect(cloudSync.getOrchestratedMeta(priorPlan)?.origin).toBe('prior_plan');

    const localPlan = makeMcpPlan({
      orchestratedMeta: { orchestratedBy: 'athlete', origin: 'athlete', syncedAt: '2026-12-14T08:00:00Z' },
    });
    expect(cloudSync.getOrchestratedMeta(localPlan)?.orchestratedBy).toBe('athlete');
  });

  it('resolves CoachPlanStatusBar origin kinds accurately', () => {
    expect(resolvePlanOriginKind(makeMcpPlan())).toBe('mcp_coach');
    expect(isMcpCoachPlan(makeMcpPlan())).toBe(true);

    const prior = makeMcpPlan({
      orchestratedMeta: { orchestratedBy: 'athlete', origin: 'prior_plan', syncedAt: '2026-12-14T08:00:00Z' },
    });
    expect(resolvePlanOriginKind(prior)).toBe('prior_plan');
    expect(isMcpCoachPlan(prior)).toBe(false);

    const local = makeMcpPlan({
      orchestratedMeta: { orchestratedBy: 'athlete', origin: 'athlete', syncedAt: '2026-12-14T08:00:00Z' },
    });
    expect(resolvePlanOriginKind(local)).toBe('local');
  });

  it('guards update_training_goal_and_plan against overwriting an active MCP Coach Plan when user declines confirmation', async () => {
    const updateGoalAndPlan = vi.fn();
    const context: CoachRuntimeContext = {
      athlete: DEMO_ATHLETE,
      benchmarks: DEMO_BENCHMARKS,
      sessionLogs: [],
      readinessLogs: [],
      activeGoal: DEMO_GOAL,
      activePlan: makeMcpPlan(),
      gradeScale: 'font',
      crossAppContext: null,
      coachMemories: [],
      logReadiness: vi.fn(),
      addSessionLog: vi.fn(),
      updateGoalAndPlan,
      refreshCrossAppContext: vi.fn(async () => null),
      createPeerNote: vi.fn(async () => {}),
      ackPeerNote: vi.fn(async () => {}),
    };

    const prevWindow = (globalThis as any).window;
    (globalThis as any).window = { confirm: vi.fn(() => false) };
    try {
      const declined = await executeCoachTool(
        'update_training_goal_and_plan',
        { discipline: 'lead' },
        context,
      );
      expect(declined.ok).toBe(false);
      expect(declined.mutated).toBe(false);
      expect(updateGoalAndPlan).not.toHaveBeenCalled();

      (globalThis as any).window = { confirm: vi.fn(() => true) };
      const accepted = await executeCoachTool(
        'update_training_goal_and_plan',
        { discipline: 'lead' },
        context,
      );
      expect(accepted.ok).toBe(true);
      expect(accepted.mutated).toBe(true);
      expect(updateGoalAndPlan).toHaveBeenCalledWith({ discipline: 'lead' });
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as any).window;
      } else {
        (globalThis as any).window = prevWindow;
      }
    }
  });
});
