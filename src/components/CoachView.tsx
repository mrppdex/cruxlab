import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Cpu,
  Dumbbell,
  Eye,
  EyeOff,
  Footprints,
  KeyRound,
  Loader2,
  RefreshCw,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  User,
  Wrench,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_DEEPSEEK_BASE_URL,
  DEFAULT_GEMINI_BASE_URL,
  DEEPSEEK_MODELS,
  GEMINI_MODELS,
  getStoredApiKeyForProvider,
  getStoredDeepSeekApiKey,
  getStoredGeminiApiKey,
  resolveCoachProvider,
  resolveModelName,
  testCoachConnection,
} from '../coach/deepseek';
import { runCoachTurn } from '../coach/harness';
import { getCoachSkillById } from '../coach/skills';
import type {
  CoachGoalPatch,
  CoachMessage,
  CoachModelId,
  CoachProvider,
  CoachRuntimeContext,
  CoachSkillId,
  DeepSeekTestResult,
} from '../coach/types';
import { computeEwmaAcwrSeries } from '../engine/loadModel';
import {
  assessYouthAndFemaleSafety,
  computeReadinessScore,
} from '../engine/safetyGuardrails';
import { cloudSync, type CloudSyncStatus } from '../lib/cloudSync';
import { applyCrossAppToSafety } from '../lib/crossAppCoach';
import {
  getClimbingStoreState,
  useClimbingStore,
} from '../store/useClimbingStore';
import type {
  CoachMemoryItem,
  CrossAppContextSummary,
  CruxLabCrossAppSummary,
  TrainingGoal,
} from '../types/climbing';
import { CrossLabSettingsControls } from './CrossLabSettingsControls';
import { MarkdownRenderer } from './MarkdownRenderer';
import { SztabStatusBar } from './SztabStatusBar';

export interface CoachViewProps {
  crossAppContext: CrossAppContextSummary | null;
  crossSummary: CruxLabCrossAppSummary;
  cloudStatus: CloudSyncStatus;
  onOpenAuth: () => void;
  onRefreshCrossApp: () => Promise<void>;
}

function formatMessageTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function formatToolArgs(args: Record<string, unknown>): string {
  const entries = Object.entries(args || {});
  if (entries.length === 0) return 'no arguments';
  try {
    const raw = JSON.stringify(args);
    return raw.length > 180 ? `${raw.slice(0, 177)}…` : raw;
  } catch {
    return entries.map(([k]) => k).join(', ');
  }
}

function formatSkillLabel(skillId: string): string {
  const def = getCoachSkillById(skillId as CoachSkillId);
  return def ? def.shortName : skillId.replace(/_/g, ' ');
}

