import { useSyncExternalStore } from 'react';
import type { CoachMessage, CoachModelId, CoachProvider, CoachSettings } from '../coach/types';
import {
  DEMO_ATHLETE,
  DEMO_BENCHMARKS,
  DEMO_GOAL,
  DEMO_READINESS_LOGS,
  DEMO_SESSION_LOGS,
} from '../data/demoAthlete';
import {
  computeEwmaAcwrSeries,
  computeFingerLoadIndex,
  computeSessionSrpe,
} from '../engine/loadModel';
import { generateTrainingPlan } from '../engine/planner';
import {
  assessYouthAndFemaleSafety,
  computeReadinessScore,
} from '../engine/safetyGuardrails';
import {
  addDaysIsoStr,
  buildPlannedCompletionId,
  formatDublinIsoDateAndHour,
  mergePendingSztabSessionsIntoPlan,
  mirrorConfirmedMemoriesToShared,
  resolvePlannedSessionDate,
  writeCruxlabDecisionsToSharedCalendar,
  writeSztabAcceptanceDecisions,
} from '../lib/crossAppCoach';
import type {
  AthleteProfile,
  BenchmarkTest,
  ClimbingStoreState,
  CoachMemoryItem,
  CrossLabSettings,
  DailyReadiness,
  Discipline,
  GradeScale,
  PendingSztabProposal,
  SessionLog,
  SztabAcceptanceStatus,
  ThemeMode,
  TrainingGoal,
  TrainingPlan,
} from '../types/climbing';

const STORAGE_KEY = 'cruxlab_climbing_store_v1';
const CURRENT_PLAN_COPY_VERSION = 2;
const DEFAULT_TRAINING_DAYS: number[] = [0, 1, 2, 3, 4, 5];
const COACH_HISTORY_MAX = 60;
const VALID_COACH_MODELS: ReadonlySet<CoachModelId> = new Set([
  'deepseek-chat',
  'deepseek-reasoner',
  'deepseek-flash',
  'deepseek-v4-pro',
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-2.0-flash',
  'custom',
]);
const DEFAULT_COACH_SETTINGS: CoachSettings = { model: 'deepseek-chat' };
export const DEFAULT_CROSS_LAB_SETTINGS: CrossLabSettings = {
  crossAppAgentEnabled: true,
  includeFieldworkLoad: true,
  includeBiegatakLoad: true,
};

function sanitizeCrossLabSettings(raw: unknown): CrossLabSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_CROSS_LAB_SETTINGS };
  }
  const src = raw as Record<string, unknown>;
  return {
    crossAppAgentEnabled:
      typeof src.crossAppAgentEnabled === 'boolean' ? src.crossAppAgentEnabled : true,
    includeFieldworkLoad:
      typeof src.includeFieldworkLoad === 'boolean' ? src.includeFieldworkLoad : true,
    includeBiegatakLoad:
      typeof src.includeBiegatakLoad === 'boolean' ? src.includeBiegatakLoad : true,
  };
}

function normalizeDiscipline(raw: unknown, fallback: Discipline = 'combined'): Discipline {
  if (raw === 'boulder' || raw === 'lead' || raw === 'combined') {
    return raw;
  }
  return fallback;
}

/**
 * Normalizes CoachSettings and strictly strips any accidental secrets (apiKey/token).
 */
function sanitizeCoachSettings(raw: unknown): CoachSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_COACH_SETTINGS };
  }
  const src = raw as Record<string, unknown>;
  const rawModel = typeof src.model === 'string' ? (src.model.trim() as CoachModelId) : 'deepseek-chat';
  const model: CoachModelId = VALID_COACH_MODELS.has(rawModel) ? rawModel : 'deepseek-chat';
  const rawProvider = src.provider;
  const provider: CoachProvider =
    rawProvider === 'gemini' || rawProvider === 'deepseek'
      ? rawProvider
      : model.startsWith('gemini')
        ? 'gemini'
        : 'deepseek';
  const customModel =
    typeof src.customModel === 'string' && src.customModel.trim().length > 0
      ? src.customModel.trim()
      : undefined;
  const baseUrl =
    typeof src.baseUrl === 'string' && src.baseUrl.trim().length > 0
      ? src.baseUrl.trim().replace(/\/+$/, '')
      : undefined;

  return {
    ...(provider === 'gemini' ? { provider } : {}),
    model,
    ...(customModel ? { customModel } : {}),
    ...(baseUrl ? { baseUrl } : {}),
  };
}

function sanitizeCoachHistory(raw: unknown): CoachMessage[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: CoachMessage[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const role = rec.role === 'user' || rec.role === 'assistant' ? rec.role : null;
    if (!role || typeof rec.content !== 'string') continue;
    const createdAt =
      typeof rec.createdAt === 'number' && Number.isFinite(rec.createdAt)
        ? rec.createdAt
        : Date.now();
    const id =
      typeof rec.id === 'string' && rec.id.trim().length > 0
        ? rec.id
        : `coach-msg-${createdAt}-${i}`;
    const msg: CoachMessage = {
      id,
      role,
      content: rec.content,
      createdAt,
    };
    if (Array.isArray(rec.skills)) {
      msg.skills = rec.skills.filter((s): s is string => typeof s === 'string');
    }
    if (Array.isArray(rec.toolTrace)) {
      msg.toolTrace = rec.toolTrace as CoachMessage['toolTrace'];
    }
    if (rec.mode === 'deepseek' || rec.mode === 'gemini' || rec.mode === 'local_fallback') {
      msg.mode = rec.mode;
    }
    cleaned.push(msg);
  }
  return cleaned.slice(-COACH_HISTORY_MAX);
}

function addWeeksIso(baseMs: number, weeks: number): string {
  const dt = new Date(baseMs + weeks * 7 * 24 * 60 * 60 * 1000);
  return dt.toISOString().slice(0, 10);
}

