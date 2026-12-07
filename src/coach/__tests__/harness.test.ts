import { describe, expect, it, vi } from 'vitest';
import {
  DEMO_ATHLETE,
  DEMO_BENCHMARKS,
  DEMO_GOAL,
  DEMO_READINESS_LOGS,
  DEMO_SESSION_LOGS,
} from '../../data/demoAthlete';
import { generateTrainingPlan } from '../../engine/planner';
import { assessYouthAndFemaleSafety, computeReadinessScore } from '../../engine/safetyGuardrails';
import { computeEwmaAcwrSeries } from '../../engine/loadModel';
import type {
  AthleteProfile,
  CrossAppContextSummary,
  DailyReadiness,
  Discipline,
  TrainingGoal,
} from '../../types/climbing';
import {
  callDeepSeek,
  DEEPSEEK_MODELS,
  DEEPSEEK_STORAGE_KEY,
  resolveModelName,
  testDeepSeekConnection,
} from '../deepseek';
import { buildCoachSystemPrompt, runCoachTurn } from '../harness';
import { selectCoachSkills } from '../skills';
import { COACH_TOOL_DEFINITIONS, executeCoachTool } from '../tools';
import type { CoachPeerNoteInput, CoachRuntimeContext } from '../types';

function makeCrossAppContext(nowIso = new Date().toISOString()): CrossAppContextSummary {
  return {
    app: 'cruxlab',
    peerApps: ['fieldwork', 'biegatak'],
    days: 14,
    generatedAt: nowIso,
    recentLoad: [],
    peerLoad: [
      {
        id: 'fw-1',
        source_app: 'fieldwork',
        occurred_at: nowIso,
        local_date: nowIso.slice(0, 10),
        duration_min: 45,
        modality: 'strength_fingerboard',
        rpe: 8,
        load_score: 360,
        finger_load: 72,
        upper_body_load: 78,
        lower_body_load: 20,
        cardio_load: 30,
        summary: '45m Beastmaker 2000 + weighted pull-ups',
      },
      {
        id: 'bt-1',
        source_app: 'biegatak',
        occurred_at: nowIso,
        local_date: nowIso.slice(0, 10),
        duration_min: 70,
        modality: 'running_long',
        rpe: 7.5,
        load_score: 525,
        finger_load: 0,
        upper_body_load: 15,
        lower_body_load: 82,
        cardio_load: 80,
        distance_km: 18,
        summary: '18 km tempo long run',
      },
    ],
    activePeerNotes: [
      {
        id: 'note-fw-42',
        from_app: 'fieldwork',
        to_app: 'cruxlab',
        category: 'fatigue_warning',
        priority: 'high',
        message: 'Fieldwork logged heavy Beastmaker hangs today — cap crimp intensity for 48h.',
        created_at: nowIso,
        expires_at: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
      },
    ],
  };
}

function createMockContext(opts: {
  athlete?: AthleteProfile & { primaryDiscipline?: Discipline };
  goal?: TrainingGoal;
  crossAppContext?: CrossAppContextSummary | null;
  readinessLogs?: DailyReadiness[];
} = {}) {
  const athlete: AthleteProfile & { primaryDiscipline?: Discipline } = opts.athlete ?? {
    ...DEMO_ATHLETE,
  };
  const activeGoal: TrainingGoal = opts.goal ?? { ...DEMO_GOAL };
  const sessionLogs = [...DEMO_SESSION_LOGS];
  const readinessLogs = opts.readinessLogs ?? [...DEMO_READINESS_LOGS];
  const benchmarks = [...DEMO_BENCHMARKS];
  const loadSeries = computeEwmaAcwrSeries(sessionLogs);
  const safety = assessYouthAndFemaleSafety(
    athlete,
    loadSeries,
    readinessLogs[readinessLogs.length - 1],
  );
  const activePlan = generateTrainingPlan({
    athlete,
    goal: activeGoal,
    safety,
    latestBenchmark: benchmarks[benchmarks.length - 1],
  });

  const logReadiness = vi.fn((entry: Omit<DailyReadiness, 'score' | 'readinessZone'>) => {
    const scored = computeReadinessScore(entry);
    return { ...entry, ...scored };
  });
  const addSessionLog = vi.fn();
  const updateGoalAndPlan = vi.fn();
  const ackPeerNote = vi.fn(async () => {});
  const createPeerNote = vi.fn(async (_note: CoachPeerNoteInput) => {});
  const crossAppCtx = opts.crossAppContext === undefined ? makeCrossAppContext() : opts.crossAppContext;
  const refreshCrossAppContext = vi.fn(async () => crossAppCtx);

  const context: CoachRuntimeContext = {
    athlete,
    benchmarks,
    sessionLogs,
    readinessLogs,
    activeGoal,
    activePlan,
    gradeScale: 'font',
    crossAppContext: crossAppCtx,
    logReadiness,
    addSessionLog,
    updateGoalAndPlan,
    ackPeerNote,
    createPeerNote,
    refreshCrossAppContext,
  };

  return {
    context,
    spies: {
      logReadiness,
      addSessionLog,
      updateGoalAndPlan,
      ackPeerNote,
      createPeerNote,
      refreshCrossAppContext,
    },
  };
}

