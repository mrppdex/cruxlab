import { describe, expect, it } from 'vitest';
import {
  applyCrossAppToSafety,
  evaluateCruxlabHandoffNotes,
  formatLocalIsoDate,
  hasLoggedCruxlabInjury,
  isDemoCruxlabAthlete,
  mergeCruxlabLocalAndRemote,
  normalizeCruxlabSessionToLoadEvent,
  resolvePlannedSessionDate,
  summarizeCrossAppForCruxlab,
} from '../../lib/crossAppCoach';
import { collectRecentCruxlabLoadEvents } from '../../lib/cloudSync';
import {
  getClimbingStoreState,
  registerCruxLabSyncHooks,
} from '../../store/useClimbingStore';
import { assessYouthAndFemaleSafety } from '../safetyGuardrails';
import { DEMO_ATHLETE } from '../../data/demoAthlete';
import type { DailyReadiness, SessionLog } from '../../types/climbing';

describe('CruxLab cloud sync & 3-lab cross-app coaching', () => {
  it('normalizes climbing sessions and emits Fieldwork + BiegaTak handoff notes', () => {
    const session: SessionLog = {
      id: 'sess-101',
      date: '2026-12-07',
      discipline: 'competition',
      title: 'Regional Combined Finals',
      durationMin: 120,
      rpe: 9,
      srpe: 1080,
      fingerLoadIndex: 320,
      avgEdgeMm: 16,
      gripType: 'half_crimp',
      completed: true,
      updatedAt: Date.parse('2026-12-07T18:00:00Z'),
    };
    const readiness: DailyReadiness = {
      date: '2026-12-07',
      sleepQuality: 4,
      fingerStiffness: 2,
      skinCondition: 3,
      motivation: 4,
      soreness: 3,
      readinessZone: 'amber',
      score: 65,
    };

    const ev = normalizeCruxlabSessionToLoadEvent(session, DEMO_ATHLETE);
    expect(ev.sourceApp).toBe('cruxlab');
    expect(ev.modality).toBe('climbing_competition');
    expect(ev.fingerLoad).toBeGreaterThanOrEqual(80);
    expect(ev.upperBodyLoad).toBeGreaterThanOrEqual(70);

    const notes = evaluateCruxlabHandoffNotes(session, ev, readiness);
    expect(notes.some((n) => n.toApp === 'fieldwork' && n.category === 'fatigue_warning')).toBe(true);
    expect(notes.some((n) => n.toApp === 'fieldwork' && n.category === 'injury_caution')).toBe(true);
    expect(notes.some((n) => n.toApp === 'biegatak' && n.category === 'volume_adjustment')).toBe(true);
  });

  it('summarizes Fieldwork + BiegaTak load and layers finger/systemic guardrails into SafetyAssessment', () => {
    const nowMs = Date.parse('2026-12-07T12:00:00Z');
    const summary = summarizeCrossAppForCruxlab(
      {
        app: 'cruxlab',
        recentLoad: [],
        peerLoad: [
          {
            source_app: 'fieldwork',
            external_event_id: 'fw-1',
            occurred_at: '2026-12-06T18:00:00Z',
            local_date: '2026-12-06',
            duration_min: 40,
            modality: 'fingerboard',
            rpe: 8.5,
            finger_load: 72,
            upper_body_load: 75,
            lower_body_load: 15,
            summary: '40m Beastmaker 2000 repeaters',
          },
          {
            source_app: 'biegatak',
            external_event_id: 'bt-1',
            occurred_at: '2026-12-06T08:00:00Z',
            local_date: '2026-12-06',
            duration_min: 90,
            modality: 'run_long',
            rpe: 8,
            lower_body_load: 82,
            cardio_load: 78,
            distance_km: 19.5,
            summary: '19.5 km long run',
          },
        ],
        activePeerNotes: [
          {
            id: 'note-fw-1',
            from_app: 'fieldwork',
            to_app: 'cruxlab',
            category: 'fatigue_warning',
            priority: 'high',
            message: 'Beastmaker max hangs yesterday; avoid full crimp for 48h.',
            created_at: '2026-12-06T19:00:00Z',
            expires_at: '2026-12-08T19:00:00Z',
          },
        ],
      },
      nowMs,
    );

    expect(summary.fieldworkFingerFatigue48h).toBe(true);
    expect(summary.fieldworkUpperFatigue48h).toBe(true);
    expect(summary.biegatakSystemicFatigue48h).toBe(true);
    expect(summary.recommendedZoneFloor).toBe('amber');

    const baseSafety = assessYouthAndFemaleSafety(DEMO_ATHLETE, []);
    const enhanced = applyCrossAppToSafety(baseSafety, summary);
    expect(enhanced.blockedModalities).toContain('high_intensity_finger_loading');
    expect(enhanced.activeRules.some((r) => r.id === 'cross-app-fieldwork-finger')).toBe(true);
    expect(enhanced.activeRules.some((r) => r.id === 'cross-app-biegatak-systemic')).toBe(true);
  });

  it('merges local and remote CruxLab snapshots without losing offline sessions or plan completions', () => {
    const merged = mergeCruxlabLocalAndRemote(
      {
        hasUserEdits: true,
        updatedAt: 5000,
        athletes: [{ id: 'a1', name: 'Maya', updatedAt: 5000 }],
        athlete: { id: 'a1', name: 'Maya', updatedAt: 5000 },
        benchmarks: [{ id: 'b1', date: '2026-12-01', maxHang7sKg: 78 }],
        sessionLogs: [{ id: 's1', date: '2026-12-05', completed: true, updatedAt: 5000 }],
        readinessLogs: [{ date: '2026-12-05', score: 85, updatedAt: 5000 }],
        activePlan: {
          id: 'p1',
          weeks: [{ weekNumber: 1, sessions: [{ id: 'ps1', completed: true }, { id: 'ps2', completed: false }] }],
        },
      },
      {
        hasUserEdits: true,
        updatedAt: 4500,
        athletes: [{ id: 'a1', name: 'Maya', updatedAt: 4000 }],
        athlete: { id: 'a1', name: 'Maya', updatedAt: 4000 },
        benchmarks: [{ id: 'b2', date: '2026-12-06', maxHang7sKg: 80 }],
        sessionLogs: [{ id: 's2', date: '2026-12-06', completed: true, updatedAt: 4500 }],
        readinessLogs: [{ date: '2026-12-06', score: 78, updatedAt: 4500 }],
        activePlan: {
          id: 'p1',
          weeks: [{ weekNumber: 1, sessions: [{ id: 'ps1', completed: false }, { id: 'ps2', completed: true }] }],
        },
      },
    );

    expect(merged.benchmarks.map((b: any) => b.id)).toEqual(['b1', 'b2']);
    expect(merged.sessionLogs.map((s: any) => s.id)).toEqual(['s1', 's2']);
    expect(merged.readinessLogs.length).toBe(2);
    expect(merged.activePlan.weeks[0].sessions[0].completed).toBe(true);
    expect(merged.activePlan.weeks[0].sessions[1].completed).toBe(true);
  });

  it('identifies demo athletes, filters non-injury strings, and skips demo- session handoff notes', () => {
    expect(isDemoCruxlabAthlete(DEMO_ATHLETE)).toBe(true);
    expect(isDemoCruxlabAthlete({ id: 'athlete-real-1' })).toBe(false);
    expect(isDemoCruxlabAthlete(null)).toBe(false);

    expect(hasLoggedCruxlabInjury('')).toBe(false);
    expect(hasLoggedCruxlabInjury('No current pain')).toBe(false);
    expect(hasLoggedCruxlabInjury('none')).toBe(false);
    expect(hasLoggedCruxlabInjury('N/A')).toBe(false);
    expect(hasLoggedCruxlabInjury('Healthy')).toBe(false);
    expect(hasLoggedCruxlabInjury('Pain free.')).toBe(false);
    expect(hasLoggedCruxlabInjury('Left ring A2 pulley soreness')).toBe(true);

    const demoSession: SessionLog = {
      id: 'demo-session-1',
      date: '2026-12-07',
      discipline: 'competition',
      title: 'Demo Finals',
      durationMin: 120,
      rpe: 9.5,
      srpe: 1140,
      fingerLoadIndex: 350,
      avgEdgeMm: 16,
      gripType: 'full_crimp',
      completed: true,
    };
    const lowReadiness: DailyReadiness = {
      date: '2026-12-07',
      sleepQuality: 2,
      fingerStiffness: 1,
      skinCondition: 3,
      motivation: 3,
      soreness: 2,
      readinessZone: 'red',
      score: 40,
    };
    expect(evaluateCruxlabHandoffNotes(demoSession, undefined, lowReadiness)).toEqual([]);
  });

  it('uses planned session date & anchors occurredAt when checking off past sessions after midnight (#76)', () => {
    const postMidnightMs = Date.parse('2026-12-08T00:16:19Z');
    const captured: SessionLog[] = [];
    const unreg = registerCruxLabSyncHooks({
      onSessionCompleted: (sess) => captured.push(sess),
    });

    try {
      const store = getClimbingStoreState();
      store.resetToDemo();
      const baseSnapshot = JSON.parse(store.exportStateJson());
      baseSnapshot.activePlan = {
        id: 'plan-dec-test',
        athleteId: 'athlete-pawel',
        createdAt: '2026-12-07T08:00:00Z',
        goal: getClimbingStoreState().activeGoal,
        selectedModel: 'conjugate',
        modelRationale: 'Test plan',
        orchestratedMeta: {
          orchestratedBy: 'climbing',
          origin: 'coach',
          syncedAt: '2026-12-07T08:00:00Z',
        },
        phases: [],
        banisterForecast: [],
        safetySummary: assessYouthAndFemaleSafety(DEMO_ATHLETE, []),
        weeks: [
          {
            weekNumber: 1,
            startDate: '2026-12-07',
            phaseName: 'Base',
            phaseType: 'max_strength',
            isDeload: false,
            isTaper: false,
            targetTotalLoad: 1200,
            targetFingerLoad: 400,
            sessions: [
              {
                id: 'w1-d0',
                dayOfWeek: 0,
                dayLabel: 'Mon',
                discipline: 'boulder',
                title: 'Boulder Limit',
                focus: 'Limit moves',
                targetDurationMin: 90,
                targetRpe: 8,
                estimatedSrpe: 720,
                estimatedFingerLoad: 240,
                blocks: [{ id: 'b1', name: 'Limit', category: 'bouldering', durationMin: 60, sets: 4, reps: 3, workSec: 10, restSec: 180, targetRpe: 8, instructions: 'Try hard', studyIds: [], edgeMm: 20, gripType: 'half_crimp' }],
                safetyNotes: [],
                studyIds: [],
                completed: false,
              },
              {
                id: 'w1-d3',
                dayOfWeek: 3,
                dayLabel: 'Thu',
                discipline: 'lead',
                title: 'Lead Capacity',
                focus: 'Aerobic',
                targetDurationMin: 80,
                targetRpe: 7,
                estimatedSrpe: 560,
                estimatedFingerLoad: 180,
                blocks: [],
                safetyNotes: [],
                studyIds: [],
                completed: false,
              },
            ],
          },
        ],
      };
      expect(store.importStateJson(JSON.stringify(baseSnapshot))).toBe(true);

      // Check off Monday 2026-12-07 session at 2026-12-08T00:16:19Z -> should record 2026-12-07!
      getClimbingStoreState().togglePlannedSessionCompleted(1, 'w1-d0', postMidnightMs);
      expect(captured).toHaveLength(1);
      expect(captured[0].id).toBe('planned-plan-dec-test-w1-2026-12-07-d0');
      expect(captured[0].date).toBe('2026-12-07');
      expect(captured[0].plannedDate).toBe('2026-12-07');
      expect(captured[0].completionSource).toBe('planned_checkbox');
      expect(
        getClimbingStoreState().sessionLogs.filter((l) => l.date === '2026-12-07' && l.id.startsWith('planned-')),
      ).toHaveLength(1);

      const loadEv = normalizeCruxlabSessionToLoadEvent(captured[0]);
      expect(loadEv.localDate).toBe('2026-12-07');
      expect(loadEv.occurredAt).toBe('2026-12-07T18:00:00.000Z');
      expect(loadEv.metadata?.loggedAt).toBe('2026-12-08T00:16:19.000Z');
      expect(loadEv.metadata?.title).toBe('Boulder Limit');
      expect(loadEv.metadata?.plannedDate).toBe('2026-12-07');
      expect(loadEv.metadata?.completionSource).toBe('planned_checkbox');

      // Check off future Thursday 2026-12-10 session on 2026-12-08 -> should use Dublin today (2026-12-08)
      getClimbingStoreState().togglePlannedSessionCompleted(1, 'w1-d3', Date.parse('2026-12-08T12:00:00Z'));
      expect(captured).toHaveLength(2);
      expect(captured[1].date).toBe(formatLocalIsoDate(Date.parse('2026-12-08T12:00:00Z')));

      // Uncheck removes the deterministic planned log; re-check re-emits onSessionCompleted
      getClimbingStoreState().togglePlannedSessionCompleted(1, 'w1-d0', postMidnightMs);
      expect(getClimbingStoreState().sessionLogs.some((l) => l.id === 'planned-plan-dec-test-w1-2026-12-07-d0')).toBe(false);
      getClimbingStoreState().togglePlannedSessionCompleted(1, 'w1-d0', postMidnightMs);
      expect(captured).toHaveLength(3);
      expect(captured[2].date).toBe('2026-12-07');

      // Manual log on 2026-12-10 (lead) -> unchecking & re-checking w1-d3 links existing manual log without duplicating
      getClimbingStoreState().addSessionLog({
        date: '2026-12-08',
        discipline: 'lead',
        title: 'Manual Lead Session',
        durationMin: 70,
        rpe: 7,
        avgEdgeMm: 20,
        gripType: 'open_hand',
        completed: true,
      });
      const beforeLinkCount = getClimbingStoreState().sessionLogs.length;
      getClimbingStoreState().togglePlannedSessionCompleted(1, 'w1-d3', Date.parse('2026-12-08T12:00:00Z')); // uncheck
      getClimbingStoreState().togglePlannedSessionCompleted(1, 'w1-d3', Date.parse('2026-12-08T12:00:00Z')); // re-check -> links manual
      expect(getClimbingStoreState().sessionLogs.length).toBe(beforeLinkCount - 1);
      const w1d3 = getClimbingStoreState().activePlan?.weeks[0]?.sessions.find((s) => s.id === 'w1-d3');
      expect(w1d3?.linkedLogId).toBeTruthy();
    } finally {
      unreg();
      getClimbingStoreState().resetToDemo();
    }
  });

  it('backfills completed activePlan sessions (e.g. 10 & 12 Dec) missing from sessionLogs (#76)', () => {
    const snap: any = {
      hasUserEdits: true,
      athlete: { ...DEMO_ATHLETE, id: 'athlete-real-pawel', name: 'Pawel' },
      sessionLogs: [
        {
          id: 'planned-w1-w1-d0',
          date: '2026-12-07',
          discipline: 'boulder',
          title: 'Monday Boulder',
          durationMin: 90,
          rpe: 8,
          srpe: 720,
          fingerLoadIndex: 240,
          avgEdgeMm: 20,
          gripType: 'half_crimp',
          completed: true,
          updatedAt: Date.parse('2026-12-08T00:16:19Z'),
        },
      ],
      activePlan: {
        id: 'plan-1',
        weeks: [
          {
            weekNumber: 1,
            startDate: '2026-12-07',
            sessions: [
              {
                id: 'w1-d0',
                dayOfWeek: 0,
                dayLabel: 'Mon',
                discipline: 'boulder',
                title: 'Monday Boulder',
                targetDurationMin: 90,
                targetRpe: 8,
                blocks: [],
                completed: true,
              },
              {
                id: 'w1-d3',
                dayOfWeek: 3,
                dayLabel: 'Thu',
                discipline: 'boulder',
                title: 'Thursday Boulder',
                targetDurationMin: 75,
                targetRpe: 7.5,
                blocks: [],
                completed: true,
              },
              {
                id: 'w1-d5',
                dayOfWeek: 5,
                dayLabel: 'Sat',
                discipline: 'lead',
                title: 'Saturday Lead',
                targetDurationMin: 90,
                targetRpe: 7,
                blocks: [],
                completed: true,
              },
            ],
          },
        ],
      },
    };

    expect(resolvePlannedSessionDate('2026-12-07', { dayOfWeek: 3 })).toBe('2026-12-10');
    const events = collectRecentCruxlabLoadEvents(snap, Date.parse('2026-12-14T16:00:00Z'));
    expect(events.map((e) => e.externalEventId)).toEqual([
      'planned-w1-w1-d0',
      'planned-plan-1-w1-2026-12-10-d3',
      'planned-plan-1-w1-2026-12-12-d5',
    ]);
    expect(events.map((e) => e.localDate)).toEqual(['2026-12-07', '2026-12-10', '2026-12-12']);
    expect(events[0].occurredAt).toBe('2026-12-07T18:00:00.000Z');
  });

  it('propagates athlete RPE, actual minutes, rpeSource=athlete, and hang benchmark fields (#87, #88)', () => {
    const store = getClimbingStoreState();
    store.togglePlannedSessionCompleted(
      1,
      'w1-d0',
      Date.parse('2026-12-07T19:30:00Z'),
      {
        actualRpe: 8.5,
        actualDurationMin: 72,
        rpeSource: 'athlete',
        hangAddedKg: 14,
        hangSec: 10,
        bodyweightKg: 71.5,
        benchmarkTest: 'maxhang_20mm_halfcrimp',
      },
    );
    const updated = getClimbingStoreState();
    const log = updated.sessionLogs.find((l) => l.date === '2026-12-07' && l.id.startsWith('planned-'));
    expect(log).toBeTruthy();
    expect(log?.rpe).toBe(8.5);
    expect(log?.durationMin).toBe(72);
    expect(log?.rpeSource).toBe('athlete');
    expect(log?.origin).toBe('athlete');
    expect(log?.hangAddedKg).toBe(14);
    expect(log?.benchmarkTest).toBe('maxhang_20mm_halfcrimp');

    const loadEv = normalizeCruxlabSessionToLoadEvent(log!, updated.athlete);
    expect(loadEv.metadata?.rpeSource).toBe('athlete');
    expect(loadEv.metadata?.hangAddedKg).toBe(14);
    expect(loadEv.metadata?.hangSec).toBe(10);
    expect(loadEv.metadata?.bodyweightKg).toBe(71.5);
    expect(loadEv.metadata?.benchmarkTest).toBe('maxhang_20mm_halfcrimp');

    const collected = collectRecentCruxlabLoadEvents(
      {
        ...updated,
        hasUserEdits: true,
        athlete: { ...updated.athlete, id: 'ath-pawel', name: 'Pawel' },
      } as any,
      Date.parse('2026-12-08T10:00:00Z'),
    );
    const dec07 = collected.filter((e) => e.localDate === '2026-12-07');
    expect(dec07).toHaveLength(1);
  });
});