function normalizePreferredTrainingDays(
  days: unknown,
  fallback: number[] = DEFAULT_TRAINING_DAYS,
): number[] {
  if (!Array.isArray(days)) return [...fallback];
  const uniqueSorted = Array.from(
    new Set(
      days.filter(
        (d): d is number => typeof d === 'number' && Number.isInteger(d) && d >= 0 && d <= 6,
      ),
    ),
  ).sort((a, b) => a - b);

  if (uniqueSorted.length < 2) {
    return [...fallback];
  }
  return uniqueSorted.slice(0, 6);
}

function hasValidPreferredDays(days: unknown): days is number[] {
  if (!Array.isArray(days)) return false;
  const unique = new Set(
    days.filter(
      (d): d is number => typeof d === 'number' && Number.isInteger(d) && d >= 0 && d <= 6,
    ),
  );
  return unique.size >= 2 && unique.size <= 6;
}

export interface CompleteWizardSetupPayload {
  profile: Omit<AthleteProfile, 'id'>;
  goalType?: TrainingGoal['type'];
  targetBoulderIrcra?: number;
  targetLeadIrcra?: number;
  competitionName?: string;
  targetDate?: string;
  optionalBenchmark?: Omit<BenchmarkTest, 'id'>;
  clearDemoData?: boolean;
}

export interface PersistedData {
  planCopyVersion?: number;
  updatedAt?: number;
  sectionTimestamps?: Record<string, number>;
  hasUserEdits?: boolean;
  theme: ThemeMode;
  gradeScale: GradeScale;
  athletes: AthleteProfile[];
  athlete: AthleteProfile;
  benchmarks: BenchmarkTest[];
  sessionLogs: SessionLog[];
  readinessLogs: DailyReadiness[];
  activeGoal: TrainingGoal;
  activePlan: TrainingPlan | null;
  pendingSztabProposal: PendingSztabProposal | null;
  coachMemories: CoachMemoryItem[];
  deletedMemoryIds: string[];
  coachSettings: CoachSettings;
  crossLabSettings: CrossLabSettings;
  coachHistory: CoachMessage[];
}

export interface ExtendedClimbingStoreState extends ClimbingStoreState {
  athletes: AthleteProfile[];
  coachSettings: CoachSettings;
  coachHistory: CoachMessage[];
  addAthlete: (profile: Omit<AthleteProfile, 'id'>) => void;
  switchAthlete: (athleteId: string) => void;
  updateCoachSettings: (patch: Partial<CoachSettings>) => void;
  appendCoachMessages: (messages: CoachMessage[]) => void;
  clearCoachHistory: () => void;
  setPendingSztabProposal: (proposal: PendingSztabProposal | null) => void;
  acceptPendingSztabSessions: (sessionIds?: string[]) => void;
  rejectPendingSztabProposal: (sessionIds?: string[]) => void;
  addCoachMemory: (input: {
    category: CoachMemoryItem['category'];
    fact: string;
    source?: string;
  }) => CoachMemoryItem;
  updateCoachMemory: (
    id: string,
    patch: Partial<Pick<CoachMemoryItem, 'category' | 'fact'>>,
  ) => void;
  deleteCoachMemory: (id: string) => void;
  completeWizardSetup: (payload: CompleteWizardSetupPayload) => void;
  exportStateJson: () => string;
  importStateJson: (json: string) => boolean;
}

function buildInitialPlan(
  athlete: AthleteProfile,
  benchmarks: BenchmarkTest[],
  sessionLogs: SessionLog[],
  readinessLogs: DailyReadiness[],
  goal: TrainingGoal,
): TrainingPlan {
  const loadSeries = computeEwmaAcwrSeries(sessionLogs);
  const latestReadiness =
    readinessLogs.length > 0 ? readinessLogs[readinessLogs.length - 1] : undefined;
  const safety = assessYouthAndFemaleSafety(athlete, loadSeries, latestReadiness);
  const latestBenchmark =
    benchmarks.length > 0 ? benchmarks[benchmarks.length - 1] : undefined;

  return generateTrainingPlan({
    athlete,
    goal,
    safety,
    latestBenchmark,
  });
}

function createDemoData(): PersistedData {
  const activeGoal = { ...DEMO_GOAL };
  const athlete: AthleteProfile = {
    ...DEMO_ATHLETE,
    primaryDiscipline: DEMO_ATHLETE.primaryDiscipline ?? activeGoal.discipline ?? 'combined',
  };
  const benchmarks = [...DEMO_BENCHMARKS];
  const sessionLogs = [...DEMO_SESSION_LOGS];
  const readinessLogs = [...DEMO_READINESS_LOGS];
  const activePlan = buildInitialPlan(
    athlete,
    benchmarks,
    sessionLogs,
    readinessLogs,
    activeGoal,
  );

  return {
    planCopyVersion: CURRENT_PLAN_COPY_VERSION,
    updatedAt: 0,
    sectionTimestamps: {},
    hasUserEdits: false,
    theme: 'dark',
    gradeScale: 'font',
    athletes: [athlete],
    athlete,
    benchmarks,
    sessionLogs,
    readinessLogs,
    activeGoal,
    activePlan,
    pendingSztabProposal: null,
    coachMemories: [],
    deletedMemoryIds: [],
    coachSettings: { ...DEFAULT_COACH_SETTINGS },
    crossLabSettings: { ...DEFAULT_CROSS_LAB_SETTINGS },
    coachHistory: [],
  };
}

