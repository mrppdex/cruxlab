import { useSyncExternalStore } from 'react';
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
import type {
  AthleteProfile,
  BenchmarkTest,
  ClimbingStoreState,
  DailyReadiness,
  GradeScale,
  SessionLog,
  ThemeMode,
  TrainingGoal,
  TrainingPlan,
} from '../types/climbing';

const STORAGE_KEY = 'cruxlab_climbing_store_v1';
const CURRENT_PLAN_COPY_VERSION = 2;
const DEFAULT_TRAINING_DAYS: number[] = [0, 1, 2, 3, 4, 5];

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
}

export interface ExtendedClimbingStoreState extends ClimbingStoreState {
  athletes: AthleteProfile[];
  addAthlete: (profile: Omit<AthleteProfile, 'id'>) => void;
  switchAthlete: (athleteId: string) => void;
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
  const athlete = { ...DEMO_ATHLETE };
  const benchmarks = [...DEMO_BENCHMARKS];
  const sessionLogs = [...DEMO_SESSION_LOGS];
  const readinessLogs = [...DEMO_READINESS_LOGS];
  const activeGoal = { ...DEMO_GOAL };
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

  const athlete: AthleteProfile = {
    ...parsed.athlete,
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

  const shouldRebuildPlan =
    !parsed.activePlan ||
    parsed.planCopyVersion !== CURRENT_PLAN_COPY_VERSION ||
    athleteMissingDays ||
    goalMissingDays ||
    planMissingDays ||
    planDayCountMismatch;

  const activePlan = shouldRebuildPlan
    ? buildInitialPlan(athlete, benchmarks, sessionLogs, readinessLogs, activeGoal)
    : parsed.activePlan!;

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
      const updated: AthleteProfile = {
        ...prev.athlete,
        ...patch,
        preferredTrainingDays: normalizedDays,
        updatedAt: now,
      };
      const athletes = prev.athletes.map((a) => (a.id === updated.id ? updated : a));

      if (!hasDaysPatch) {
        return { ...prev, athlete: updated, athletes, ...stampSections(prev, ['athlete'], now) };
      }

      const nextGoal: TrainingGoal = {
        ...prev.activeGoal,
        preferredTrainingDays: normalizedDays,
        sessionsPerWeek: normalizedDays.length,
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
    const newAthlete: AthleteProfile = {
      ...profile,
      id: `athlete-${now}`,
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

  togglePlannedSessionCompleted(weekNumber: number, sessionId: string): void {
    const now = Date.now();
    let newlyLoggedSession: SessionLog | null = null;
    setData((prev) => {
      if (!prev.activePlan) return prev;
      let targetPlanned: {
        discipline: 'boulder' | 'lead' | 'strength' | 'recovery' | 'competition';
        title: string;
        targetDurationMin: number;
        targetRpe: number;
        blocks: { edgeMm?: number; gripType?: SessionLog['gripType'] }[];
        completed?: boolean;
      } | null = null;

      const updatedWeeks = prev.activePlan.weeks.map((week) => {
        if (week.weekNumber !== weekNumber) return week;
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
      const deterministicId = `planned-w${weekNumber}-${sessionId}`;
      if (targetPlanned && (targetPlanned as any).completed) {
        const alreadyExists = prev.sessionLogs.some((l) => l.id === deterministicId);
        if (!alreadyExists) {
          const p = targetPlanned as any;
          const mappedDisc: SessionLog['discipline'] =
            p.discipline === 'recovery' ? 'mobility' : p.discipline;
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
            date: new Date(now).toISOString().slice(0, 10),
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
          };
          nextLogs = [...prev.sessionLogs, newlyLoggedSession];
        }
      }

      return {
        ...prev,
        sessionLogs: nextLogs,
        activePlan: { ...prev.activePlan, weeks: updatedWeeks },
        ...stampSections(prev, newlyLoggedSession ? ['activePlan', 'sessionLogs'] : ['activePlan'], now),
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

export function useClimbingStore(): ExtendedClimbingStoreState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
