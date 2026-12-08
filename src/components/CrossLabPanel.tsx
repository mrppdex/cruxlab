import { useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  Cloud,
  Dumbbell,
  Footprints,
  RefreshCw,
  Send,
} from 'lucide-react';
import { cloudSync, type CloudSyncStatus } from '../lib/cloudSync';
import { resolveCrossLabOptions, summarizeCrossAppForCruxlab } from '../lib/crossAppCoach';
import { useClimbingStore } from '../store/useClimbingStore';
import type {
  CoachingAppId,
  CrossAppContextSummary,
  CrossAppPeerNote,
} from '../types/climbing';

export interface CrossLabPanelProps {
  cloudStatus: CloudSyncStatus;
  crossAppContext: CrossAppContextSummary | null;
  onOpenAuth: () => void;
}

export function CrossLabPanel({
  cloudStatus,
  crossAppContext,
  onOpenAuth,
}: CrossLabPanelProps) {
  const { crossLabSettings } = useClimbingStore();
  const [targetApp, setTargetApp] = useState<Exclude<CoachingAppId, 'cruxlab'>>('fieldwork');
  const [category, setCategory] = useState<CrossAppPeerNote['category']>('fatigue_warning');
  const [priority, setPriority] = useState<CrossAppPeerNote['priority']>('medium');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [sentNotice, setSentNotice] = useState<string | null>(null);

  const summary = summarizeCrossAppForCruxlab(
    crossAppContext,
    Date.now(),
    resolveCrossLabOptions(crossLabSettings),
  );

  if (!cloudStatus.user) {
    return (
      <section className="telemetry-card p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-mono-telemetry uppercase tracking-wider text-[var(--accent-lead)]">
            <Cloud className="h-4 w-4" aria-hidden="true" />
            <span>Cloud Save &amp; Cross-Lab Coaching</span>
          </div>
          <h2 className="font-display text-lg font-bold">
            Sync CruxLab with Fieldwork &amp; BiegaTak
          </h2>
          <p className="text-xs text-[var(--text-secondary)] max-w-2xl">
            Sign in with your PAWEL-DOS account to save your climbing progress in the cloud and
            automatically share finger, upper-body, and systemic fatigue signals across all three
            coaching labs.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenAuth}
          className="shrink-0 inline-flex items-center gap-2 rounded-xl bg-[var(--accent-lead)] px-4 py-2.5 text-xs font-semibold text-white cursor-pointer hover:opacity-90"
        >
          <Cloud className="h-4 w-4" aria-hidden="true" />
          Sign In to Sync
        </button>
      </section>
    );
  }

  const handleSendNote = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (!trimmed) return;
    setSending(true);
    setSentNotice(null);
    try {
      await cloudSync.createPeerNote({
        fromApp: 'cruxlab',
        toApp: targetApp,
        category,
        priority,
        message: trimmed,
        ttlHours: 48,
      });
      await cloudSync.refreshCrossAppContext();
      setMessage('');
      setSentNotice(`Sent handoff note to ${targetApp === 'fieldwork' ? 'Fieldwork' : 'BiegaTak'}.`);
      setTimeout(() => setSentNotice(null), 3000);
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="telemetry-card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-mono-telemetry uppercase tracking-wider text-[var(--accent-lead)]">
            <Activity className="h-4 w-4" aria-hidden="true" />
            <span>3-Lab Coaching Sync · Connected</span>
          </div>
          <h2 className="font-display text-lg font-bold">
            Cross-Lab Load &amp; Coach Handoffs
          </h2>
        </div>
        <button
          type="button"
          disabled={refreshing}
          onClick={async () => {
            setRefreshing(true);
            try {
              await cloudSync.syncNow('push');
              await cloudSync.refreshCrossAppContext();
            } finally {
              setRefreshing(false);
            }
          }}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          Refresh Labs
        </button>
      </div>

      {/* 48h / 7d Load Cards from Peer Labs */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div
          className={`rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 space-y-1.5 ${
            !crossLabSettings.includeFieldworkLoad ? 'opacity-65' : ''
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
              <Dumbbell className="h-3.5 w-3.5 text-[var(--accent-boulder)]" aria-hidden="true" />
              Fieldwork (Strength &amp; Beastmaker)
            </span>
            {crossLabSettings.includeFieldworkLoad ? (
              <span className="font-mono-telemetry text-[11px] text-[var(--text-muted)]">
                {summary.fieldwork48h.length} in 48h · {summary.fieldwork7d.length} in 7d
              </span>
            ) : (
              <span className="rounded bg-[var(--bg-surface-muted)] px-1.5 py-0.5 font-mono-telemetry text-[10px] uppercase text-[var(--text-muted)]">
                Disabled
              </span>
            )}
          </div>
          {crossLabSettings.includeFieldworkLoad ? (
            <>
              <div className="text-xs text-[var(--text-secondary)]">
                Peak 48h finger load:{' '}
                <strong className="font-mono-telemetry text-[var(--text-primary)]">
                  {summary.maxFieldworkFinger48h}/100
                </strong>{' '}
                · Upper:{' '}
                <strong className="font-mono-telemetry text-[var(--text-primary)]">
                  {summary.maxFieldworkUpper48h}/100
                </strong>
              </div>
              {summary.fieldwork48h[0]?.summary && (
                <div className="text-[11px] text-[var(--text-muted)] truncate">
                  Latest: {summary.fieldwork48h[0].summary}
                </div>
              )}
            </>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">
              Fieldwork cross-lab load is disabled in Settings.
            </p>
          )}
        </div>

        <div
          className={`rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 space-y-1.5 ${
            !crossLabSettings.includeBiegatakLoad ? 'opacity-65' : ''
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
              <Footprints className="h-3.5 w-3.5 text-[var(--accent-optimal)]" aria-hidden="true" />
              BiegaTak (Running Telemetry)
            </span>
            {crossLabSettings.includeBiegatakLoad ? (
              <span className="font-mono-telemetry text-[11px] text-[var(--text-muted)]">
                {summary.biegatak48h.length} in 48h · {summary.biegatak7d.length} in 7d
              </span>
            ) : (
              <span className="rounded bg-[var(--bg-surface-muted)] px-1.5 py-0.5 font-mono-telemetry text-[10px] uppercase text-[var(--text-muted)]">
                Disabled
              </span>
            )}
          </div>
          {crossLabSettings.includeBiegatakLoad ? (
            <>
              <div className="text-xs text-[var(--text-secondary)]">
                Peak 48h lower-body load:{' '}
                <strong className="font-mono-telemetry text-[var(--text-primary)]">
                  {summary.maxBiegatakLower48h}/100
                </strong>
              </div>
              {summary.biegatak48h[0]?.summary && (
                <div className="text-[11px] text-[var(--text-muted)] truncate">
                  Latest: {summary.biegatak48h[0].summary}
                </div>
              )}
            </>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">
              BiegaTak cross-lab load is disabled in Settings.
            </p>
          )}
        </div>
      </div>

      {/* Active Incoming Peer Notes */}
      {summary.activePeerNotes.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] font-mono-telemetry uppercase tracking-wider text-[var(--text-muted)]">
            Active Peer Coach Notes ({summary.activePeerNotes.length})
          </div>
          {summary.activePeerNotes.map((note) => (
            <div
              key={note.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-[var(--accent-warning-border)] bg-[var(--accent-warning-soft)] px-3.5 py-2.5"
            >
              <div className="space-y-0.5 text-xs">
                <div className="flex items-center gap-2 font-mono-telemetry text-[10px] uppercase font-semibold">
                  <AlertTriangle className="h-3.5 w-3.5 text-[var(--accent-warning)]" aria-hidden="true" />
                  <span>
                    From {note.from_app} · {note.priority} · {note.category.replace('_', ' ')}
                  </span>
                </div>
                <p className="text-[var(--text-primary)]">{note.message}</p>
              </div>
              <button
                type="button"
                onClick={() => void cloudSync.ackPeerNote(note.id)}
                className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-semibold hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              >
                <Check className="h-3 w-3" aria-hidden="true" />
                Acknowledge
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Send Coach Note to Peer Lab */}
      {crossLabSettings.crossAppAgentEnabled ? (
        <form
          onSubmit={handleSendNote}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 space-y-2.5"
        >
        <div className="text-[11px] font-mono-telemetry uppercase tracking-wider text-[var(--text-muted)]">
          Send Coach Note to Peer Lab
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Target lab"
            value={targetApp}
            onChange={(e) => setTargetApp(e.target.value as Exclude<CoachingAppId, 'cruxlab'>)}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="fieldwork">To: Fieldwork</option>
            <option value="biegatak">To: BiegaTak</option>
          </select>
          <select
            aria-label="Note category"
            value={category}
            onChange={(e) => setCategory(e.target.value as CrossAppPeerNote['category'])}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="fatigue_warning">Fatigue Warning</option>
            <option value="volume_adjustment">Volume Adjustment</option>
            <option value="injury_caution">Injury Caution</option>
            <option value="recovery_clear">Recovery Clear</option>
            <option value="goal_alignment">Goal Alignment</option>
          </select>
          <select
            aria-label="Note priority"
            value={priority}
            onChange={(e) => setPriority(e.target.value as CrossAppPeerNote['priority'])}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="e.g. Right A2 pulley felt tweaky on 15mm edge; skip heavy hangs for 48h."
            className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-lead)]"
          />
          <button
            type="submit"
            disabled={sending || !message.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-lead)] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            Send
          </button>
        </div>
        {sentNotice && <div className="text-xs text-[var(--accent-optimal)]">{sentNotice}</div>}
      </form>
      ) : (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 py-2.5 text-xs text-[var(--text-muted)]">
          Cross-Lab AI Agent handoffs are disabled in Settings. Enable it in AI Coach or Profile &amp; Safety to send or receive peer coach notes.
        </div>
      )}
    </section>
  );
}
