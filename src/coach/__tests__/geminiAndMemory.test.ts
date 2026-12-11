import { describe, expect, it, vi } from 'vitest';
import {
  DEMO_ATHLETE,
  DEMO_BENCHMARKS,
  DEMO_GOAL,
  DEMO_READINESS_LOGS,
  DEMO_SESSION_LOGS,
} from '../../data/demoAthlete';
import {
  callCoachLlm,
  toGeminiFunctionDeclarations,
  toGeminiRequestPayload,
} from '../deepseek';
import {
  buildCoachSystemPrompt,
  detectMemoryCandidates,
  runCoachTurn,
} from '../harness';
import { proposeCruxlabMicrocycle } from '../orchestrator';
import { selectCoachSkills } from '../skills';
import { COACH_TOOL_DEFINITIONS } from '../tools';
import type { CoachRuntimeContext } from '../types';

function makeContext(overrides: Partial<CoachRuntimeContext> = {}): CoachRuntimeContext {
  return {
    athlete: DEMO_ATHLETE,
    benchmarks: DEMO_BENCHMARKS,
    sessionLogs: DEMO_SESSION_LOGS,
    readinessLogs: DEMO_READINESS_LOGS,
    activeGoal: DEMO_GOAL,
    activePlan: null,
    gradeScale: 'font',
    crossAppContext: null,
    crossLabSettings: {
      crossAppAgentEnabled: true,
      includeFieldworkLoad: true,
      includeBiegatakLoad: true,
    },
    coachMemories: [],
    logReadiness: (entry) => ({
      ...entry,
      score: 80,
      readinessZone: 'green',
      updatedAt: Date.now(),
    }),
    addSessionLog: () => {},
    updateGoalAndPlan: () => {},
    ackPeerNote: async () => {},
    createPeerNote: async () => {},
    refreshCrossAppContext: async () => null,
    ...overrides,
  };
}

describe('Gemini Tool-Calling Adapter', () => {
  it('converts OpenAI tool definitions to Gemini functionDeclarations without additionalProperties', () => {
    const declarations = toGeminiFunctionDeclarations(COACH_TOOL_DEFINITIONS);
    expect(declarations.length).toBe(COACH_TOOL_DEFINITIONS.length);
    for (const decl of declarations) {
      expect(decl.name).toBeTruthy();
      expect(decl.description).toBeTruthy();
      expect(JSON.stringify(decl.parameters)).not.toContain('additionalProperties');
    }
  });

  it('serializes system, assistant tool_calls, and tool responses into Gemini payload', () => {
    const payload = toGeminiRequestPayload({
      messages: [
        { role: 'system', content: 'You are CruxLab AI Coach.' },
        { role: 'user', content: 'Check my telemetry' },
        {
          role: 'assistant',
          content: '',
          tool_calls: [
            {
              id: 'call_gemini_0_get_athlete_telemetry',
              type: 'function',
              function: {
                name: 'get_athlete_telemetry',
                arguments: JSON.stringify({ includePillarDetails: true }),
              },
            },
          ],
        },
        {
          role: 'tool',
          tool_call_id: 'call_gemini_0_get_athlete_telemetry',
          content: JSON.stringify({ ok: true, summary: 'Telemetry loaded' }),
        },
      ],
      tools: COACH_TOOL_DEFINITIONS,
    }) as any;

    expect(payload.systemInstruction.parts[0].text).toContain('CruxLab AI Coach');
    expect(payload.tools[0].functionDeclarations.length).toBeGreaterThan(0);
    expect(payload.contents).toHaveLength(3);
    expect(payload.contents[1].role).toBe('model');
    expect(payload.contents[1].parts[0].functionCall.name).toBe('get_athlete_telemetry');
    expect(payload.contents[2].role).toBe('user');
    expect(payload.contents[2].parts[0].functionResponse.name).toBe('get_athlete_telemetry');
  });

  it('runs a full Gemini tool-calling round-trip in runCoachTurn', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            modelVersion: 'gemini-2.5-flash',
            candidates: [
              {
                content: {
                  parts: [
                    {
                      functionCall: {
                        name: 'get_athlete_telemetry',
                        args: { includePillarDetails: false },
                      },
                    },
                  ],
                },
              },
            ],
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            modelVersion: 'gemini-2.5-flash',
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: 'Your finger strength and Critical Force are well balanced for 7A+.',
                    },
                  ],
                },
              },
            ],
          }),
      });

    const result = await runCoachTurn({
      userMessage: 'How are my climbing limiters looking?',
      settings: { provider: 'gemini', model: 'gemini-2.5-flash' },
      apiKey: 'AIzaTestKey123',
      context: makeContext(),
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain(
      'generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
    );
    expect(result.mode).toBe('gemini');
    expect(result.toolTrace).toHaveLength(1);
    expect(result.toolTrace[0].name).toBe('get_athlete_telemetry');
    expect(result.toolTrace[0].ok).toBe(true);
    expect(result.reply).toContain('Critical Force');
  });

  it('dispatches callCoachLlm to Gemini when model starts with gemini', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'OK' }] } }],
        }),
    });

    const res = await callCoachLlm({
      apiKey: 'AIzaTestKey123',
      settings: { model: 'gemini-2.5-pro' },
      messages: [{ role: 'user', content: 'Ping' }],
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(res.ok).toBe(true);
    expect(res.content).toBe('OK');
    expect(String(fetchMock.mock.calls[0][0])).toContain('gemini-2.5-pro:generateContent');
  });
});