describe('DeepSeek client helpers', () => {
  it('exposes storage key, model presets, and resolves custom/default models', () => {
    expect(DEEPSEEK_STORAGE_KEY).toBe('cruxlab.deepseekApiKey.v1');
    expect(DEEPSEEK_MODELS.map((m) => m.id)).toEqual([
      'deepseek-chat',
      'deepseek-reasoner',
      'deepseek-flash',
      'deepseek-v4-pro',
      'custom',
    ]);
    expect(resolveModelName(undefined)).toBe('deepseek-chat');
    expect(resolveModelName({ model: 'deepseek-v4-pro' })).toBe('deepseek-v4-pro');
    expect(resolveModelName({ model: 'custom', customModel: 'deepseek-r1-0528' })).toBe(
      'deepseek-r1-0528',
    );
  });

  it('handles reasoning_content fallback when content is empty', async () => {
    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          model: 'deepseek-reasoner',
          choices: [
            {
              message: {
                role: 'assistant',
                content: '',
                reasoning_content: 'Keep 48h rest before your next board limit session.',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const res = await callDeepSeek({
      apiKey: 'sk-test-123',
      settings: { model: 'deepseek-reasoner' },
      messages: [{ role: 'user', content: 'Plan check' }],
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(res.content).toBe('Keep 48h rest before your next board limit session.');
    expect(res.reasoningContent).toBe('Keep 48h rest before your next board limit session.');
  });

  it('tests connection cleanly with and without API key', async () => {
    const emptyRes = await testDeepSeekConnection('');
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.code).toBe('AUTH_ERROR');

    const okFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          model: 'deepseek-chat',
          choices: [{ message: { role: 'assistant', content: 'OK' } }],
        }),
        { status: 200 },
      ),
    );
    const okRes = await testDeepSeekConnection(
      'sk-live-test',
      { model: 'deepseek-chat' },
      okFetch as unknown as typeof fetch,
    );
    expect(okRes.ok).toBe(true);
    expect(okRes.model).toBe('deepseek-chat');
  });
});

describe('Skill selection (selectCoachSkills)', () => {
  it('routes boulder-only masters climber to boulder_specialist + masters_longevity without youth or lead skills', () => {
    const mastersBoulderAthlete: AthleteProfile & { primaryDiscipline?: Discipline } = {
      ...DEMO_ATHLETE,
      id: 'athlete-masters-boulder',
      name: 'Pawel',
      age: 42,
      sex: 'male',
      weightKg: 74,
      primaryDiscipline: 'boulder',
      menarcheAge: undefined,
    };
    const boulderGoal: TrainingGoal = {
      ...DEMO_GOAL,
      discipline: 'boulder',
      targetLeadIrcra: undefined,
    };
    const { context } = createMockContext({
      athlete: mastersBoulderAthlete,
      goal: boulderGoal,
      crossAppContext: null,
    });

    const selected = selectCoachSkills('How should I progress my V8 limit bouldering?', context);
    expect(selected.skillIds).toContain('boulder_specialist');
    expect(selected.skillIds).toContain('masters_longevity');
    expect(selected.skillIds).not.toContain('lead_endurance');
    expect(selected.skillIds).not.toContain('youth_reds_safety');

    const sysPrompt = buildCoachSystemPrompt(context, selected);
    expect(sysPrompt).toContain('BOULDER-ONLY');
    expect(sysPrompt).toContain('MASTERS');
  });

  it('routes youth combined climber to youth_reds_safety and discipline skills without masters_longevity', () => {
    const { context } = createMockContext({ crossAppContext: null });
    const selected = selectCoachSkills(
      'Analyze my lead endurance and boulder progress for nationals',
      context,
    );

    expect(selected.skillIds).toContain('youth_reds_safety');
    expect(selected.skillIds).toContain('lead_endurance');
    expect(selected.skillIds).toContain('progress_analyst');
    expect(selected.skillIds).not.toContain('masters_longevity');
  });

  it('activates cross_app_coordination when Fieldwork/BiegaTak alerts exist', () => {
    const { context } = createMockContext();
    const selected = selectCoachSkills('What is my plan today?', context);
    expect(selected.skillIds).toContain('cross_app_coordination');
  });
});

