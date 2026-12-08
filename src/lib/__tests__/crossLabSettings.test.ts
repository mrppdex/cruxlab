import { describe, expect, it, vi } from 'vitest';
import { runCoachTurn } from '../../coach/harness';
import { selectCoachSkills } from '../../coach/skills';
import { executeCoachTool } from '../../coach/tools';
import type { CoachRuntimeContext } from '../../coach/types';
import {
  DEMO_ATHLETE,
  DEMO_BENCHMARKS,
  DEMO_GOAL,
  DEMO_READINESS_LOGS,
  DEMO_SESSION_LOGS,
} from '../../data/demoAthlete';
import { GLOSSARY_LIST, searchGlossaryEntries } from '../../data/glossary';
import type { CrossAppContextSummary, CrossLabSettings } from '../../types/climbing';
import {
  resolveCrossLabOptions,
  summarizeCrossAppForCruxlab,
} from '../crossAppCoach';

function makeSampleCrossAppContext(): CrossAppContextSummary {
  const recentIso = new Date(Date.now() - 4 * 3600 * 1000).toISOString();
  return {
    app: 'cruxlab',
    peerApps: ['fieldwork', 'biegatak'],
    recentLoad: [],
    peerLoad: [
      {
        source_app: 'fieldwork',
        occurred_at: recentIso,
        modality: 'hangboard',
        rpe: 8,
        finger_load: 78,
        upper_body_load: 72,
        summary: 'Beastmaker max hangs',
      },
      {
        source_app: 'biegatak',
        occurred_at: recentIso,
        modality: 'tempo_run',
        rpe: 8,
        lower_body_load: 84,
        cardio_load: 80,
        distance_km: 18,
        summary: '18km tempo run',
      },
    ],
    activePeerNotes: [
      {
        id: 'note-fw-1',
        from_app: 'fieldwork',
        to_app: 'cruxlab',
        category: 'fatigue_warning',
        priority: 'high',
        message: 'Heavy hangs logged today',
        created_at: recentIso,
        expires_at: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
      },
      {
        id: 'note-bt-1',
        from_app: 'biegatak',
        to_app: 'cruxlab',
        category: 'volume_adjustment',
        priority: 'medium',
        message: 'Long tempo run logged',
        created_at: recentIso,
        expires_at: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
      },
    ],
  };
}

function makeMockContext(crossLabSettings: CrossLabSettings): CoachRuntimeContext {
  const ctx = makeSampleCrossAppContext();
  return {
    athlete: DEMO_ATHLETE,
    benchmarks: DEMO_BENCHMARKS,
    sessionLogs: DEMO_SESSION_LOGS,
    readinessLogs: DEMO_READINESS_LOGS,
    activeGoal: DEMO_GOAL,
    activePlan: null,
    gradeScale: 'font',
    crossAppContext: ctx,
    crossLabSettings,
    logReadiness: vi.fn((e) => ({ ...e, score: 80, readinessZone: 'green' as const })),
    addSessionLog: vi.fn(),
    updateGoalAndPlan: vi.fn(),
    ackPeerNote: vi.fn(async () => {}),
    createPeerNote: vi.fn(async () => {}),
    refreshCrossAppContext: vi.fn(async () => ctx),
  };
}

describe('Cross-lab load & AI agent settings', () => {
  it('filters out Fieldwork load and notes when includeFieldworkLoad is false', () => {
    const summary = summarizeCrossAppForCruxlab(
      makeSampleCrossAppContext(),
      Date.now(),
      resolveCrossLabOptions({
        crossAppAgentEnabled: true,
        includeFieldworkLoad: false,
        includeBiegatakLoad: true,
      }),
    );

    expect(summary.fieldwork48h).toHaveLength(0);
    expect(summary.fieldworkFingerFatigue48h).toBe(false);
    expect(summary.maxFieldworkFinger48h).toBe(0);
    expect(summary.biegatak48h).toHaveLength(1);
    expect(summary.biegatakSystemicFatigue48h).toBe(true);
    expect(summary.activePeerNotes.map((n) => n.from_app)).toEqual(['biegatak']);
  });

  it('filters out BiegaTak load and notes when includeBiegatakLoad is false', () => {
    const summary = summarizeCrossAppForCruxlab(
      makeSampleCrossAppContext(),
      Date.now(),
      resolveCrossLabOptions({
        crossAppAgentEnabled: true,
        includeFieldworkLoad: true,
        includeBiegatakLoad: false,
      }),
    );

    expect(summary.biegatak48h).toHaveLength(0);
    expect(summary.biegatakSystemicFatigue48h).toBe(false);
    expect(summary.maxBiegatakLower48h).toBe(0);
    expect(summary.fieldwork48h).toHaveLength(1);
    expect(summary.fieldworkFingerFatigue48h).toBe(true);
    expect(summary.activePeerNotes.map((n) => n.from_app)).toEqual(['fieldwork']);
  });

  it('disables cross_app_coordination skill, cross-lab tools, and DeepSeek tool exposure when crossAppAgentEnabled is false', async () => {
    const context = makeMockContext({
      crossAppAgentEnabled: false,
      includeFieldworkLoad: true,
      includeBiegatakLoad: true,
    });

    const skills = selectCoachSkills('Check Fieldwork and BiegaTak peer notes', context);
    expect(skills.skillIds).not.toContain('cross_app_coordination');

    const getRes = await executeCoachTool('get_cross_app_context', { refresh: false }, context);
    expect(getRes.ok).toBe(false);

    const sendRes = await executeCoachTool(
      'leave_peer_coach_note',
      { toApp: 'fieldwork', category: 'fatigue_warning', priority: 'high', message: 'Skip hangs' },
      context,
    );
    expect(sendRes.ok).toBe(false);

    let capturedTools: { function: { name: string } }[] = [];
    const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}'));
      capturedTools = body.tools ?? [];
      return new Response(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: 'Standalone climbing advice.' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const turn = await runCoachTurn({
      userMessage: 'Check my limiters',
      apiKey: 'sk-test-key',
      context,
      fetchImpl,
    });

    expect(turn.mode).toBe('deepseek');
    const toolNames = capturedTools.map((t) => t.function.name);
    expect(toolNames).not.toContain('get_cross_app_context');
    expect(toolNames).not.toContain('leave_peer_coach_note');
    expect(toolNames).not.toContain('acknowledge_peer_coach_note');
  });
});

describe('Help & Glossary search', () => {
  it('returns all glossary entries with empty query and filters cleanly by abbreviation or category', () => {
    expect(GLOSSARY_LIST.length).toBeGreaterThanOrEqual(60);
    expect(searchGlossaryEntries('')).toHaveLength(GLOSSARY_LIST.length);

    const acwrHits = searchGlossaryEntries('ACWR');
    expect(acwrHits.some((e) => e.id === 'acwr')).toBe(true);

    const byokHits = searchGlossaryEntries('BYOK');
    expect(byokHits.some((e) => e.id === 'byok')).toBe(true);

    const pulleyHits = searchGlossaryEntries('pulley', 'safety_physiology');
    expect(pulleyHits.some((e) => e.id === 'a2_pulley')).toBe(true);
    expect(pulleyHits.some((e) => e.id === 'a4_pulley')).toBe(true);
  });
});