describe('Opt-in Memory Detection & Prompt Injection', () => {
  it('detects durable injury, equipment, and schedule facts without auto-saving and skips questions', () => {
    const existing = [
      {
        id: 'm1',
        source: 'cruxlab',
        category: 'equipment' as const,
        fact: 'I have a Beastmaker 2000 hangboard at home',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ];

    const detected = detectMemoryCandidates(
      'My left ring finger A2 pulley feels tweaky on crimps. I have a Beastmaker 2000 hangboard at home. I can only climb on Tuesday and Thursday evenings. Should I max hang today?',
      existing,
    );

    expect(detected.some((c) => c.category === 'injury' && c.fact.includes('A2 pulley'))).toBe(true);
    expect(detected.some((c) => c.category === 'schedule' && c.fact.includes('Tuesday'))).toBe(true);
    // Deduplicates already memorized equipment fact
    expect(detected.some((c) => c.fact.includes('Beastmaker 2000'))).toBe(false);
    // Skips pure question
    expect(detected.some((c) => c.fact.includes('Should I max hang'))).toBe(false);
  });

  it('injects confirmed coachMemories into the coach system prompt', () => {
    const ctx = makeContext({
      coachMemories: [
        {
          id: 'mem-1',
          source: 'cruxlab',
          category: 'injury',
          fact: 'Avoid full crimp due to previous left ring A2 pulley strain.',
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
      ],
    });
    const skills = selectCoachSkills('Plan my week', ctx);
    const prompt = buildCoachSystemPrompt(ctx, skills);

    expect(prompt).toContain('CONFIRMED ATHLETE MEMORIES');
    expect(prompt).toContain('[injury] Avoid full crimp due to previous left ring A2 pulley strain.');
  });
});

describe('48h Pulley Spacing with Fieldwork peerFingerDates & slotAssignments', () => {
  it('shifts high-finger climbing sessions to Technical Open-Hand ARC when within 48h of Fieldwork fingerboard', async () => {
    const proposal = await proposeCruxlabMicrocycle(
      {
        directiveId: 'dir-pulley-48h',
        weekStartDate: '2026-12-07',
        priorityTier: 'secondary_build',
        slotAssignments: [
          { date: '2026-12-08', maxDurationMin: 75, priorityTier: 'secondary_build' }, // within 24h of 2026-12-07
          { date: '2026-12-11', maxDurationMin: 90, priorityTier: 'secondary_build' }, // 96h away
        ],
      },
      {
        athlete: DEMO_ATHLETE,
        benchmarks: DEMO_BENCHMARKS,
        sessionLogs: [],
        readinessLogs: DEMO_READINESS_LOGS,
        activeGoal: DEMO_GOAL,
      },
      {
        peerFingerDates: ['2026-12-07'],
      },
    );

    expect(proposal.sessions).toHaveLength(2);
    const tueSession = proposal.sessions.find((s) => s.orchestratedMeta?.sessionDate === '2026-12-08');
    expect(tueSession).toBeDefined();
    expect(tueSession!.targetDurationMin).toBeLessThanOrEqual(75);
    expect(tueSession!.estimatedFingerLoad).toBeLessThan(60);
    expect(tueSession!.safetyNotes.some((n) => n.includes('48h pulley spacing'))).toBe(true);
    expect(proposal.guardrailAdjustments.some((g) => g.includes('2026-12-08'))).toBe(true);
  });
});