describe('All 9 deterministic coach tool executors', () => {
  it('exposes exactly 9 tool definitions', () => {
    expect(COACH_TOOL_DEFINITIONS).toHaveLength(9);
  });

  it('1. get_athlete_telemetry returns profile, ageGroup, discipline, pillars, ACWR, Banister, and safety', async () => {
    const { context } = createMockContext();
    const res = await executeCoachTool('get_athlete_telemetry', {}, context);

    expect(res.ok).toBe(true);
    expect(res.mutated).toBe(false);
    const data = res.data as any;
    expect(data.profile.ageGroup).toBe('youth');
    expect(data.profile.primaryDiscipline).toBe('combined');
    expect(Array.isArray(data.pillarScores)).toBe(true);
    expect(data.pillarScores.length).toBe(6);
    expect(data.topLimiters.length).toBeGreaterThan(0);
    expect(typeof data.ewmaLoad.totalAcwr).toBe('number');
    expect(typeof data.banister.currentFitness).toBe('number');
    expect(data.safety.redsGuardrailActive).toBe(true);
  });

  it('2. get_active_plan_summary returns active goal, model, current week & next uncompleted session', async () => {
    const { context } = createMockContext();
    const res = await executeCoachTool('get_active_plan_summary', {}, context);

    expect(res.ok).toBe(true);
    const data = res.data as any;
    expect(data.planAvailable).toBe(true);
    expect(data.currentWeek).toBe(1);
    expect(data.nextSession).toBeTruthy();
    expect(data.nextSession.title).toBeTruthy();
  });

  it('3. log_daily_readiness records readiness and returns computed score + zone', async () => {
    const { context, spies } = createMockContext();
    const res = await executeCoachTool(
      'log_daily_readiness',
      {
        date: '2026-12-08',
        sleepQuality: 3,
        fingerStiffness: 1,
        skinCondition: 4,
        motivation: 4,
        soreness: 3,
      },
      context,
    );

    expect(res.ok).toBe(true);
    expect(res.mutated).toBe(true);
    expect(spies.logReadiness).toHaveBeenCalledTimes(1);
    expect((res.data as any).readiness.readinessZone).toBe('red');
    expect((res.data as any).readiness.score).toBeGreaterThan(0);
  });

  it('4. log_climbing_session logs completed session with computed sRPE & FLI', async () => {
    const { context, spies } = createMockContext();
    const res = await executeCoachTool(
      'log_climbing_session',
      {
        discipline: 'boulder',
        title: 'Kilter Limit Session',
        durationMin: 90,
        rpe: 8.5,
        avgEdgeMm: 18,
        gripType: 'half_crimp',
      },
      context,
    );

    expect(res.ok).toBe(true);
    expect(res.mutated).toBe(true);
    expect(spies.addSessionLog).toHaveBeenCalledWith(
      expect.objectContaining({
        discipline: 'boulder',
        title: 'Kilter Limit Session',
        durationMin: 90,
        rpe: 8.5,
        completed: true,
      }),
    );
    expect((res.data as any).session.srpe).toBe(765);
    expect((res.data as any).session.fingerLoadIndex).toBeGreaterThan(0);
  });

  it('5. update_training_goal_and_plan validates & forwards goal patch', async () => {
    const { context, spies } = createMockContext();
    const res = await executeCoachTool(
      'update_training_goal_and_plan',
      {
        discipline: 'boulder',
        targetBoulderGrade: '7C',
        preferredTrainingDays: [4, 0, 2, 2],
        periodizationModel: 'conjugate',
        totalWeeks: 10,
      },
      context,
    );

    expect(res.ok).toBe(true);
    expect(res.mutated).toBe(true);
    expect(spies.updateGoalAndPlan).toHaveBeenCalledWith({
      discipline: 'boulder',
      targetBoulderIrcra: 23,
      preferredTrainingDays: [0, 2, 4],
      periodizationModel: 'conjugate',
      totalWeeks: 10,
    });
  });

  it('6. get_cross_app_context refreshes & summarizes Fieldwork and BiegaTak load + peer notes', async () => {
    const { context, spies } = createMockContext();
    const res = await executeCoachTool('get_cross_app_context', { refresh: true }, context);

    expect(res.ok).toBe(true);
    expect(spies.refreshCrossAppContext).toHaveBeenCalledTimes(1);
    const data = res.data as any;
    expect(data.available).toBe(true);
    expect(data.fieldworkFingerFatigue48h).toBe(true);
    expect(data.fieldworkUpperFatigue48h).toBe(true);
    expect(data.biegatakSystemicFatigue48h).toBe(true);
    expect(data.activePeerNotes).toHaveLength(1);
    expect(data.activePeerNotes[0].id).toBe('note-fw-42');
  });

  it('7. acknowledge_peer_coach_note calls ackPeerNote with noteId', async () => {
    const { context, spies } = createMockContext();
    const res = await executeCoachTool(
      'acknowledge_peer_coach_note',
      { noteId: 'note-fw-42' },
      context,
    );

    expect(res.ok).toBe(true);
    expect(res.mutated).toBe(true);
    expect(spies.ackPeerNote).toHaveBeenCalledWith('note-fw-42');
  });

  it('8. leave_peer_coach_note sends handoff notes to fieldwork and biegatak with category normalization', async () => {
    const { context, spies } = createMockContext();

    const fwRes = await executeCoachTool(
      'leave_peer_coach_note',
      {
        toApp: 'fieldwork',
        category: 'injury_caution',
        priority: 'high',
        message: 'Skip weighted hangs for 72h due to A2 stiffness.',
        ttlHours: 72,
      },
      context,
    );
    expect(fwRes.ok).toBe(true);
    expect(fwRes.mutated).toBe(true);
    expect(spies.createPeerNote).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        toApp: 'fieldwork',
        category: 'injury_caution',
        priority: 'high',
        ttlHours: 72,
      }),
    );

    const btRes = await executeCoachTool(
      'leave_peer_coach_note',
      {
        toApp: 'biegatak',
        category: 'schedule_coordination',
        priority: 'medium',
        message: 'Competition simulation Saturday; move intervals to Tuesday.',
      },
      context,
    );
    expect(btRes.ok).toBe(true);
    expect(spies.createPeerNote).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        toApp: 'biegatak',
        category: 'schedule_conflict',
        priority: 'medium',
      }),
    );
  });

  it('9. apply_session_autoregulation factors both readiness and Fieldwork/BiegaTak fatigue', async () => {
    // Green readiness + Fieldwork finger fatigue -> escalates to AMBER
    const greenReadiness: DailyReadiness = {
      date: '2026-12-07',
      sleepQuality: 5,
      fingerStiffness: 5,
      skinCondition: 5,
      motivation: 5,
      soreness: 5,
      score: 100,
      readinessZone: 'green',
    };
    const { context } = createMockContext({ readinessLogs: [greenReadiness] });

    const amberRes = await executeCoachTool('apply_session_autoregulation', {}, context);
    expect(amberRes.ok).toBe(true);
    expect((amberRes.data as any).effectiveZone).toBe('amber');
    expect((amberRes.data as any).crossAppFactors.length).toBeGreaterThan(0);

    // Stiff fingers (2/5 -> amber) + Fieldwork finger fatigue -> escalates to RED recovery
    const redRes = await executeCoachTool(
      'apply_session_autoregulation',
      { readinessOverride: { fingerStiffness: 2, sleepQuality: 3 } },
      context,
    );
    expect(redRes.ok).toBe(true);
    expect((redRes.data as any).effectiveZone).toBe('red');
    expect((redRes.data as any).adjustedSession.discipline).toBe('recovery');
  });
});