export function CoachView({
  crossAppContext,
  crossSummary,
  cloudStatus,
  onOpenAuth,
  onRefreshCrossApp,
}: CoachViewProps) {
  const store = useClimbingStore();
  const { athlete, sessionLogs, readinessLogs, coachSettings, crossLabSettings, coachHistory } =
    store;

  const activeProvider = resolveCoachProvider(coachSettings);
  const [hasDeepSeekKey, setHasDeepSeekKey] = useState<boolean>(() =>
    Boolean(getStoredDeepSeekApiKey()),
  );
  const [hasGeminiKey, setHasGeminiKey] = useState<boolean>(() =>
    Boolean(getStoredGeminiApiKey()),
  );
  const hasApiKey = activeProvider === 'gemini' ? hasGeminiKey : hasDeepSeekKey;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [memoriesOpen, setMemoriesOpen] = useState(false);
  const [memoryCandidates, setMemoryCandidates] = useState<
    Array<{ id: string; category: CoachMemoryItem['category']; fact: string }>
  >([]);
  const [editingCandidateId, setEditingCandidateId] = useState<string | null>(null);
  const [editingCandidateText, setEditingCandidateText] = useState('');
  const [keyInput, setKeyInput] = useState('');
  const [showKeyInput, setShowKeyInput] = useState(false);
  const [keyStatus, setKeyStatus] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);
  const [savingKey, setSavingKey] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [testResult, setTestResult] = useState<DeepSeekTestResult | null>(null);

  const [refreshingCrossApp, setRefreshingCrossApp] = useState(false);
  const [ackingNoteId, setAckingNoteId] = useState<string | null>(null);

  const [draft, setDraft] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [pendingUserText, setPendingUserText] = useState<string | null>(null);
  const [turnNotice, setTurnNotice] = useState<string | null>(null);

  const crossAppRef = useRef<CrossAppContextSummary | null>(crossAppContext);
  crossAppRef.current = crossAppContext;

  const abortRef = useRef<AbortController | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const modelSelectId = useId();
  const customModelId = useId();
  const baseUrlId = useId();
  const apiKeyId = useId();
  const promptInputId = useId();

  useEffect(() => {
    return cloudSync.subscribeSecretChange(() => {
      setHasDeepSeekKey(Boolean(getStoredDeepSeekApiKey()));
      setHasGeminiKey(Boolean(getStoredGeminiApiKey()));
    });
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [coachHistory.length, pendingUserText, isRunning]);

  const safety = useMemo(() => {
    const loadSeries = computeEwmaAcwrSeries(sessionLogs);
    const latestReadiness =
      readinessLogs.length > 0
        ? readinessLogs[readinessLogs.length - 1]
        : undefined;
    return applyCrossAppToSafety(
      assessYouthAndFemaleSafety(athlete, loadSeries, latestReadiness),
      crossSummary,
    );
  }, [athlete, sessionLogs, readinessLogs, crossSummary]);

  const primaryDiscipline = athlete.primaryDiscipline ?? store.activeGoal.discipline ?? 'combined';
  const activeModelName = resolveModelName(coachSettings);
  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const isDeepSeekLive = hasApiKey && !isOffline;

  const quickPrompts = useMemo(() => {
    const disciplineChip =
      primaryDiscipline === 'boulder'
        ? {
            label: 'Optimize boulder-only week',
            prompt:
              'Audit and optimize my boulder-only training week for power, RFD, and finger recovery with zero lead volume.',
          }
        : primaryDiscipline === 'lead'
          ? {
              label: 'Adjust lead endurance pacing',
              prompt:
                'Review my lead endurance plan, Critical Force focus, and route pacing strategy for this mesocycle.',
            }
          : {
              label: 'Balance boulder & lead week',
              prompt:
                'How should I balance boulder power and lead endurance sessions across my training days this week?',
            };

    const ageChip = safety.isMasters
      ? {
          label: 'Masters 48–72h tendon check',
          prompt:
            'Check my Masters 35+ tendon recovery spacing, warm-up structure, and finger load ACWR for this week.',
        }
      : safety.isYouth
        ? {
            label: 'Youth PHV & REDs guardrail check',
            prompt:
              'Verify my Youth PHV growth-plate and IOC 2023 REDs safety guardrails against my current plan.',
          }
        : {
            label: 'Current mesocycle & next session',
            prompt:
              'Summarize my active mesocycle phase, EWMA ACWR load, and what to focus on in my next session.',
          };

    const crossLabChips = crossLabSettings.crossAppAgentEnabled
      ? [
          {
            label: 'Check Fieldwork & BiegaTak interference',
            prompt:
              'Check Fieldwork & BiegaTak fatigue interference over the last 48h and tell me if I need to adjust today.',
          },
          {
            label: 'Send Fieldwork a 48h hang caution',
            prompt:
              'Send Fieldwork a note to skip heavy hangs and trim upper-body pulling for 48h after hard climbing.',
          },
        ]
      : [];

    return [
      ...crossLabChips,
      {
        label: 'Audit limiters & next grade',
        prompt:
          'Audit my 6-pillar limiters and tell me the highest-ROI focus for my next grade progression.',
      },
      {
        label: 'Fingers feel stiff — auto-regulate',
        prompt:
          "My fingers feel stiff today — log my readiness and auto-regulate today's session safely.",
      },
      disciplineChip,
      ageChip,
    ];
  }, [primaryDiscipline, safety.isMasters, safety.isYouth, crossLabSettings.crossAppAgentEnabled]);

  const handleRefreshCrossAppClick = useCallback(async () => {
    setRefreshingCrossApp(true);
    try {
      await onRefreshCrossApp();
    } finally {
      setRefreshingCrossApp(false);
    }
  }, [onRefreshCrossApp]);

  const handleAckNote = useCallback(
    async (noteId: string) => {
      setAckingNoteId(noteId);
      try {
        await cloudSync.ackPeerNote(noteId);
        await onRefreshCrossApp();
      } finally {
        setAckingNoteId(null);
      }
    },
    [onRefreshCrossApp],
  );

  const handleSaveApiKey = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = keyInput.trim();
    const providerLabel = activeProvider === 'gemini' ? 'Gemini' : 'DeepSeek';
    if (!trimmed) {
      setKeyStatus({ kind: 'error', text: `Paste a ${providerLabel} API key before saving.` });
      return;
    }
    setSavingKey(true);
    setKeyStatus(null);
    setTestResult(null);
    try {
      if (activeProvider === 'gemini') {
        await cloudSync.saveGeminiKey(trimmed);
      } else {
        await cloudSync.saveDeepSeekKey(trimmed);
      }
      setHasDeepSeekKey(Boolean(getStoredDeepSeekApiKey()));
      setHasGeminiKey(Boolean(getStoredGeminiApiKey()));
      setKeyInput('');
      setShowKeyInput(false);
      setKeyStatus({
        kind: 'ok',
        text: cloudStatus.user
          ? `${providerLabel} API key saved locally and synced encrypted to your PAWEL-DOS vault.`
          : `${providerLabel} API key saved locally on this device. Sign in to sync it encrypted with Fieldwork & BiegaTak.`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to sync API key to cloud.';
      setHasDeepSeekKey(Boolean(getStoredDeepSeekApiKey()));
      setHasGeminiKey(Boolean(getStoredGeminiApiKey()));
      setKeyStatus({
        kind: 'error',
        text: `Saved locally, but cloud secret sync failed: ${msg}`,
      });
    } finally {
      setSavingKey(false);
    }
  };

  const handleDeleteApiKey = async () => {
    const providerLabel = activeProvider === 'gemini' ? 'Gemini' : 'DeepSeek';
    setSavingKey(true);
    setKeyStatus(null);
    setTestResult(null);
    try {
      if (activeProvider === 'gemini') {
        await cloudSync.deleteGeminiKey();
      } else {
        await cloudSync.deleteDeepSeekKey();
      }
      setHasDeepSeekKey(Boolean(getStoredDeepSeekApiKey()));
      setHasGeminiKey(Boolean(getStoredGeminiApiKey()));
      setKeyInput('');
      setKeyStatus({
        kind: 'ok',
        text: cloudStatus.user
          ? `${providerLabel} API key removed from this device and encrypted cloud vault.`
          : `${providerLabel} API key removed from this device.`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Cloud delete failed.';
      setHasDeepSeekKey(Boolean(getStoredDeepSeekApiKey()));
      setHasGeminiKey(Boolean(getStoredGeminiApiKey()));
      setKeyStatus({
        kind: 'error',
        text: `Removed locally, but cloud secret delete failed: ${msg}`,
      });
    } finally {
      setSavingKey(false);
    }
  };

  const handleTestConnection = async () => {
    const candidateKey = keyInput.trim() || getStoredApiKeyForProvider(activeProvider);
    setTestingConn(true);
    setTestResult(null);
    try {
      const res = await testCoachConnection(candidateKey, coachSettings);
      setTestResult(res);
    } finally {
      setTestingConn(false);
    }
  };

  const buildRuntimeContext = useCallback((): CoachRuntimeContext => {
    return {
      get athlete() {
        return getClimbingStoreState().athlete;
      },
      get benchmarks() {
        return getClimbingStoreState().benchmarks;
      },
      get sessionLogs() {
        return getClimbingStoreState().sessionLogs;
      },
      get readinessLogs() {
        return getClimbingStoreState().readinessLogs;
      },
      get activeGoal() {
        return getClimbingStoreState().activeGoal;
      },
      get activePlan() {
        return getClimbingStoreState().activePlan;
      },
      get gradeScale() {
        return getClimbingStoreState().gradeScale;
      },
      get crossAppContext() {
        return crossAppRef.current;
      },
      get crossLabSettings() {
        return getClimbingStoreState().crossLabSettings;
      },
      get coachMemories() {
        return getClimbingStoreState().coachMemories;
      },
      logReadiness(entry) {
        getClimbingStoreState().logReadiness(entry);
        const saved = getClimbingStoreState().readinessLogs.find(
          (r) => r.date === entry.date,
        );
        if (saved) return saved;
        const { score, readinessZone } = computeReadinessScore(entry);
        return {
          ...entry,
          score,
          readinessZone,
          updatedAt: Date.now(),
        };
      },
      addSessionLog(log) {
        getClimbingStoreState().addSessionLog(log);
      },
      updateGoalAndPlan(patch: CoachGoalPatch) {
        const current = getClimbingStoreState();
        const goalPatch: Partial<TrainingGoal> = {};
        if (patch.discipline !== undefined) {
          goalPatch.discipline = patch.discipline;
        }
        if (patch.targetBoulderIrcra !== undefined) {
          goalPatch.targetBoulderIrcra = patch.targetBoulderIrcra;
        }
        if (patch.targetLeadIrcra !== undefined) {
          goalPatch.targetLeadIrcra = patch.targetLeadIrcra;
        }
        if (patch.preferredTrainingDays !== undefined) {
          goalPatch.preferredTrainingDays = patch.preferredTrainingDays;
        }
        if (patch.periodizationModel !== undefined) {
          goalPatch.preferredModel = patch.periodizationModel;
        }
        if (patch.totalWeeks !== undefined) {
          goalPatch.weeksAvailable = patch.totalWeeks;
        }

        if (
          patch.discipline !== undefined &&
          patch.discipline !== current.athlete.primaryDiscipline
        ) {
          current.updateAthlete({ primaryDiscipline: patch.discipline });
        }
        if (patch.preferredTrainingDays !== undefined) {
          getClimbingStoreState().syncPreferredTrainingDays(
            patch.preferredTrainingDays,
            true,
          );
        }
        if (Object.keys(goalPatch).length > 0) {
          getClimbingStoreState().updateGoal(goalPatch);
        }
        getClimbingStoreState().regeneratePlan();
      },
      async ackPeerNote(noteId: string) {
        await cloudSync.ackPeerNote(noteId);
        await onRefreshCrossApp();
      },
      async createPeerNote(note) {
        await cloudSync.createPeerNote({
          fromApp: 'cruxlab',
          ...note,
        });
        await onRefreshCrossApp();
      },
      async refreshCrossAppContext() {
        const fresh = await cloudSync.refreshCrossAppContext();
        if (fresh) {
          crossAppRef.current = fresh;
        }
        await onRefreshCrossApp();
        return fresh ?? crossAppRef.current;
      },
    };
  }, [onRefreshCrossApp]);

  const sendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || isRunning) return;

      setTurnNotice(null);
      setDraft('');
      setPendingUserText(text);
      setIsRunning(true);

      const controller = new AbortController();
      abortRef.current = controller;

      const userTimestamp = Date.now();
      const userMsg: CoachMessage = {
        id: `coach-u-${userTimestamp}`,
        role: 'user',
        content: text,
        createdAt: userTimestamp,
      };

      try {
        const liveState = getClimbingStoreState();
        const provider = resolveCoachProvider(liveState.coachSettings);
        const apiKey = getStoredApiKeyForProvider(provider);
        const result = await runCoachTurn({
          userMessage: text,
          history: liveState.coachHistory.map((m) => ({
            role: m.role,
            content: m.content,
          })),
          settings: liveState.coachSettings,
          apiKey,
          context: buildRuntimeContext(),
          signal: controller.signal,
        });

        const assistantMsg: CoachMessage = {
          id: `coach-a-${Date.now()}`,
          role: 'assistant',
          content: result.reply,
          createdAt: Date.now(),
          skills: result.skills,
          toolTrace: result.toolTrace,
          mode: result.mode,
        };

        getClimbingStoreState().appendCoachMessages([userMsg, assistantMsg]);
        if (result.memoryCandidates && result.memoryCandidates.length > 0) {
          setMemoryCandidates(
            result.memoryCandidates.map((c, idx) => ({
              id: `cand-${Date.now()}-${idx}`,
              category: c.category,
              fact: c.fact,
            })),
          );
        }
        if (result.error) {
          setTurnNotice(
            `${provider === 'gemini' ? 'Gemini' : 'DeepSeek'} fallback notice: ${result.error} Answered using Local Deterministic Coach.`,
          );
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') {
          setTurnNotice('Request cancelled.');
          setDraft(text);
        } else {
          const msg =
            err instanceof Error ? err.message : 'Unexpected error while running AI Coach.';
          setTurnNotice(msg);
        }
      } finally {
        abortRef.current = null;
        setPendingUserText(null);
        setIsRunning(false);
        inputRef.current?.focus();
      }
    },
    [buildRuntimeContext, isRunning],
  );

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(draft);
  };

  const handleTextareaKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(draft);
    }
  };

  const handleStopTurn = () => {
    abortRef.current?.abort();
  };

  const activeModelsList = activeProvider === 'gemini' ? GEMINI_MODELS : DEEPSEEK_MODELS;
  const selectedModelPreset =
    activeModelsList.find((m) => m.id === coachSettings.model) ?? activeModelsList[0];

  const disciplineBadgeLabel =
    primaryDiscipline === 'boulder'
      ? 'Boulder-Only'
      : primaryDiscipline === 'lead'
        ? 'Lead-Only'
        : 'Combined';

  const ageBadgeLabel = safety.isYouth
    ? `Youth (${athlete.age}y)`
    : safety.isMasters
      ? `Masters 35+ (${athlete.age}y)`
      : `Adult (${athlete.age}y)`;

  return (
    <div className="space-y-4">
      <SztabStatusBar plan={store.activePlan} />

      {/* Header & Mode Banner */}
      <section className="telemetry-card p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-mono-telemetry uppercase tracking-wider text-[var(--accent-lead)]">
                <Bot className="h-4 w-4" aria-hidden="true" />
                <span>CruxLab AI Coach</span>
              </span>

              {isDeepSeekLive ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-optimal-border)] bg-[var(--accent-optimal-soft)] px-2.5 py-0.5 text-[11px] font-mono-telemetry font-semibold text-[var(--accent-optimal)]">
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  DeepSeek Live Mode · {activeModelName}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] px-2.5 py-0.5 text-[11px] font-mono-telemetry font-semibold text-[var(--accent-lead)]">
                  <Cpu className="h-3 w-3" aria-hidden="true" />
                  Local Deterministic Coach Mode
                </span>
              )}

              <span className="inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[11px] font-mono-telemetry text-[var(--text-secondary)]">
                {disciplineBadgeLabel} · {ageBadgeLabel}
              </span>
            </div>

            <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight">
              Tool-Assisted Climbing Performance Coach
            </h1>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] max-w-3xl">
              {isDeepSeekLive
                ? 'Connected to DeepSeek with live CruxLab telemetry, plan autoregulation, IOC 2023 REDs guardrails, and 3-lab coordination with Fieldwork & BiegaTak.'
                : isOffline
                  ? 'You are currently offline. Running CruxLab Local Deterministic Coach with real telemetry and plan tools until connectivity returns.'
                  : 'Works immediately without an API key using deterministic climbing tools. Add a DeepSeek BYOK key in Settings for full conversational reasoning.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleRefreshCrossAppClick()}
              disabled={refreshingCrossApp}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshingCrossApp ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh Labs
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen((prev) => !prev)}
              aria-expanded={settingsOpen}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                settingsOpen
                  ? 'border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] text-[var(--accent-lead)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              Coach Settings &amp; Key
              {settingsOpen ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Blog-Universe Cross-Lab Status Pills */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <span className="text-[11px] font-mono-telemetry uppercase tracking-wider text-[var(--text-muted)] mr-1">
            Blog Universe Sync:
          </span>

          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-mono-telemetry ${
              !crossLabSettings.includeFieldworkLoad
                ? 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-muted)] line-through decoration-[var(--text-muted)]/60'
                : crossSummary.fieldworkFingerFatigue48h || crossSummary.fieldworkUpperFatigue48h
                  ? 'border-[var(--accent-warning-border)] bg-[var(--accent-warning-soft)] text-[var(--accent-warning)] font-semibold'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]'
            }`}
          >
            <Dumbbell className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {!crossLabSettings.includeFieldworkLoad
                ? 'Fieldwork: Disabled'
                : `Fieldwork 48h: ${crossSummary.available ? crossSummary.fieldwork48h.length : '—'}${
                    crossSummary.available && crossSummary.maxFieldworkFinger48h > 0
                      ? ` (Finger ${crossSummary.maxFieldworkFinger48h}/100)`
                      : ''
                  }`}
            </span>
          </span>

          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-mono-telemetry ${
              !crossLabSettings.includeBiegatakLoad
                ? 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-muted)] line-through decoration-[var(--text-muted)]/60'
                : crossSummary.biegatakSystemicFatigue48h
                  ? 'border-[var(--accent-warning-border)] bg-[var(--accent-warning-soft)] text-[var(--accent-warning)] font-semibold'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]'
            }`}
          >
            <Footprints className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {!crossLabSettings.includeBiegatakLoad
                ? 'BiegaTak: Disabled'
                : `BiegaTak 48h: ${crossSummary.available ? crossSummary.biegatak48h.length : '—'}${
                    crossSummary.available && crossSummary.maxBiegatakLower48h > 0
                      ? ` (Lower ${crossSummary.maxBiegatakLower48h}/100)`
                      : ''
                  }`}
            </span>
          </span>

          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-mono-telemetry ${
              !crossLabSettings.crossAppAgentEnabled
                ? 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-muted)]'
                : crossSummary.activePeerNotes.length > 0
                  ? 'border-[var(--accent-boulder-border)] bg-[var(--accent-boulder-soft)] text-[var(--accent-boulder)] font-semibold'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {crossLabSettings.crossAppAgentEnabled
                ? `Peer Notes: ${crossSummary.activePeerNotes.length}`
                : 'Cross-Lab AI Agent: Disabled'}
            </span>
          </span>

          {/* Cross-Lab Connectivity & Load Toggles */}
          <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2.5">
            <div>
              <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                Cross-Lab Connectivity &amp; Load Settings
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Independently enable or disable the Cross-Lab AI Agent and training load inputs from Fieldwork and BiegaTak.
              </p>
            </div>
            <CrossLabSettingsControls
              settings={crossLabSettings}
              onChange={store.updateCrossLabSettings}
            />
          </div>

          {!cloudStatus.user && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-lead)] hover:opacity-90 cursor-pointer"
            >
              <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
              Sign in for Cross-Lab Sync
            </button>
          )}
        </div>
      </section>

      {/* Collapsible Coach Settings & BYOK Key Panel */}
      {settingsOpen && (
        <section
          aria-label="Coach settings and AI provider API keys"
          className="telemetry-card p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[var(--accent-lead)]" aria-hidden="true" />
                AI Provider, Model &amp; BYOK API Keys
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Your keys stay in browser localStorage (
                <code className="font-mono-telemetry text-[11px]">
                  {activeProvider === 'gemini' ? 'cruxlab.geminiApiKey.v1' : 'cruxlab.deepseekApiKey.v1'}
                </code>
                ) and encrypted cloud vault when signed in. Never stored in CruxLab training state.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-mono-telemetry font-semibold ${
                  hasGeminiKey
                    ? 'border-[var(--accent-optimal-border)] bg-[var(--accent-optimal-soft)] text-[var(--accent-optimal)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-muted)]'
                }`}
              >
                Gemini: {hasGeminiKey ? 'Ready' : 'Not Set'}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-mono-telemetry font-semibold ${
                  hasDeepSeekKey
                    ? 'border-[var(--accent-optimal-border)] bg-[var(--accent-optimal-soft)] text-[var(--accent-optimal)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-muted)]'
                }`}
              >
                DeepSeek: {hasDeepSeekKey ? 'Ready' : 'Not Set'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Provider & Model Configuration */}
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 space-y-3">
              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-[var(--text-primary)]">
                  AI Provider
                </span>
                <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
                  {(['gemini', 'deepseek'] as CoachProvider[]).map((prov) => {
                    const selected = activeProvider === prov;
                    return (
                      <button
                        key={prov}
                        type="button"
                        onClick={() => {
                          setTestResult(null);
                          setKeyStatus(null);
                          setKeyInput('');
                          store.updateCoachSettings({
                            provider: prov,
                            model: prov === 'gemini' ? 'gemini-2.5-flash' : 'deepseek-chat',
                            baseUrl: prov === 'gemini' ? DEFAULT_GEMINI_BASE_URL : DEFAULT_DEEPSEEK_BASE_URL,
                          });
                        }}
                        className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[var(--accent-lead)] text-white shadow-xs'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {prov === 'gemini' ? 'Gemini' : 'DeepSeek'}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor={modelSelectId}
                  className="block text-xs font-semibold text-[var(--text-primary)]"
                >
                  {activeProvider === 'gemini' ? 'Gemini Model' : 'DeepSeek Model'}
                </label>
                <select
                  id={modelSelectId}
                  value={coachSettings.model}
                  onChange={(e) => {
                    setTestResult(null);
                    store.updateCoachSettings({
                      provider: activeProvider,
                      model: e.target.value as CoachModelId,
                    });
                  }}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-lead)]"
                >
                  {activeModelsList.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label} ({preset.id})
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {selectedModelPreset.note}
                </p>
              </div>

              {coachSettings.model === 'custom' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1">
                    <label
                      htmlFor={customModelId}
                      className="block text-xs font-medium text-[var(--text-secondary)]"
                    >
                      Custom Model Name
                    </label>
                    <input
                      id={customModelId}
                      type="text"
                      value={coachSettings.customModel ?? ''}
                      onChange={(e) =>
                        store.updateCoachSettings({ customModel: e.target.value })
                      }
                      placeholder={activeProvider === 'gemini' ? 'e.g. gemini-2.5-flash' : 'e.g. deepseek-chat'}
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-lead)]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor={baseUrlId}
                      className="block text-xs font-medium text-[var(--text-secondary)]"
                    >
                      Base URL (Optional)
                    </label>
                    <input
                      id={baseUrlId}
                      type="url"
                      value={coachSettings.baseUrl ?? ''}
                      onChange={(e) =>
                        store.updateCoachSettings({ baseUrl: e.target.value })
                      }
                      placeholder={activeProvider === 'gemini' ? DEFAULT_GEMINI_BASE_URL : DEFAULT_DEEPSEEK_BASE_URL}
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-lead)]"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* API Key Management */}
            <form
              onSubmit={handleSaveApiKey}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 space-y-3"
            >
              <div className="space-y-1.5">
                <label
                  htmlFor={apiKeyId}
                  className="block text-xs font-semibold text-[var(--text-primary)]"
                >
                  {activeProvider === 'gemini' ? 'Gemini API Key (BYOK)' : 'DeepSeek API Key (BYOK)'}
                </label>
                <div className="relative flex items-center">
                  <input
                    id={apiKeyId}
                    type={showKeyInput ? 'text' : 'password'}
                    autoComplete="off"
                    data-1p-ignore="true"
                    data-lpignore="true"
                    value={keyInput}
                    onChange={(e) => setKeyInput(e.target.value)}
                    placeholder={
                      hasApiKey
                        ? '•••••••••••••••• (enter new key to replace)'
                        : activeProvider === 'gemini'
                          ? 'AIza...'
                          : 'sk-...'
                    }
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-3 pr-9 py-2 text-xs font-mono-telemetry text-[var(--text-primary)] outline-none focus:border-[var(--accent-lead)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKeyInput((prev) => !prev)}
                    aria-label={showKeyInput ? 'Hide API key' : 'Show API key'}
                    className="absolute right-2.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {showKeyInput ? (
                      <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={savingKey || !keyInput.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-lead)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 cursor-pointer disabled:opacity-50"
                >
                  <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                  {savingKey ? 'Saving…' : 'Save Key'}
                </button>

                <button
                  type="button"
                  onClick={() => void handleTestConnection()}
                  disabled={testingConn || (!hasApiKey && !keyInput.trim())}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
                >
                  {testingConn ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 text-[var(--accent-lead)]" aria-hidden="true" />
                  )}
                  Test Connection
                </button>

                {hasApiKey && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteApiKey()}
                    disabled={savingKey}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-risk-border)] bg-[var(--accent-risk-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-risk)] hover:opacity-90 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Clear Key
                  </button>
                )}
              </div>

              {keyStatus && (
                <p
                  role="status"
                  className={`text-xs ${
                    keyStatus.kind === 'ok'
                      ? 'text-[var(--accent-optimal)]'
                      : 'text-[var(--accent-risk)]'
                  }`}
                >
                  {keyStatus.text}
                </p>
              )}

              {testResult && (
                <div
                  role="status"
                  className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                    testResult.ok
                      ? 'border-[var(--accent-optimal-border)] bg-[var(--accent-optimal-soft)] text-[var(--accent-optimal)]'
                      : 'border-[var(--accent-risk-border)] bg-[var(--accent-risk-soft)] text-[var(--accent-risk)]'
                  }`}
                >
                  {testResult.ok ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <span>
                    {testResult.ok
                      ? `Connected to ${testResult.model} in ${testResult.latencyMs} ms.`
                      : `${testResult.error || 'Connection test failed.'} (${testResult.model})`}
                  </span>
                </div>
              )}
            </form>
          </div>

          {/* Cross-Lab Connectivity & Load Toggles */}
          <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2.5">
            <div>
              <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                Cross-Lab Connectivity &amp; Load Settings
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Independently enable or disable the Cross-Lab AI Agent and training load inputs from Fieldwork and BiegaTak.
              </p>
            </div>
            <CrossLabSettingsControls
              settings={crossLabSettings}
              onChange={store.updateCrossLabSettings}
            />
          </div>

          {!cloudStatus.user && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] px-4 py-3">
              <p className="text-xs text-[var(--text-primary)]">
                Sign in with your PAWEL-DOS account to share your encrypted DeepSeek key, chat
                history, and cross-lab coaching handoffs across CruxLab, Fieldwork, and BiegaTak.
              </p>
              <button
                type="button"
                onClick={onOpenAuth}
                className="shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-lead)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90 cursor-pointer"
              >
                <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                Sign in to share key &amp; cross-lab notes with Fieldwork &amp; BiegaTak
              </button>
            </div>
          )}
        </section>
      )}

      {/* Incoming Blog-Universe Peer Notes Strip */}
      {crossSummary.activePeerNotes.length > 0 && (
        <section
          aria-label="Incoming cross-lab coach notes"
          className="telemetry-card p-4 space-y-2.5 border-[var(--accent-warning-border)]"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 text-xs font-mono-telemetry uppercase tracking-wider font-semibold text-[var(--accent-warning)]">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              <span>
                Incoming Cross-Lab Peer Notes ({crossSummary.activePeerNotes.length})
              </span>
            </div>
            <span className="text-[11px] text-[var(--text-muted)]">
              Automatically factored into AI Coach autoregulation
            </span>
          </div>

          <div className="space-y-2">
            {crossSummary.activePeerNotes.map((note) => {
              const sourceLabel = note.from_app.toUpperCase();
              const isHigh = note.priority === 'high';
              const isAcking = ackingNoteId === note.id;
              return (
                <div
                  key={note.id}
                  className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 ${
                    isHigh
                      ? 'border-[var(--accent-risk-border)] bg-[var(--accent-risk-soft)]'
                      : 'border-[var(--accent-warning-border)] bg-[var(--accent-warning-soft)]'
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 font-mono-telemetry text-[10px] uppercase font-semibold">
                      <span
                        className={`inline-flex items-center rounded px-1.5 py-0.5 ${
                          note.from_app === 'fieldwork'
                            ? 'bg-[var(--accent-boulder-soft)] text-[var(--accent-boulder)] border border-[var(--accent-boulder-border)]'
                            : 'bg-[var(--accent-optimal-soft)] text-[var(--accent-optimal)] border border-[var(--accent-optimal-border)]'
                        }`}
                      >
                        {sourceLabel}
                      </span>
                      <span
                        className={`inline-flex items-center rounded px-1.5 py-0.5 border ${
                          isHigh
                            ? 'border-[var(--accent-risk-border)] text-[var(--accent-risk)] bg-[var(--bg-surface)]'
                            : 'border-[var(--accent-warning-border)] text-[var(--accent-warning)] bg-[var(--bg-surface)]'
                        }`}
                      >
                        {note.priority} priority
                      </span>
                      <span className="text-[var(--text-muted)]">
                        {note.category.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                      {note.message}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={isAcking}
                    onClick={() => void handleAckNote(note.id)}
                    className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
                  >
                    {isAcking ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Check className="h-3.5 w-3.5 text-[var(--accent-optimal)]" aria-hidden="true" />
                    )}
                    Acknowledge
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Quick-Action Prompt Chips */}
      <section aria-label="Quick coaching prompts" className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-mono-telemetry uppercase tracking-wider text-[var(--text-muted)]">
            Quick Actions · Tailored for {disciplineBadgeLabel} &amp; {ageBadgeLabel}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {quickPrompts.map((chip) => (
            <button
              key={chip.label}
              type="button"
              disabled={isRunning}
              onClick={() => void sendMessage(chip.prompt)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--accent-lead-border)] hover:bg-[var(--accent-lead-soft)] hover:text-[var(--accent-lead)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="h-3 w-3 shrink-0 text-[var(--accent-lead)]" aria-hidden="true" />
              <span>{chip.label}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Main Chat Thread Card */}
      <section className="telemetry-card flex flex-col overflow-hidden">
        {/* Thread Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-4 py-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
            <Bot className="h-4 w-4 text-[var(--accent-lead)]" aria-hidden="true" />
            <span>Coaching Session Thread</span>
            <span className="font-mono-telemetry text-[11px] font-normal text-[var(--text-muted)]">
              ({coachHistory.length} {coachHistory.length === 1 ? 'message' : 'messages'})
            </span>
          </div>

          {coachHistory.length > 0 && (
            <button
              type="button"
              disabled={isRunning}
              onClick={() => {
                setTurnNotice(null);
                store.clearCoachHistory();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--accent-risk)] transition-colors cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Clear History
            </button>
          )}
        </div>

        {/* Messages Scroll Area */}
        <div className="min-h-[340px] max-h-[560px] overflow-y-auto p-4 sm:p-5 space-y-4">
          {coachHistory.length === 0 && !pendingUserText ? (
            <div className="flex flex-col items-center justify-center text-center py-10 px-4 space-y-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] text-[var(--accent-lead)]">
                <Bot className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="space-y-1 max-w-lg">
                <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                  Ready to coach {athlete.name}
                </h2>
                <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
                  Ask about your 6-pillar limiters, autoregulate today&apos;s session for finger
                  freshness, update your training plan, or coordinate load with Fieldwork &amp;
                  BiegaTak. Every tool call is shown transparently below each reply.
                </p>
              </div>
            </div>
          ) : (
            <>
              {coachHistory.map((msg) => {
                const isUser = msg.role === 'user';
                const hasTrace =
                  !isUser && Array.isArray(msg.toolTrace) && msg.toolTrace.length > 0;
                const hasSkills =
                  !isUser && Array.isArray(msg.skills) && msg.skills.length > 0;

                return (
                  <div
                    key={msg.id}
                    className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    {!isUser && (
                      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] text-[var(--accent-lead)]">
                        <Bot className="h-4 w-4" aria-hidden="true" />
                      </div>
                    )}

                    <div
                      className={`max-w-[88%] sm:max-w-[80%] space-y-2 ${
                        isUser ? 'items-end' : 'items-start'
                      }`}
                    >
                      <div
                        className={`rounded-2xl px-4 py-3 text-sm leading-relaxed break-words ${
                          isUser
                            ? 'bg-[var(--accent-lead)] text-white rounded-br-sm whitespace-pre-wrap'
                            : 'border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] text-[var(--text-primary)] rounded-bl-sm'
                        }`}
                      >
                        {isUser ? msg.content : <MarkdownRenderer content={msg.content} />}
                      </div>

                      {/* Metadata Row */}
                      <div
                        className={`flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)] ${
                          isUser ? 'justify-end' : 'justify-start'
                        }`}
                      >
                        <span className="font-mono-telemetry">
                          {formatMessageTime(msg.createdAt)}
                        </span>

                        {!isUser && msg.mode && (
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono-telemetry text-[10px] font-semibold ${
                              msg.mode === 'deepseek'
                                ? 'border-[var(--accent-optimal-border)] bg-[var(--accent-optimal-soft)] text-[var(--accent-optimal)]'
                                : 'border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] text-[var(--accent-lead)]'
                            }`}
                          >
                            {msg.mode === 'deepseek' ? 'DeepSeek' : 'Local Coach'}
                          </span>
                        )}

                        {hasSkills &&
                          msg.skills!.map((skillId) => (
                            <span
                              key={skillId}
                              className="inline-flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-1.5 py-0.5 font-mono-telemetry text-[10px] text-[var(--text-secondary)]"
                            >
                              {formatSkillLabel(skillId)}
                            </span>
                          ))}
                      </div>

                      {/* Native Collapsible Tool Execution Trace */}
                      {hasTrace && (
                        <details className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs">
                          <summary className="flex items-center justify-between gap-2 px-3 py-2 cursor-pointer select-none font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
                            <span className="inline-flex items-center gap-1.5">
                              <Wrench
                                className="h-3.5 w-3.5 text-[var(--accent-boulder)]"
                                aria-hidden="true"
                              />
                              <span>
                                Tool Execution Trace ({msg.toolTrace!.length}{' '}
                                {msg.toolTrace!.length === 1 ? 'call' : 'calls'})
                              </span>
                            </span>
                          </summary>
                          <div className="border-t border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
                            {msg.toolTrace!.map((item, idx) => (
                              <div key={`${item.name}-${idx}`} className="px-3 py-2 space-y-1">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <code className="font-mono-telemetry text-[11px] font-semibold text-[var(--text-primary)]">
                                    {item.name}
                                  </code>
                                  <span
                                    className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono-telemetry text-[10px] font-semibold ${
                                      item.ok
                                        ? 'bg-[var(--accent-optimal-soft)] text-[var(--accent-optimal)]'
                                        : 'bg-[var(--accent-risk-soft)] text-[var(--accent-risk)]'
                                    }`}
                                  >
                                    {item.ok ? 'OK' : 'FAILED'}
                                  </span>
                                </div>
                                <div className="font-mono-telemetry text-[11px] text-[var(--text-muted)] break-all">
                                  Args: {formatToolArgs(item.args)}
                                </div>
                                <div className="text-xs text-[var(--text-secondary)]">
                                  {item.summary}
                                </div>
                              </div>
                            ))}
                          </div>
                        </details>
                      )}
                    </div>

                    {isUser && (
                      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]">
                        <User className="h-4 w-4" aria-hidden="true" />
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Optimistic pending user message while running */}
              {pendingUserText && (
                <div className="flex gap-3 justify-end">
                  <div className="max-w-[88%] sm:max-w-[80%]">
                    <div className="rounded-2xl rounded-br-sm bg-[var(--accent-lead)] px-4 py-3 text-sm leading-relaxed text-white whitespace-pre-wrap break-words">
                      {pendingUserText}
                    </div>
                  </div>
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]">
                    <User className="h-4 w-4" aria-hidden="true" />
                  </div>
                </div>
              )}

              {/* Animated Thinking State */}
              {isRunning && (
                <div className="flex gap-3 justify-start" role="status" aria-live="polite">
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--accent-lead-border)] bg-[var(--accent-lead-soft)] text-[var(--accent-lead)]">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  </div>
                  <div className="rounded-2xl rounded-bl-sm border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-4 py-3 text-xs text-[var(--text-secondary)] flex items-center gap-2.5">
                    <span className="inline-flex gap-1" aria-hidden="true">
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-lead)] animate-bounce [animation-delay:-0.2s]" />
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-lead)] animate-bounce [animation-delay:-0.1s]" />
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-lead)] animate-bounce" />
                    </span>
                    <span>
                      {isDeepSeekLive
                        ? `Consulting ${activeModelName} & running CruxLab telemetry tools…`
                        : 'Running CruxLab deterministic coaching tools…'}
                    </span>
                  </div>
                </div>
              )}
            </>
          )}
          <div ref={threadEndRef} />
        </div>

        {turnNotice && (
          <div
            role="status"
            className="mx-4 mb-2 rounded-xl border border-[var(--accent-warning-border)] bg-[var(--accent-warning-soft)] px-3.5 py-2 text-xs text-[var(--accent-warning)]"
          >
            {turnNotice}
          </div>
        )}

        {/* Opt-In "Save to Memory?" Candidates */}
        {memoryCandidates.length > 0 && (
          <div
            aria-label="Save to Memory suggestions"
            className="mx-4 mb-2 rounded-xl border border-[var(--accent-boulder-border)] bg-[var(--accent-boulder-soft)]/50 px-3.5 py-2.5 space-y-2"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[var(--text-primary)]">
              <span>Save to Memory? (Opt-in — never auto-saved)</span>
              <button
                type="button"
                onClick={() => setMemoryCandidates([])}
                className="text-[11px] font-normal text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Dismiss all
              </button>
            </div>
            <div className="flex flex-col gap-1.5">
              {memoryCandidates.map((cand) => {
                const isEditing = editingCandidateId === cand.id;
                return (
                  <div
                    key={cand.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="rounded bg-[var(--bg-surface-muted)] px-1.5 py-0.5 font-mono-telemetry text-[10px] uppercase text-[var(--text-secondary)]">
                        {cand.category}
                      </span>
                      {isEditing ? (
                        <input
                          type="text"
                          value={editingCandidateText}
                          onChange={(e) => setEditingCandidateText(e.target.value)}
                          className="flex-1 rounded border border-[var(--accent-lead)] bg-[var(--bg-surface-elevated)] px-2 py-0.5 text-xs text-[var(--text-primary)] outline-none"
                        />
                      ) : (
                        <span className="text-[var(--text-primary)] truncate" title={cand.fact}>
                          {cand.fact}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const finalFact = (isEditing ? editingCandidateText : cand.fact).trim();
                          if (finalFact) {
                            store.addCoachMemory({ category: cand.category, fact: finalFact });
                          }
                          setEditingCandidateId(null);
                          setMemoryCandidates((prev) => prev.filter((c) => c.id !== cand.id));
                        }}
                        className="rounded-md bg-[var(--accent-optimal)] px-2 py-0.5 text-[11px] font-semibold text-white hover:opacity-90 cursor-pointer"
                      >
                        Memorize
                      </button>
                      {!isEditing && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCandidateId(cand.id);
                            setEditingCandidateText(cand.fact);
                          }}
                          className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          Edit
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (isEditing) setEditingCandidateId(null);
                          setMemoryCandidates((prev) => prev.filter((c) => c.id !== cand.id));
                        }}
                        className="rounded-md px-2 py-0.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--accent-risk)] cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Saved Memories Drawer */}
        <div className="mx-4 mb-2">
          <button
            type="button"
            onClick={() => setMemoriesOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {memoriesOpen ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Saved Memories ({store.coachMemories.length})</span>
          </button>
          {memoriesOpen && (
            <div className="mt-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-2.5 space-y-1.5">
              {store.coachMemories.length === 0 ? (
                <p className="text-[11px] text-[var(--text-muted)]">
                  No confirmed memories yet. Share an injury, equipment, or schedule constraint and click Memorize.
                </p>
              ) : (
                store.coachMemories.map((mem) => (
                  <div
                    key={mem.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="rounded bg-[var(--bg-surface-muted)] px-1.5 py-0.5 font-mono-telemetry text-[10px] uppercase text-[var(--text-secondary)]">
                        {mem.category}
                      </span>
                      <span className="text-[var(--text-primary)] truncate" title={mem.fact}>
                        {mem.fact}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => store.deleteCoachMemory(mem.id)}
                      aria-label={`Delete memory: ${mem.fact}`}
                      className="text-[var(--text-muted)] hover:text-[var(--accent-risk)] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Composer Form */}
        <form
          onSubmit={handleFormSubmit}
          className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3 sm:p-4"
        >
          <label htmlFor={promptInputId} className="sr-only">
            Message CruxLab AI Coach
          </label>
          <div className="flex items-end gap-2">
            <textarea
              ref={inputRef}
              id={promptInputId}
              rows={2}
              value={draft}
              disabled={isRunning}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              placeholder="Ask about your limiters, autoregulate today's session, log climbing, or coordinate with Fieldwork & BiegaTak… (Enter to send, Shift+Enter for newline)"
              className="flex-1 resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-lead)] disabled:opacity-60"
            />
            {isRunning ? (
              <button
                type="button"
                onClick={handleStopTurn}
                aria-label="Stop coaching response"
                className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-[var(--accent-risk-border)] bg-[var(--accent-risk-soft)] px-4 text-xs font-semibold text-[var(--accent-risk)] hover:opacity-90 cursor-pointer"
              >
                <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={!draft.trim()}
                className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent-lead)] px-4 text-xs font-semibold text-white hover:opacity-90 cursor-pointer disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                Send
              </button>
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span>
              IOC 2023 REDs &amp; {safety.isYouth ? 'Youth PHV' : safety.isMasters ? 'Masters 35+' : 'Adult'} tendon
              guardrails enforced on every turn.
            </span>
            <span className="font-mono-telemetry">
              Enter to send · Shift+Enter newline
            </span>
          </div>
        </form>
      </section>
    </div>
  );
}

export default CoachView;
