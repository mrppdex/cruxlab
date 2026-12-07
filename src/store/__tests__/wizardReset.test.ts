import { beforeEach, describe, expect, it } from 'vitest';
import type { CoachMessage } from '../../coach/types';
import { DEMO_ATHLETE, DEMO_BENCHMARKS } from '../../data/demoAthlete';
import type { AthleteProfile, BenchmarkTest } from '../../types/climbing';
import {
  applyCruxLabRemoteSnapshot,
  getClimbingStoreState,
  getCruxLabSyncSnapshot,
} from '../useClimbingStore';

const MASTERS_BOULDER_PROFILE: Omit<AthleteProfile, 'id'> = {
  name: 'Pawel Boulder',
  age: 42,
  sex: 'male',
  heightCm: 180,
  weightKg: 76,
  yearsClimbing: 8,
  trainingHoursPerWeek: 8,
  preferredTrainingDays: [0, 2, 4, 5], // Mon, Wed, Fri, Sat
  primaryDiscipline: 'boulder',
  currentBoulderIrcra: 21, // Font 7B / V8
  currentLeadIrcra: 18,
  flashBoulderIrcra: 19,
  onsightLeadIrcra: 16,
  equipmentAccess: ['20mm_hangboard', 'kilter_board', 'spray_wall', 'pullup_bar'],
  injuryNotes: 'No current pain',
};

const OPTIONAL_BENCHMARK: Omit<BenchmarkTest, 'id'> = {
  date: '2026-12-07',
  maxHang7sKg: 105,
  maxHangEdgeMm: 20,
  rfd200msKgPerSec: 340,
  pullupMaxAddedKg: 25,
  criticalForceKg: 42,
  wPrimeKgSec: 1800,
  shoulderMobilityScore: 8,
  hipMobilityScore: 7,
  notes: 'Baseline set via Guided Setup Wizard',
};