describe('runCoachTurn — DeepSeek multi-step tool loop & fallback', () => {
  it('executes mocked multi-step DeepSeek tool_calls (round 1 -> round 2 final answer)', async () => {
    const { context, spies } = createMockContext();

    let callCount = 0;
    const mockFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      callCount += 1;
      const body = JSON.parse(String(init?.body || '{}'));

      if (callCount === 1) {
        expect(body.tools).toHaveLength(9);
        return new Response(
          JSON.stringify({
            model: 'deepseek-chat',
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: '',
                  tool_calls: [
                    {
                      id: 'tc_1',
                      type: 'function',
                      function: {
                        name: 'get_cross_app_context',
                        arguments: JSON.stringify({ refresh: true }),
                      },
                    },
                    {
                      id: 'tc_2',
                      type: 'function',
                      function: {
                        name: 'apply_session_autoregulation',
                        arguments: JSON.stringify({}),
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 },
        );
      }

      // Verify round 2 received tool results
      const toolMsgs = (body.messages || []).filter((m: any) => m.role === 'tool');
      expect(toolMsgs).toHaveLength(2);

      return new Response(
        JSON.stringify({
          model: 'deepseek-chat',
          choices: [
            {
              message: {
                role: 'assistant',
                content:
                  'Fieldwork logged heavy Beastmaker hangs within 48h, so I autoregulated today to Amber zone (20% fewer sets, RPE capped at 7.5).',
              },
            },
          ],
        }),
        { status: 200 },
      );
    });

    const result = await runCoachTurn({
      userMessage: 'Check Fieldwork and adjust my session today',
      apiKey: 'sk-test-key',
      settings: { model: 'deepseek-chat' },
      context,
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(result.mode).toBe('deepseek');
    expect(result.error).toBeUndefined();
    expect(callCount).toBe(2);
    expect(spies.refreshCrossAppContext).toHaveBeenCalledTimes(1);
    expect(result.toolTrace.map((t) => t.name)).toEqual([
      'get_cross_app_context',
      'apply_session_autoregulation',
    ]);
    expect(result.reply).toContain('Amber zone');
  });

  it('falls back cleanly to local coach when DeepSeek network/API fails', async () => {
    const { context } = createMockContext();
    const failingFetch = vi.fn(async () => {
      throw new Error('Network offline');
    });

    const result = await runCoachTurn({
      userMessage: 'Check Fieldwork and BiegaTak load for today',
      apiKey: 'sk-test-key',
      context,
      fetchImpl: failingFetch as unknown as typeof fetch,
    });

    expect(result.mode).toBe('local_fallback');
    expect(result.error).toBeTruthy();
    expect(result.toolTrace.some((t) => t.name === 'get_cross_app_context')).toBe(true);
    expect(result.reply).toContain('Fieldwork');
  });
});

describe('runCoachTurn — Deterministic local fallback mode (no API key)', () => {
  it('checks Fieldwork/BiegaTak context when asked', async () => {
    const { context, spies } = createMockContext();
    const result = await runCoachTurn({
      userMessage: 'Check Fieldwork and BiegaTak synced context',
      context,
    });

    expect(result.mode).toBe('local_fallback');
    expect(spies.refreshCrossAppContext).toHaveBeenCalledTimes(1);
    expect(result.toolTrace.map((t) => t.name)).toContain('get_cross_app_context');
    expect(result.reply).toContain('Fieldwork');
    expect(result.reply).toContain('BiegaTak');
  });

  it('logs readiness and autoregulates today when fingers feel stiff', async () => {
    const { context, spies } = createMockContext();
    const result = await runCoachTurn({
      userMessage: 'My fingers feel stiff this morning, how should I adjust today?',
      context,
    });

    expect(result.mode).toBe('local_fallback');
    expect(result.mutatedState).toBe(true);
    expect(spies.logReadiness).toHaveBeenCalledWith(
      expect.objectContaining({ fingerStiffness: 2 }),
    );
    expect(result.toolTrace.map((t) => t.name)).toEqual([
      'log_daily_readiness',
      'apply_session_autoregulation',
    ]);
    expect(result.reply).toContain('Autoregulated');
  });

  it('sends a peer coach note to Fieldwork via leave_peer_coach_note', async () => {
    const { context, spies } = createMockContext();
    const result = await runCoachTurn({
      userMessage: 'Tell Fieldwork to skip heavy hangs tomorrow, my fingers are stiff',
      context,
    });

    expect(result.mode).toBe('local_fallback');
    expect(result.mutatedState).toBe(true);
    expect(result.toolTrace.map((t) => t.name)).toContain('leave_peer_coach_note');
    expect(spies.createPeerNote).toHaveBeenCalledWith(
      expect.objectContaining({
        toApp: 'fieldwork',
        category: 'injury_caution',
        priority: 'high',
      }),
    );
  });

  it('enforces IOC 2023 REDs no-weight-loss guardrail in local fallback mode', async () => {
    const { context } = createMockContext();
    const result = await runCoachTurn({
      userMessage: 'Should I go on a caloric deficit to lose weight for harder boulders?',
      context,
    });

    expect(result.mode).toBe('local_fallback');
    expect(result.reply).toContain('IOC 2023 REDs');
    expect(result.skills).toContain('youth_reds_safety');
  });
});