function applyThemeToDom(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

function migratePersistedData(
  parsed: Partial<PersistedData>,
  fallbackLogsToDemo: boolean,
): PersistedData | null {
  if (!parsed.athlete || !parsed.activeGoal) {
    return null;
  }
  const demo = createDemoData();

  const athleteMissingDays = !hasValidPreferredDays(parsed.athlete.preferredTrainingDays);
  const goalMissingDays = !hasValidPreferredDays(parsed.activeGoal.preferredTrainingDays);
  const goalDiscipline = normalizeDiscipline(parsed.activeGoal.discipline, 'combined');
  const athleteDiscipline = normalizeDiscipline(parsed.athlete.primaryDiscipline, goalDiscipline);

  const athlete: AthleteProfile = {
    ...parsed.athlete,
    primaryDiscipline: athleteDiscipline,
    preferredTrainingDays: athleteMissingDays
      ? [...DEFAULT_TRAINING_DAYS]
      : normalizePreferredTrainingDays(parsed.athlete.preferredTrainingDays),
  };

  const athletesSource =
    Array.isArray(parsed.athletes) && parsed.athletes.length > 0
      ? parsed.athletes
      : [athlete];
  const athletes: AthleteProfile[] = athletesSource.map((a) => ({
    ...a,
    primaryDiscipline:
      a.id === athlete.id
        ? athlete.primaryDiscipline
        : normalizeDiscipline(a.primaryDiscipline, 'combined'),
    preferredTrainingDays:
      a.id === athlete.id
        ? athlete.preferredTrainingDays
        : hasValidPreferredDays(a.preferredTrainingDays)
          ? normalizePreferredTrainingDays(a.preferredTrainingDays)
          : [...DEFAULT_TRAINING_DAYS],
  }));

  const normalizedGoalDays = goalMissingDays
    ? [...DEFAULT_TRAINING_DAYS]
    : normalizePreferredTrainingDays(parsed.activeGoal.preferredTrainingDays);

  const activeGoal: TrainingGoal = {
    ...parsed.activeGoal,
    discipline: goalDiscipline,
    preferredTrainingDays: normalizedGoalDays,
    sessionsPerWeek: goalMissingDays
      ? DEFAULT_TRAINING_DAYS.length
      : normalizedGoalDays.length,
  };

  const benchmarks = Array.isArray(parsed.benchmarks)
    ? parsed.benchmarks
    : fallbackLogsToDemo
      ? demo.benchmarks
      : [];
  const sessionLogs = Array.isArray(parsed.sessionLogs)
    ? parsed.sessionLogs
    : fallbackLogsToDemo
      ? demo.sessionLogs
      : [];
  const readinessLogs = Array.isArray(parsed.readinessLogs)
    ? parsed.readinessLogs
    : fallbackLogsToDemo
      ? demo.readinessLogs
      : [];

  const planMissingDays = !hasValidPreferredDays(parsed.activePlan?.goal?.preferredTrainingDays);
  const planDayCountMismatch =
    Boolean(parsed.activePlan?.weeks?.[0]) &&
    parsed.activePlan!.weeks[0].sessions.length !== activeGoal.sessionsPerWeek;
  const planDisciplineMismatch =
    Boolean(parsed.activePlan?.goal?.discipline) &&
    parsed.activePlan!.goal.discipline !== activeGoal.discipline;

  const isSztabOrchestrated = parsed.activePlan?.orchestratedMeta?.orchestratedBy === 'sztab';
  const shouldRebuildPlan =
    !parsed.activePlan ||
    parsed.planCopyVersion !== CURRENT_PLAN_COPY_VERSION ||
    (!isSztabOrchestrated &&
      (athleteMissingDays ||
        goalMissingDays ||
        planMissingDays ||
        planDayCountMismatch ||
        planDisciplineMismatch));

  const activePlan = shouldRebuildPlan
    ? buildInitialPlan(athlete, benchmarks, sessionLogs, readinessLogs, activeGoal)
    : parsed.activePlan!;

  const coachSettings = sanitizeCoachSettings(parsed.coachSettings);
  const crossLabSettings = sanitizeCrossLabSettings(parsed.crossLabSettings);
  const coachHistory = sanitizeCoachHistory(parsed.coachHistory);

  return {
    planCopyVersion: CURRENT_PLAN_COPY_VERSION,
    updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
    sectionTimestamps:
      parsed.sectionTimestamps && typeof parsed.sectionTimestamps === 'object'
        ? parsed.sectionTimestamps
        : {},
    hasUserEdits: parsed.hasUserEdits === true || (typeof parsed.updatedAt === 'number' && parsed.updatedAt > 0),
    theme: parsed.theme === 'light' || parsed.theme === 'dark' ? parsed.theme : demo.theme,
    gradeScale: parsed.gradeScale ?? demo.gradeScale,
    athletes,
    athlete,
    benchmarks,
    sessionLogs,
    readinessLogs,
    activeGoal,
    activePlan,
    pendingSztabProposal:
      parsed.pendingSztabProposal &&
      typeof parsed.pendingSztabProposal === 'object' &&
      Array.isArray(parsed.pendingSztabProposal.sessions)
        ? parsed.pendingSztabProposal
        : null,
    coachMemories: Array.isArray(parsed.coachMemories) ? parsed.coachMemories : [],
    deletedMemoryIds: Array.isArray(parsed.deletedMemoryIds)
      ? parsed.deletedMemoryIds.map(String)
      : [],
    coachSettings,
    crossLabSettings,
    coachHistory,
  };
}

function loadFromStorage(): PersistedData {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createDemoData();
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDemoData();
    const parsed = JSON.parse(raw) as Partial<PersistedData>;
    return migratePersistedData(parsed, true) ?? createDemoData();
  } catch {
    return createDemoData();
  }
}

function saveToStorage(data: PersistedData): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

let stateData: PersistedData = loadFromStorage();
applyThemeToDom(stateData.theme);

const listeners = new Set<() => void>();

export interface CruxLabSyncHooks {
  onStateChange?: () => void;
  onSessionCompleted?: (session: SessionLog, athlete: AthleteProfile, latestReadiness?: DailyReadiness) => void;
  onReadinessLogged?: (entry: DailyReadiness) => void;
  onPlanAcceptanceDecision?: (payload: {
    proposalId: string;
    decisions: Record<string, SztabAcceptanceStatus>;
  }) => void;
}

let syncHooks: CruxLabSyncHooks = {};
let suppressSyncSchedule = false;

export function registerCruxLabSyncHooks(hooks: CruxLabSyncHooks): () => void {
  syncHooks = hooks;
  return () => {
    if (syncHooks === hooks) syncHooks = {};
  };
}

export function getCruxLabSyncSnapshot(): PersistedData & { app: 'cruxlab' } {
  return {
    app: 'cruxlab',
    ...stateData,
  };
}

