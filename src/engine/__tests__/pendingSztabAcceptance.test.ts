import { describe, expect, it } from 'vitest';
import { DEMO_ATHLETE, DEMO_GOAL } from '../../data/demoAthlete';
import {
  mergeCruxlabLocalAndRemote,
  mergePendingSztabSessionsIntoPlan,
} from '../../lib/crossAppCoach';
import { getClimbingStoreState, getCruxLabSyncSnapshot } from '../../store/useClimbingStore';
import type { PendingSztabProposal, PlannedSession, TrainingPlan } from '../../types/climbing';

function makeSession(id: string, dayOfWeek: number, sessionDate: string, title: string): PlannedSession {
  return {
    id,
    dayOfWeek,
    dayLabel: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][dayOfWeek] ?? 'Mon',
    discipline: 'boulder',
    title,
    focus: 'Strength & Technique',
    targetDurationMin: 75,
    targetRpe: 7,
    estimatedSrpe: 525,
    estimatedFingerLoad: 55,
    blocks: [],
    safetyNotes: [],
    studyIds: [],
    orchestratedMeta: {
      orchestratedBy: 'sztab',
      syncedAt: '2026-12-07T08:00:00Z',
      sessionDate,
    },
  };
}

function makeProposal(): PendingSztabProposal {
  const s1 = makeSession('sz-mon', 0, '2026-12-07', 'SZTAB Limit Boulder');
  const s2 = makeSession('sz-wed', 2, '2026-12-09', 'SZTAB Technical ARC');
  const s3 = makeSession('sz-fri', 4, '2026-12-11', 'SZTAB Power Endurance');

  const plan: TrainingPlan = {
    id: 'plan-sztab-test',
    athleteId: DEMO_ATHLETE.id,
    createdAt: '2026-12-07T08:00:00Z',
    goal: DEMO_GOAL,
    selectedModel: 'conjugate',
    modelRationale: 'SZTAB multi-sport microcycle',
    phases: [],
    weeks: [
      {
        weekNumber: 1,
        startDate: '2026-12-07',
        phaseName: 'SZTAB Week 1',
        phaseType: 'max_strength',
        isDeload: false,
        isTaper: false,
        targetTotalLoad: 1575,
        targetFingerLoad: 165,
        sessions: [s1, s2, s3],
      },
    ],
    banisterForecast: [],
    safetySummary: {
      ageGroup: 'adult',
      isYouth: false,
      isMasters: false,
      maturityOffsetYears: 10,
      phvStatus: 'post_phv',
      epiphysealRiskLevel: 'low',
      redsGuardrailActive: false,
      activeRules: [],
      blockedModalities: [],
    },
    orchestratedMeta: {
      orchestratedBy: 'sztab',
      syncedAt: '2026-12-07T08:00:00Z',
      proposalId: 'prop-123',
    },
  };

  return {
    proposalId: 'prop-123',
    pushedAt: '2026-12-07T08:00:00Z',
    weekStartDate: '2026-12-07',
    priorityTier: 'secondary_build',
    rationale: 'Balanced climbing + running week',
    plan,
    sessions: [
      { ...s1, sessionDate: '2026-12-07', acceptanceStatus: 'pending' },
      { ...s2, sessionDate: '2026-12-09', acceptanceStatus: 'pending' },
      { ...s3, sessionDate: '2026-12-11', acceptanceStatus: 'pending' },
    ],
  };
}

describe('Non-Destructive Partial SZTAB Plan Acceptance', () => {
  it('creates a clean orchestrated TrainingPlan with only accepted sessions when activePlan is null', () => {
    const proposal = makeProposal();
    const merged = mergePendingSztabSessionsIntoPlan(
      null,
      proposal,
      new Set(['sz-mon', 'sz-fri']),
    );

    expect(merged.orchestratedMeta?.orchestratedBy).toBe('sztab');
    expect(merged.orchestratedMeta?.proposalId).toBe('prop-123');
    expect(merged.weeks[0].sessions.map((s) => s.id)).toEqual(['sz-mon', 'sz-fri']);
  });

  it('merges selected sessions into existing activePlan by day/date and leaves unchecked days untouched', () => {
    const proposal = makeProposal();
    const existingWed = makeSession('local-wed', 2, '2026-12-09', 'My Existing Wed Session');
    const existingSat = makeSession('local-sat', 5, '2026-12-12', 'My Existing Sat Session');

    const activePlan: TrainingPlan = {
      ...proposal.plan,
      id: 'local-active-plan',
      weeks: [
        {
          ...proposal.plan.weeks[0],
          sessions: [existingWed, existingSat],
        },
      ],
    };

    // Accept only Monday ('sz-mon'); leave Wednesday and Saturday untouched
    const merged = mergePendingSztabSessionsIntoPlan(activePlan, proposal, new Set(['sz-mon']));
    const ids = merged.weeks[0].sessions.map((s) => s.id);
    expect(ids).toEqual(['sz-mon', 'local-wed', 'local-sat']);
  });

  it('updates store non-destructively and preserves tombstone deletes in cloud merge', () => {
    const store = getClimbingStoreState();
    store.resetToDemo();

    const proposal = makeProposal();
    store.setPendingSztabProposal(proposal);
    expect(getClimbingStoreState().pendingSztabProposal?.proposalId).toBe('prop-123');

    // Accept only sz-mon
    store.acceptPendingSztabSessions(['sz-mon']);
    const afterPartial = getClimbingStoreState();
    expect(afterPartial.pendingSztabProposal).not.toBeNull();
    expect(
      afterPartial.pendingSztabProposal?.sessions.find((s) => s.id === 'sz-mon')?.acceptanceStatus,
    ).toBe('accepted');
    expect(
      afterPartial.pendingSztabProposal?.sessions.find((s) => s.id === 'sz-wed')?.acceptanceStatus,
    ).toBe('pending');
    expect(
      afterPartial.activePlan?.weeks[0].sessions.some((s) => s.id === 'sz-mon'),
    ).toBe(true);

    // Reject remaining pending sessions
    store.rejectPendingSztabProposal();
    expect(getClimbingStoreState().pendingSztabProposal).toBeNull();

    // Add & delete memory, then verify merge respects deletedMemoryIds tombstone
    const mem = store.addCoachMemory({
      category: 'injury',
      fact: 'Left ring A2 pulley sensitive to full crimp',
    });
    expect(getClimbingStoreState().coachMemories.some((m) => m.id === mem.id)).toBe(true);

    store.deleteCoachMemory(mem.id);
    const localSnap = getCruxLabSyncSnapshot();
    expect(localSnap.coachMemories.some((m) => m.id === mem.id)).toBe(false);
    expect(localSnap.deletedMemoryIds).toContain(mem.id);

    const merged = mergeCruxlabLocalAndRemote(localSnap, {
      hasUserEdits: true,
      coachMemories: [mem],
      deletedMemoryIds: [],
    });
    expect(merged.coachMemories.some((m: any) => m.id === mem.id)).toBe(false);
    expect(merged.deletedMemoryIds).toContain(mem.id);
  });
});
