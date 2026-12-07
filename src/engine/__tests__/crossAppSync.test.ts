import { describe, expect, it } from 'vitest';
import {
  applyCrossAppToSafety,
  evaluateCruxlabHandoffNotes,
  mergeCruxlabLocalAndRemote,
  normalizeCruxlabSessionToLoadEvent,
  summarizeCrossAppForCruxlab,
} from '../../lib/crossAppCoach';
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
});
