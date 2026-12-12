import { describe, expect, it } from 'vitest';
import {
  canonicalizeSportDeepLink,
  extractRemoteCalendarSessions,
} from '../CrossAppCalendarModal';
import { normalizePeerNote, parsePeerNoteContext } from '../../lib/cloudSync';

describe('CrossAppCalendarModal remote extraction & deep-link canonicalization', () => {
  it('extracts sessions from real sztab, fieldwork, and biegatak cloud state shapes', () => {
    const sessions = extractRemoteCalendarSessions({
      sztabState: {
        activeProposalId: 'prop-sz-1',
        activePlan: {
          sessions: [
            {
              id: 'sz-run-1',
              sport: 'biegatak',
              trackId: 'running',
              date: '2026-12-08',
              slot: 'lunch',
              startTime: '12:30',
              durationMin: 45,
              title: 'Threshold Cruise',
              category: 'threshold',
              intensity: 'high',
              acceptanceStatus: 'accepted',
              deepLink: '/biegatak/?coach=1',
            },
          ],
        },
        sessions: [
          {
            id: 'sz-fallback-should-not-override-active',
            sport: 'biegatak',
            date: '2026-12-09',
            title: 'Fallback Only',
          },
        ],
      },
      fieldworkState: {
        adaptive: {
          pendingSztabProposal: {
            proposalId: 'prop-fw-1',
            decisions: {
              'sz-fw-am': 'accepted',
              'sz-fw-pm': 'rejected',
            },
            sessions: [
              {
                id: 'sz-fw-am',
                trackId: 'fingerboard',
                date: '2026-12-09',
                durationMin: 40,
                title: 'Fingerboard Max Hangs',
                planId: 'climb',
                climbFocus: 'fingers',
              },
              {
                id: 'sz-fw-pm',
                trackId: 'runner_strength',
                date: '2026-12-09',
                durationMin: 35,
                title: 'Runner Eccentrics',
                planId: 'run',
              },
            ],
          },
          orchestratedPlan: {
            proposalId: 'prop-fw-orch',
            sessions: [
              {
                id: 'fw-orch-1',
                trackId: 'handstands',
                date: '2026-12-10',
                durationMin: 30,
                title: 'Handstand Balance',
                planId: 'hands',
              },
            ],
          },
        },
      },
      biegatakState: {
        coachStore: {
          orchestratedPlan: {
            directiveId: 'dir-bt-1',
            sessions: [
              {
                id: 'bt-orch-1',
                date: '2026-12-11',
                durationMin: 60,
                name: 'Steady Aerobic Run',
                modality: 'easy_run',
                distanceKm: 11.2,
                intensity: 'low',
              },
            ],
          },
          pendingSztabPlan: {
            proposalId: 'prop-bt-pending',
            decisions: { 'bt-pend-1': 'pending' },
            sessions: [
              {
                id: 'bt-pend-1',
                date: '2026-12-12',
                durationMin: 90,
                name: 'Sunday Long Run',
                modality: 'long_run',
                distanceKm: 16.5,
              },
            ],
          },
        },
      },
    });

    // activePlan.sessions takes precedence over state.sessions when present
    expect(sessions.some((s) => s.id === 'sz-fallback-should-not-override-active')).toBe(false);

    const szRun = sessions.find((s) => s.id === 'sz-run-1');
    expect(szRun).toBeDefined();
    expect(szRun?.deepLink).toBe('/biegatak/dist/index.html');
    expect(szRun?.acceptanceStatus).toBe('accepted');

    const fwAm = sessions.find((s) => s.id === 'sz-fw-am');
    const fwPm = sessions.find((s) => s.id === 'sz-fw-pm');
    expect(fwAm?.acceptanceStatus).toBe('accepted');
    expect(fwPm?.acceptanceStatus).toBe('rejected');
    expect(fwAm?.deepLink).toBe('/strength/index.html');

    const fwOrch = sessions.find((s) => s.id === 'fw-orch-1');
    expect(fwOrch?.acceptanceStatus).toBe('accepted');

    const btOrch = sessions.find((s) => s.id === 'bt-orch-1');
    expect(btOrch?.acceptanceStatus).toBe('accepted');
    expect(btOrch?.specSummary).toBe('11.2 km · 60m');
    expect(btOrch?.deepLink).toBe('/biegatak/dist/index.html');

    const btPend = sessions.find((s) => s.id === 'bt-pend-1');
    expect(btPend?.acceptanceStatus).toBe('pending');
  });

  it('falls back to sztab state.sessions when activePlan.sessions is absent and canonicalizes non-301 links', () => {
    const sessions = extractRemoteCalendarSessions({
      sztabState: {
        sessions: [
          {
            id: 'sz-climb-1',
            sport: 'cruxlab',
            date: '2026-12-13',
            durationMin: 75,
            title: 'Boulder Limit',
            deepLink: '/cruxlab/',
          },
        ],
      },
    });

    expect(sessions).toHaveLength(1);
    expect(sessions[0].deepLink).toBe('/cruxlab/dist/index.html#plan');

    expect(canonicalizeSportDeepLink('/biegatak/?coach=1', 'biegatak')).toBe(
      '/biegatak/dist/index.html',
    );
    expect(canonicalizeSportDeepLink('/strength/', 'fieldwork')).toBe('/strength/index.html');
    expect(canonicalizeSportDeepLink('/cruxlab/', 'cruxlab')).toBe(
      '/cruxlab/dist/index.html#plan',
    );
    expect(canonicalizeSportDeepLink('/cruxlab/#coach', 'cruxlab')).toBe(
      '/cruxlab/dist/index.html#coach',
    );
    expect(canonicalizeSportDeepLink('/sztab/', 'cruxlab')).toBe('/sztab/dist/index.html');
  });

  it('parses and normalizes peer note context_json cleanly when context is absent', () => {
    const stringNote: Record<string, any> = {
      id: 'n1',
      from_app: 'sztab',
      to_app: 'cruxlab',
      category: 'goal_alignment',
      priority: 'medium',
      message: 'Proposal ready',
      created_at: '2026-12-08T10:00:00Z',
      expires_at: '2026-12-15T10:00:00Z',
      context_json: JSON.stringify({ kind: 'plan_acceptance', proposalId: 'p-1' }),
    };
    expect(parsePeerNoteContext(stringNote)).toEqual({
      kind: 'plan_acceptance',
      proposalId: 'p-1',
    });
    const normalized = normalizePeerNote(stringNote);
    expect(normalized.context).toEqual({ kind: 'plan_acceptance', proposalId: 'p-1' });
    expect(normalized.context_json).toEqual({ kind: 'plan_acceptance', proposalId: 'p-1' });

    const objNote = {
      ...stringNote,
      id: 'n2',
      context_json: { kind: 'load_hint', fingerLoad: 72 },
    };
    expect(parsePeerNoteContext(objNote)).toEqual({ kind: 'load_hint', fingerLoad: 72 });
    expect(parsePeerNoteContext({ context_json: 'not-valid-json' })).toBeNull();
  });
});