describe('CruxLab store wizard reset, discipline sync & coach state', () => {
  beforeEach(() => {
    getClimbingStoreState().resetToDemo();
  });

  it('starts in demo mode with Maya Chen logs, readiness entries, and benchmarks', () => {
    const state = getClimbingStoreState();
    expect(state.athlete.id).toBe(DEMO_ATHLETE.id);
    expect(state.sessionLogs.length).toBeGreaterThan(0);
    expect(state.readinessLogs.length).toBeGreaterThan(0);
    expect(state.benchmarks.length).toBeGreaterThan(0);
    expect(state.coachSettings).toEqual({ model: 'deepseek-chat' });
    expect(state.coachHistory).toEqual([]);
  });

  it('completeWizardSetup for a 42yo male boulder-only climber (without benchmark) erases all demo data and generates a boulder-only plan', () => {
    const store = getClimbingStoreState();
    store.appendCoachMessages([
      {
        id: 'demo-msg-1',
        role: 'user',
        content: 'Old demo chat message',
        createdAt: 1700000000000,
      },
    ]);

    store.completeWizardSetup({
      profile: MASTERS_BOULDER_PROFILE,
      goalType: 'difficulty_grade',
      targetBoulderIrcra: 23,
    });

    const next = getClimbingStoreState();
    const syncSnap = getCruxLabSyncSnapshot();

    // Demo logs & benchmarks completely erased
    expect(next.sessionLogs).toEqual([]);
    expect(next.readinessLogs).toEqual([]);
    expect(next.benchmarks).toEqual([]);
    expect(next.coachHistory).toEqual([]);

    // Athlete cleanly replaced and Maya Chen removed
    expect(next.athlete.name).toBe('Pawel Boulder');
    expect(next.athlete.age).toBe(42);
    expect(next.athlete.sex).toBe('male');
    expect(next.athlete.primaryDiscipline).toBe('boulder');
    expect(next.athlete.id).not.toBe(DEMO_ATHLETE.id);
    expect(next.athletes.some((a) => a.id === DEMO_ATHLETE.id)).toBe(false);
    expect(next.athletes.some((a) => a.id === next.athlete.id)).toBe(true);

    // Goal matches boulder-only with demo comp dates wiped
    expect(next.activeGoal.discipline).toBe('boulder');
    expect(next.activeGoal.type).toBe('difficulty_grade');
    expect(next.activeGoal.targetBoulderIrcra).toBe(23);
    expect(next.activeGoal.tuneUpCompDates).toEqual([]);
    expect(next.activeGoal.preferredTrainingDays).toEqual([0, 2, 4, 5]);
    expect(next.activeGoal.sessionsPerWeek).toBe(4);
    expect(next.activeGoal.competitionName).toBeUndefined();

    // Active plan has ZERO lead sessions and masters safety profile
    expect(next.activePlan).not.toBeNull();
    const allSessions = next.activePlan!.weeks.flatMap((w) => w.sessions);
    expect(allSessions.length).toBeGreaterThan(0);
    expect(allSessions.filter((s) => s.discipline === 'lead')).toEqual([]);
    expect(next.activePlan!.safetySummary.ageGroup).toBe('masters');
    expect(next.activePlan!.safetySummary.isYouth).toBe(false);
    expect(next.activePlan!.safetySummary.isMasters).toBe(true);

    // Sync metadata marks user edits and stamps all reset sections
    expect(syncSnap.hasUserEdits).toBe(true);
    for (const section of [
      'athlete',
      'benchmarks',
      'sessionLogs',
      'readinessLogs',
      'activeGoal',
      'activePlan',
      'coachHistory',
    ]) {
      expect(syncSnap.sectionTimestamps?.[section]).toBeGreaterThan(0);
    }
  });

  it('completeWizardSetup with an optional benchmark erases demo benchmarks and stores only the new benchmark', () => {
    const store = getClimbingStoreState();
    store.completeWizardSetup({
      profile: MASTERS_BOULDER_PROFILE,
      goalType: 'difficulty_grade',
      targetBoulderIrcra: 23,
      optionalBenchmark: OPTIONAL_BENCHMARK,
    });

    const next = getClimbingStoreState();
    const demoIds = new Set(DEMO_BENCHMARKS.map((b) => b.id));

    expect(next.sessionLogs).toEqual([]);
    expect(next.readinessLogs).toEqual([]);
    expect(next.benchmarks).toHaveLength(1);
    expect(demoIds.has(next.benchmarks[0].id)).toBe(false);
    expect(next.benchmarks[0].id).not.toBe('bench-1');
    expect(next.benchmarks[0].id).not.toBe('bench-2');
    expect(next.benchmarks[0]).toMatchObject({
      maxHang7sKg: 105,
      maxHangEdgeMm: 20,
      criticalForceKg: 42,
      rfd200msKgPerSec: 340,
      pullupMaxAddedKg: 25,
    });

    const allSessions = next.activePlan!.weeks.flatMap((w) => w.sessions);
    expect(allSessions.filter((s) => s.discipline === 'lead')).toEqual([]);
    expect(getCruxLabSyncSnapshot().hasUserEdits).toBe(true);
  });

  it('updateAthlete syncs activeGoal.discipline and regenerates activePlan when primaryDiscipline changes', () => {
    const store = getClimbingStoreState();
    store.completeWizardSetup({
      profile: MASTERS_BOULDER_PROFILE,
      goalType: 'difficulty_grade',
    });

    expect(getClimbingStoreState().activeGoal.discipline).toBe('boulder');

    // Switch primaryDiscipline to lead
    getClimbingStoreState().updateAthlete({ primaryDiscipline: 'lead' });
    const afterLead = getClimbingStoreState();
    expect(afterLead.athlete.primaryDiscipline).toBe('lead');
    expect(afterLead.activeGoal.discipline).toBe('lead');
    const leadPlanSessions = afterLead.activePlan!.weeks.flatMap((w) => w.sessions);
    expect(leadPlanSessions.some((s) => s.discipline === 'lead')).toBe(true);
    expect(leadPlanSessions.filter((s) => s.discipline === 'boulder')).toEqual([]);
  });

  it('coachSettings never persists apiKey/token and coachHistory caps at 60 messages', () => {
    const store = getClimbingStoreState();

    // Pass accidental apiKey via unsafe cast
    store.updateCoachSettings({
      model: 'deepseek-reasoner',
      baseUrl: 'https://api.deepseek.com/',
      ...({ apiKey: 'sk-secret-must-be-stripped', token: 'tok-secret' } as Record<string, unknown>),
    });

    const afterSettings = getClimbingStoreState();
    expect(afterSettings.coachSettings).toEqual({
      model: 'deepseek-reasoner',
      baseUrl: 'https://api.deepseek.com',
    });
    expect('apiKey' in (afterSettings.coachSettings as unknown as Record<string, unknown>)).toBe(false);
    expect('token' in (afterSettings.coachSettings as unknown as Record<string, unknown>)).toBe(false);

    // Append 75 messages -> capped at last 60
    const batch: CoachMessage[] = Array.from({ length: 75 }, (_, i) => ({
      id: `msg-${i + 1}`,
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `Message #${i + 1}`,
      createdAt: 1700000000000 + i * 1000,
    }));
    store.appendCoachMessages(batch);

    const afterHistory = getClimbingStoreState();
    expect(afterHistory.coachHistory).toHaveLength(60);
    expect(afterHistory.coachHistory[0].id).toBe('msg-16');
    expect(afterHistory.coachHistory[59].id).toBe('msg-75');

    store.clearCoachHistory();
    expect(getClimbingStoreState().coachHistory).toEqual([]);
  });

  it('migratePersistedData strips leaked apiKey and normalizes missing athlete.primaryDiscipline', () => {
    const snap = getCruxLabSyncSnapshot();
    const { primaryDiscipline: _omitted, ...athleteWithoutDisc } = snap.athlete;

    applyCruxLabRemoteSnapshot({
      ...snap,
      athlete: athleteWithoutDisc as AthleteProfile,
      activeGoal: {
        ...snap.activeGoal,
        discipline: 'boulder',
      },
      coachSettings: {
        model: 'deepseek-flash',
        ...({ apiKey: 'sk-leaked-remote-key' } as Record<string, unknown>),
      } as never,
    });

    const migrated = getClimbingStoreState();
    expect(migrated.athlete.primaryDiscipline).toBe('boulder');
    expect(migrated.coachSettings).toEqual({ model: 'deepseek-flash' });
    expect('apiKey' in (migrated.coachSettings as unknown as Record<string, unknown>)).toBe(false);
  });
});