export function applyCruxLabRemoteSnapshot(remote: Partial<PersistedData>): void {
  const migrated = migratePersistedData(remote, false);
  if (!migrated) return;
  suppressSyncSchedule = true;
  try {
    applyThemeToDom(migrated.theme);
    stateData = migrated;
    emitChange();
  } finally {
    suppressSyncSchedule = false;
  }
}

function stampSections(
  prev: PersistedData,
  sections: string[],
  now = Date.now(),
): { updatedAt: number; sectionTimestamps: Record<string, number>; hasUserEdits: boolean } {
  const nextTs = { ...(prev.sectionTimestamps || {}) };
  for (const s of sections) {
    nextTs[s] = now;
  }
  return {
    updatedAt: now,
    sectionTimestamps: nextTs,
    hasUserEdits: true,
  };
}

function emitChange(): void {
  saveToStorage(stateData);
  for (const listener of listeners) {
    listener();
  }
  if (!suppressSyncSchedule) {
    syncHooks.onStateChange?.();
  }
}

function setData(updater: (prev: PersistedData) => PersistedData): void {
  stateData = updater(stateData);
  emitChange();
}

const actions = {
  setTheme(theme: ThemeMode): void {
    applyThemeToDom(theme);
    setData((prev) => ({ ...prev, theme, ...stampSections(prev, ['theme']) }));
  },

  toggleTheme(): void {
    const next: ThemeMode = stateData.theme === 'dark' ? 'light' : 'dark';
    applyThemeToDom(next);
    setData((prev) => ({ ...prev, theme: next, ...stampSections(prev, ['theme']) }));
  },

  setGradeScale(gradeScale: GradeScale): void {
    setData((prev) => ({ ...prev, gradeScale, ...stampSections(prev, ['gradeScale']) }));
  },

  updateAthlete(patch: Partial<AthleteProfile>): void {
    setData((prev) => {
      const now = Date.now();
      const hasDaysPatch = patch.preferredTrainingDays !== undefined;
      const normalizedDays = hasDaysPatch
        ? normalizePreferredTrainingDays(patch.preferredTrainingDays, prev.athlete.preferredTrainingDays)
        : prev.athlete.preferredTrainingDays;
      const nextPrimaryDiscipline =
        patch.primaryDiscipline !== undefined
          ? normalizeDiscipline(
              patch.primaryDiscipline,
              prev.athlete.primaryDiscipline ?? prev.activeGoal.discipline ?? 'combined',
            )
          : prev.athlete.primaryDiscipline ?? prev.activeGoal.discipline ?? 'combined';
      const disciplineChanged =
        patch.primaryDiscipline !== undefined &&
        nextPrimaryDiscipline !== prev.activeGoal.discipline;

      const updated: AthleteProfile = {
        ...prev.athlete,
        ...patch,
        primaryDiscipline: nextPrimaryDiscipline,
        preferredTrainingDays: normalizedDays,
        updatedAt: now,
      };
      const athletes = prev.athletes.map((a) => (a.id === updated.id ? updated : a));

      if (!hasDaysPatch && !disciplineChanged) {
        return { ...prev, athlete: updated, athletes, ...stampSections(prev, ['athlete'], now) };
      }

      const nextGoal: TrainingGoal = {
        ...prev.activeGoal,
        ...(disciplineChanged ? { discipline: nextPrimaryDiscipline } : {}),
        ...(hasDaysPatch
          ? {
              preferredTrainingDays: normalizedDays,
              sessionsPerWeek: normalizedDays.length,
            }
          : {}),
      };
      const nextPlan = buildInitialPlan(
        updated,
        prev.benchmarks,
        prev.sessionLogs,
        prev.readinessLogs,
        nextGoal,
      );
      return {
        ...prev,
        athlete: updated,
        athletes,
        activeGoal: nextGoal,
        activePlan: nextPlan,
        ...stampSections(prev, ['athlete', 'activeGoal', 'activePlan'], now),
      };
    });
  },

  addAthlete(profile: Omit<AthleteProfile, 'id'>): void {
    const now = Date.now();
    const normalizedDays = normalizePreferredTrainingDays(profile.preferredTrainingDays);
    const newAthlete: AthleteProfile = {
      ...profile,
      id: `athlete-${now}`,
      preferredTrainingDays: normalizedDays,
      primaryDiscipline: normalizeDiscipline(profile.primaryDiscipline, 'combined'),
      updatedAt: now,
    };
    setData((prev) => ({
      ...prev,
      athletes: [...prev.athletes, newAthlete],
      athlete: newAthlete,
      ...stampSections(prev, ['athlete'], now),
    }));
  },

  switchAthlete(athleteId: string): void {
    setData((prev) => {
      const found = prev.athletes.find((a) => a.id === athleteId);
      if (!found) return prev;
      return { ...prev, athlete: found, ...stampSections(prev, ['athlete']) };
    });
  },

  updateCoachSettings(patch: Partial<CoachSettings>): void {
    setData((prev) => {
      const merged = sanitizeCoachSettings({
        ...prev.coachSettings,
        ...patch,
      });
      return {
        ...prev,
        coachSettings: merged,
        ...stampSections(prev, ['coachSettings']),
      };
    });
  },

  updateCrossLabSettings(patch: Partial<CrossLabSettings>): void {
    setData((prev) => {
      const merged = sanitizeCrossLabSettings({
        ...prev.crossLabSettings,
        ...patch,
      });
      return {
        ...prev,
        crossLabSettings: merged,
        ...stampSections(prev, ['crossLabSettings']),
      };
    });
  },

  appendCoachMessages(messages: CoachMessage[]): void {
    if (!Array.isArray(messages) || messages.length === 0) return;
    setData((prev) => {
      const incoming = sanitizeCoachHistory(messages);
      if (incoming.length === 0) return prev;
      const nextHistory = [...prev.coachHistory, ...incoming].slice(-COACH_HISTORY_MAX);
      return {
        ...prev,
        coachHistory: nextHistory,
        ...stampSections(prev, ['coachHistory']),
      };
    });
  },

  clearCoachHistory(): void {
    setData((prev) => ({
      ...prev,
      coachHistory: [],
      ...stampSections(prev, ['coachHistory']),
    }));
  },

  completeWizardSetup(payload: CompleteWizardSetupPayload): void {
    setData((prev) => {
      const now = Date.now();
      const shouldClearDemo = payload.clearDemoData !== false;
      const normalizedDays = normalizePreferredTrainingDays(
        payload.profile.preferredTrainingDays,
        prev.athlete.preferredTrainingDays,
      );
      const primaryDiscipline = normalizeDiscipline(
        payload.profile.primaryDiscipline,
        'combined',
      );

      const isSwitchingOffDemo = prev.athlete.id === DEMO_ATHLETE.id;
      const nextAthleteId = isSwitchingOffDemo ? `athlete-${now}` : prev.athlete.id;

      const nextAthlete: AthleteProfile = {
        ...payload.profile,
        id: nextAthleteId,
        preferredTrainingDays: normalizedDays,
        primaryDiscipline,
        updatedAt: now,
      };

      const nonDemoAthletes = prev.athletes.filter((a) => a.id !== DEMO_ATHLETE.id);
      const nextAthletes = isSwitchingOffDemo
        ? [...nonDemoAthletes, nextAthlete]
        : nonDemoAthletes.some((a) => a.id === nextAthlete.id)
          ? nonDemoAthletes.map((a) => (a.id === nextAthlete.id ? nextAthlete : a))
          : [...nonDemoAthletes, nextAthlete];

      const newBenchmark: BenchmarkTest | null = payload.optionalBenchmark
        ? {
            ...payload.optionalBenchmark,
            id: `bench-${now}`,
            updatedAt: now,
          }
        : null;

      const nextSessionLogs: SessionLog[] = shouldClearDemo ? [] : prev.sessionLogs;
      const nextReadinessLogs: DailyReadiness[] = shouldClearDemo ? [] : prev.readinessLogs;
      const nextBenchmarks: BenchmarkTest[] = shouldClearDemo
        ? newBenchmark
          ? [newBenchmark]
          : []
        : newBenchmark
          ? [...prev.benchmarks, newBenchmark]
          : prev.benchmarks;
      const nextCoachHistory: CoachMessage[] = shouldClearDemo ? [] : prev.coachHistory;

      const goalType: TrainingGoal['type'] = payload.goalType ?? 'difficulty_grade';
      const targetDate = payload.targetDate || addWeeksIso(now, 12);
      const parsedTargetMs = Date.parse(targetDate);
      const computedWeeks = Number.isFinite(parsedTargetMs)
        ? Math.min(24, Math.max(4, Math.round((parsedTargetMs - now) / (7 * 24 * 60 * 60 * 1000))))
        : 12;

      const nextGoal: TrainingGoal = {
        id: `goal-${now}`,
        type: goalType,
        discipline: primaryDiscipline,
        targetBoulderIrcra:
          payload.targetBoulderIrcra ?? Math.min(32, nextAthlete.currentBoulderIrcra + 1),
        targetLeadIrcra:
          payload.targetLeadIrcra ?? Math.min(32, nextAthlete.currentLeadIrcra + 1),
        competitionName:
          goalType === 'competition'
            ? payload.competitionName?.trim() || 'Target Competition'
            : undefined,
        competitionLevel:
          goalType === 'competition'
            ? prev.activeGoal.competitionLevel ?? 'regional'
            : undefined,
        targetDate,
        weeksAvailable: payload.targetDate ? computedWeeks : 12,
        sessionsPerWeek: normalizedDays.length,
        preferredTrainingDays: normalizedDays,
        preferredModel: 'auto',
        tuneUpCompDates: [],
      };

      const nextPlan = buildInitialPlan(
        nextAthlete,
        nextBenchmarks,
        nextSessionLogs,
        nextReadinessLogs,
        nextGoal,
      );

      return {
        ...prev,
        athletes: nextAthletes,
        athlete: nextAthlete,
        benchmarks: nextBenchmarks,
        sessionLogs: nextSessionLogs,
        readinessLogs: nextReadinessLogs,
        activeGoal: nextGoal,
        activePlan: nextPlan,
        coachHistory: nextCoachHistory,
        ...stampSections(
          prev,
          [
            'athlete',
            'benchmarks',
            'sessionLogs',
            'readinessLogs',
            'activeGoal',
            'activePlan',
            'coachHistory',
          ],
          now,
        ),
      };
    });
  },

  addBenchmarkTest(test: Omit<BenchmarkTest, 'id'>): void {
    const now = Date.now();
    const newTest: BenchmarkTest = {
      ...test,
      id: `bench-${now}`,
      updatedAt: now,
    };
    setData((prev) => ({
      ...prev,
      benchmarks: [...prev.benchmarks, newTest],
      ...stampSections(prev, ['benchmarks'], now),
    }));
  },

  addSessionLog(log: Omit<SessionLog, 'id' | 'srpe' | 'fingerLoadIndex'>): void {
    const now = Date.now();
    const srpe = computeSessionSrpe(log.durationMin, log.rpe);
    const fingerLoadIndex = computeFingerLoadIndex({
      durationMin: log.durationMin,
      rpe: log.rpe,
      discipline: log.discipline,
      avgEdgeMm: log.avgEdgeMm,
      gripType: log.gripType,
    });
    const newLog: SessionLog = {
      ...log,
      id: `sess-${now}`,
      srpe,
      fingerLoadIndex,
      updatedAt: now,
      origin: log.origin ?? 'athlete',
    };
    setData((prev) => ({
      ...prev,
      sessionLogs: [...prev.sessionLogs, newLog],
      ...stampSections(prev, ['sessionLogs'], now),
    }));
    if (newLog.completed) {
      const latestReadiness =
        stateData.readinessLogs.length > 0
          ? stateData.readinessLogs[stateData.readinessLogs.length - 1]
          : undefined;
      syncHooks.onSessionCompleted?.(newLog, stateData.athlete, latestReadiness);
    }
  },

  toggleSessionCompleted(sessionId: string): void {
    const now = Date.now();
    let newlyCompleted: SessionLog | null = null;
    setData((prev) => ({
      ...prev,
      sessionLogs: prev.sessionLogs.map((s) => {
        if (s.id !== sessionId) return s;
        const next = { ...s, completed: !s.completed, updatedAt: now };
        if (next.completed) newlyCompleted = next;
        return next;
      }),
      ...stampSections(prev, ['sessionLogs'], now),
    }));
    if (newlyCompleted) {
      const latestReadiness =
        stateData.readinessLogs.length > 0
          ? stateData.readinessLogs[stateData.readinessLogs.length - 1]
          : undefined;
      syncHooks.onSessionCompleted?.(newlyCompleted, stateData.athlete, latestReadiness);
    }
  },

  logReadiness(entry: Omit<DailyReadiness, 'score' | 'readinessZone'>): void {
    const now = Date.now();
    const { score, readinessZone } = computeReadinessScore(entry);
    const fullEntry: DailyReadiness = {
      ...entry,
      score,
      readinessZone,
      updatedAt: now,
    };
    setData((prev) => {
      const filtered = prev.readinessLogs.filter((r) => r.date !== entry.date);
      return {
        ...prev,
        readinessLogs: [...filtered, fullEntry].sort((a, b) =>
          a.date.localeCompare(b.date),
        ),
        ...stampSections(prev, ['readinessLogs'], now),
      };
    });
    syncHooks.onReadinessLogged?.(fullEntry);
  },

  updateGoal(patch: Partial<TrainingGoal>): void {
    setData((prev) => {
      const now = Date.now();
      if (patch.preferredTrainingDays !== undefined) {
        const normalizedDays = normalizePreferredTrainingDays(
          patch.preferredTrainingDays,
          prev.activeGoal.preferredTrainingDays ?? prev.athlete.preferredTrainingDays,
        );
        return {
          ...prev,
          activeGoal: {
            ...prev.activeGoal,
            ...patch,
            preferredTrainingDays: normalizedDays,
            sessionsPerWeek: normalizedDays.length,
          },
          ...stampSections(prev, ['activeGoal'], now),
        };
      }
      return {
        ...prev,
        activeGoal: { ...prev.activeGoal, ...patch },
        ...stampSections(prev, ['activeGoal'], now),
      };
    });
  },

  syncPreferredTrainingDays(days: number[], syncAthleteAndPlan = true): void {
    setData((prev) => {
      const now = Date.now();
      const normalizedDays = normalizePreferredTrainingDays(
        days,
        prev.activeGoal.preferredTrainingDays ?? prev.athlete.preferredTrainingDays,
      );
      const nextGoal: TrainingGoal = {
        ...prev.activeGoal,
        preferredTrainingDays: normalizedDays,
        sessionsPerWeek: normalizedDays.length,
      };
      const nextAthlete: AthleteProfile = syncAthleteAndPlan
        ? { ...prev.athlete, preferredTrainingDays: normalizedDays, updatedAt: now }
        : prev.athlete;
      const nextAthletes = syncAthleteAndPlan
        ? prev.athletes.map((a) => (a.id === nextAthlete.id ? nextAthlete : a))
        : prev.athletes;
      const nextPlan = buildInitialPlan(
        nextAthlete,
        prev.benchmarks,
        prev.sessionLogs,
        prev.readinessLogs,
        nextGoal,
      );
      return {
        ...prev,
        athlete: nextAthlete,
        athletes: nextAthletes,
        activeGoal: nextGoal,
        activePlan: nextPlan,
        ...stampSections(prev, ['athlete', 'activeGoal', 'activePlan'], now),
      };
    });
  },

  regeneratePlan(): void {
    setData((prev) => {
      const nextPlan = buildInitialPlan(
        prev.athlete,
        prev.benchmarks,
        prev.sessionLogs,
        prev.readinessLogs,
        prev.activeGoal,
      );
      return { ...prev, activePlan: nextPlan, ...stampSections(prev, ['activePlan']) };
    });
  },

  applyOrchestratedPlan(plan: TrainingPlan): void {
    const now = Date.now();
    const stampedPlan: TrainingPlan = {
      ...plan,
      orchestratedMeta: {
        ...(plan.orchestratedMeta ?? { orchestratedBy: 'sztab', syncedAt: new Date(now).toISOString() }),
        orchestratedBy: 'sztab',
        syncedAt: plan.orchestratedMeta?.syncedAt || new Date(now).toISOString(),
      },
    };
    setData((prev) => ({
      ...prev,
      activePlan: stampedPlan,
      ...stampSections(prev, ['activePlan'], now),
    }));
  },

  setPendingSztabProposal(proposal: PendingSztabProposal | null): void {
    const now = Date.now();
    setData((prev) => ({
      ...prev,
      pendingSztabProposal: proposal,
      ...stampSections(prev, ['pendingSztabProposal'], now),
    }));
  },

  acceptPendingSztabSessions(sessionIds?: string[]): void {
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    let acceptancePayload: { proposalId: string; decisions: Record<string, SztabAcceptanceStatus> } | null = null;

    setData((prev) => {
      const proposal = prev.pendingSztabProposal;
      if (!proposal || !Array.isArray(proposal.sessions) || proposal.sessions.length === 0) {
        return prev;
      }

      const targetIds = new Set(
        sessionIds && sessionIds.length > 0
          ? sessionIds
          : proposal.sessions
              .filter((s) => !s.acceptanceStatus || s.acceptanceStatus === 'pending')
              .map((s) => s.id),
      );
      if (targetIds.size === 0) return prev;

      const mergedPlan = mergePendingSztabSessionsIntoPlan(
        prev.activePlan,
        proposal,
        targetIds,
        nowIso,
      );

      const nextDecisions: Record<string, SztabAcceptanceStatus> = {
        ...(proposal.decisions ?? {}),
      };
      const ledgerEntries: Array<{ sessionId: string; date: string; status: SztabAcceptanceStatus }> = [];

      const updatedSessions = proposal.sessions.map((s) => {
        if (targetIds.has(s.id)) {
          nextDecisions[s.id] = 'accepted';
          ledgerEntries.push({
            sessionId: s.id,
            date: s.sessionDate,
            status: 'accepted',
          });
          return {
            ...s,
            acceptanceStatus: 'accepted' as const,
            decidedAt: nowIso,
          };
        }
        return s;
      });

      writeSztabAcceptanceDecisions(proposal.proposalId, ledgerEntries, nowIso);
      writeCruxlabDecisionsToSharedCalendar(proposal, nextDecisions, nowIso);
      acceptancePayload = { proposalId: proposal.proposalId, decisions: nextDecisions };

      const hasRemainingPending = updatedSessions.some(
        (s) => !s.acceptanceStatus || s.acceptanceStatus === 'pending',
      );

      return {
        ...prev,
        activePlan: mergedPlan,
        pendingSztabProposal: hasRemainingPending
          ? { ...proposal, sessions: updatedSessions, decisions: nextDecisions }
          : null,
        ...stampSections(prev, ['activePlan', 'pendingSztabProposal'], now),
      };
    });

    if (acceptancePayload) {
      syncHooks.onPlanAcceptanceDecision?.(acceptancePayload);
    }
  },

  rejectPendingSztabProposal(sessionIds?: string[]): void {
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    let acceptancePayload: { proposalId: string; decisions: Record<string, SztabAcceptanceStatus> } | null = null;

    setData((prev) => {
      const proposal = prev.pendingSztabProposal;
      if (!proposal || !Array.isArray(proposal.sessions) || proposal.sessions.length === 0) {
        return prev;
      }

      const targetIds = new Set(
        sessionIds && sessionIds.length > 0
          ? sessionIds
          : proposal.sessions
              .filter((s) => !s.acceptanceStatus || s.acceptanceStatus === 'pending')
              .map((s) => s.id),
      );
      if (targetIds.size === 0) return prev;

      const nextDecisions: Record<string, SztabAcceptanceStatus> = {
        ...(proposal.decisions ?? {}),
      };
      const ledgerEntries: Array<{ sessionId: string; date: string; status: SztabAcceptanceStatus }> = [];

      const updatedSessions = proposal.sessions.map((s) => {
        if (targetIds.has(s.id)) {
          nextDecisions[s.id] = 'rejected';
          ledgerEntries.push({
            sessionId: s.id,
            date: s.sessionDate,
            status: 'rejected',
          });
          return {
            ...s,
            acceptanceStatus: 'rejected' as const,
            decidedAt: nowIso,
          };
        }
        return s;
      });

      writeSztabAcceptanceDecisions(proposal.proposalId, ledgerEntries, nowIso);
      writeCruxlabDecisionsToSharedCalendar(proposal, nextDecisions, nowIso);
      acceptancePayload = { proposalId: proposal.proposalId, decisions: nextDecisions };

      const hasRemainingPending = updatedSessions.some(
        (s) => !s.acceptanceStatus || s.acceptanceStatus === 'pending',
      );

      return {
        ...prev,
        pendingSztabProposal: hasRemainingPending
          ? { ...proposal, sessions: updatedSessions, decisions: nextDecisions }
          : null,
        ...stampSections(prev, ['pendingSztabProposal'], now),
      };
    });

    if (acceptancePayload) {
      syncHooks.onPlanAcceptanceDecision?.(acceptancePayload);
    }
  },

  addCoachMemory(input: {
    category: CoachMemoryItem['category'];
    fact: string;
    source?: string;
  }): CoachMemoryItem {
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const trimmedFact = String(input.fact || '').trim();
    const item: CoachMemoryItem = {
      id: `cl-mem-${now}-${Math.random().toString(36).slice(2, 7)}`,
      source: input.source || 'cruxlab',
      category: input.category,
      fact: trimmedFact,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    setData((prev) => {
      const nextMemories = [...prev.coachMemories, item];
      const nextDeleted = prev.deletedMemoryIds.filter((id) => id !== item.id);
      mirrorConfirmedMemoriesToShared(nextMemories, nextDeleted);
      return {
        ...prev,
        coachMemories: nextMemories,
        deletedMemoryIds: nextDeleted,
        ...stampSections(prev, ['coachMemories'], now),
      };
    });
    return item;
  },

  updateCoachMemory(
    id: string,
    patch: Partial<Pick<CoachMemoryItem, 'category' | 'fact'>>,
  ): void {
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    setData((prev) => {
      const nextMemories = prev.coachMemories.map((m) =>
        m.id === id
          ? {
              ...m,
              ...(patch.category ? { category: patch.category } : {}),
              ...(patch.fact !== undefined ? { fact: patch.fact.trim() } : {}),
              updatedAt: nowIso,
            }
          : m,
      );
      mirrorConfirmedMemoriesToShared(nextMemories, prev.deletedMemoryIds);
      return {
        ...prev,
        coachMemories: nextMemories,
        ...stampSections(prev, ['coachMemories'], now),
      };
    });
  },

  deleteCoachMemory(id: string): void {
    const now = Date.now();
    setData((prev) => {
      const nextMemories = prev.coachMemories.filter((m) => m.id !== id);
      const nextDeleted = prev.deletedMemoryIds.includes(id)
        ? prev.deletedMemoryIds
        : [...prev.deletedMemoryIds, id];
      mirrorConfirmedMemoriesToShared(nextMemories, nextDeleted);
      return {
        ...prev,
        coachMemories: nextMemories,
        deletedMemoryIds: nextDeleted,
        ...stampSections(prev, ['coachMemories'], now),
      };
    });
  },

  togglePlannedSessionCompleted(weekNumber: number, sessionId: string, nowOverride?: number): void {
    const now =
      typeof nowOverride === 'number' && Number.isFinite(nowOverride) ? nowOverride : Date.now();
    const dublin = formatDublinIsoDateAndHour(now);
    const todayDublin = dublin.date;
    let newlyLoggedSession: SessionLog | null = null;
    let logsChanged = false;
    setData((prev) => {
      if (!prev.activePlan) return prev;
      let targetPlanned: {
        discipline: 'boulder' | 'lead' | 'strength' | 'recovery' | 'competition';
        title: string;
        targetDurationMin: number;
        targetRpe: number;
        dayOfWeek: number;
        linkedLogId?: string;
        orchestratedMeta?: { sessionDate?: string };
        blocks: { edgeMm?: number; gripType?: SessionLog['gripType'] }[];
        completed?: boolean;
      } | null = null;
      let targetWeekStartDate: string | undefined;

      const updatedWeeks = prev.activePlan.weeks.map((week) => {
        if (week.weekNumber !== weekNumber) return week;
        targetWeekStartDate = week.startDate;
        return {
          ...week,
          sessions: week.sessions.map((s) => {
            if (s.id !== sessionId) return s;
            const nextCompleted = !s.completed;
            targetPlanned = { ...s, completed: nextCompleted };
            return { ...s, completed: nextCompleted };
          }),
        };
      });

      let nextLogs = prev.sessionLogs;
      const legacyDeterministicId = `planned-w${weekNumber}-${sessionId}`;
      const p = targetPlanned as any;
      const plannedDate = p ? resolvePlannedSessionDate(targetWeekStartDate, p) : null;
      const effectivePlannedDate = plannedDate || todayDublin;
      const deterministicId = p
        ? buildPlannedCompletionId(prev.activePlan.id, weekNumber, effectivePlannedDate, p.dayOfWeek ?? 0)
        : legacyDeterministicId;

      if (p && p.completed) {
        const isPostMidnightRollover =
          Boolean(plannedDate) &&
          dublin.date === addDaysIsoStr(plannedDate!, 1) &&
          dublin.hour < 4;
        const sessionDate =
          plannedDate && (plannedDate <= todayDublin || isPostMidnightRollover)
            ? plannedDate
            : todayDublin;
        const mappedDisc: SessionLog['discipline'] =
          p.discipline === 'recovery' ? 'mobility' : p.discipline;

        // Check if an explicit manual log already exists for this date & discipline (or linkedLogId)
        const existingManual = prev.sessionLogs.find(
          (l) =>
            !l.id.startsWith('planned-') &&
            !l.id.startsWith('demo-') &&
            ((p.linkedLogId && l.id === p.linkedLogId) ||
              (l.date === sessionDate && l.discipline === mappedDisc)),
        );

        if (existingManual) {
          for (const week of updatedWeeks) {
            if (week.weekNumber !== weekNumber) continue;
            for (const s of week.sessions) {
              if (s.id === sessionId) {
                s.linkedLogId = existingManual.id;
              }
            }
          }
          newlyLoggedSession = existingManual;
        } else {
          const firstGripBlock = (p.blocks || []).find((b: any) => b.edgeMm || b.gripType);
          const avgEdgeMm = firstGripBlock?.edgeMm ?? 20;
          const gripType: SessionLog['gripType'] = firstGripBlock?.gripType ?? 'half_crimp';
          const srpe = computeSessionSrpe(p.targetDurationMin, p.targetRpe);
          const fingerLoadIndex = computeFingerLoadIndex({
            durationMin: p.targetDurationMin,
            rpe: p.targetRpe,
            discipline: mappedDisc,
            avgEdgeMm,
            gripType,
          });
          newlyLoggedSession = {
            id: deterministicId,
            date: sessionDate,
            discipline: mappedDisc,
            title: p.title,
            durationMin: p.targetDurationMin,
            rpe: p.targetRpe,
            srpe,
            fingerLoadIndex,
            avgEdgeMm,
            gripType,
            completed: true,
            updatedAt: now,
            origin: 'coach',
            loggedAt: new Date(now).toISOString(),
          };
          const existingIdx = prev.sessionLogs.findIndex(
            (l) => l.id === deterministicId || l.id === legacyDeterministicId,
          );
          if (existingIdx >= 0) {
            nextLogs = prev.sessionLogs.map((l, i) => (i === existingIdx ? newlyLoggedSession! : l));
          } else {
            nextLogs = [...prev.sessionLogs, newlyLoggedSession];
          }
          logsChanged = true;
        }
      } else if (p && !p.completed) {
        const filtered = prev.sessionLogs.filter(
          (l) => l.id !== deterministicId && l.id !== legacyDeterministicId,
        );
        if (filtered.length !== prev.sessionLogs.length) {
          nextLogs = filtered;
          logsChanged = true;
        }
      }

      return {
        ...prev,
        sessionLogs: nextLogs,
        activePlan: { ...prev.activePlan, weeks: updatedWeeks },
        ...stampSections(prev, logsChanged ? ['activePlan', 'sessionLogs'] : ['activePlan'], now),
      };
    });
    if (newlyLoggedSession) {
      const latestReadiness =
        stateData.readinessLogs.length > 0
          ? stateData.readinessLogs[stateData.readinessLogs.length - 1]
          : undefined;
      syncHooks.onSessionCompleted?.(newlyLoggedSession, stateData.athlete, latestReadiness);
    }
  },

  resetToDemo(): void {
    const demo = createDemoData();
    applyThemeToDom(demo.theme);
    stateData = demo;
    emitChange();
  },

  exportStateJson(): string {
    return JSON.stringify(stateData, null, 2);
  },

  importStateJson(json: string): boolean {
    try {
      const parsed = JSON.parse(json) as Partial<PersistedData>;
      const next = migratePersistedData(parsed, false);
      if (!next) return false;
      next.hasUserEdits = true;
      next.updatedAt = Date.now();
      applyThemeToDom(next.theme);
      stateData = next;
      emitChange();
      return true;
    } catch {
      return false;
    }
  },
};

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

let cachedSnapshot: ExtendedClimbingStoreState | null = null;
let cachedDataRef: PersistedData | null = null;

function getSnapshot(): ExtendedClimbingStoreState {
  if (cachedSnapshot && cachedDataRef === stateData) {
    return cachedSnapshot;
  }
  cachedDataRef = stateData;
  cachedSnapshot = {
    ...stateData,
    ...actions,
  };
  return cachedSnapshot;
}

export function getClimbingStoreState(): ExtendedClimbingStoreState {
  return getSnapshot();
}

export function useClimbingStore(): ExtendedClimbingStoreState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
