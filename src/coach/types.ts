import type {
  AthleteProfile,
  BenchmarkTest,
  ClimbingBoardType,
  CoachMemoryItem,
  CoachingAppId,
  CrossAppContextSummary,
  CrossAppPeerNote,
  CrossLabSettings,
  DailyReadiness,
  Discipline,
  GradeScale,
  PeriodizationModel,
  SessionLog,
  TrainingGoal,
  TrainingPlan,
} from '../types/climbing';

export type CoachProvider = 'deepseek' | 'gemini';

export type CoachModelId =
  | 'deepseek-chat'
  | 'deepseek-reasoner'
  | 'deepseek-flash'
  | 'deepseek-v4-pro'
  | 'gemini-2.5-flash'
  | 'gemini-2.5-pro'
  | 'gemini-2.0-flash'
  | 'custom';

/**
 * Persisted coach settings (synced across devices).
 * SECURITY: NEVER stores apiKey or auth tokens.
 */
export interface CoachSettings {
  provider?: CoachProvider;
  model: CoachModelId;
  customModel?: string;
  baseUrl?: string;
}

export interface DeepSeekModelPreset {
  id: CoachModelId;
  label: string;
  shortLabel: string;
  note: string;
}

export interface CoachToolTraceItem {
  name: string;
  args: Record<string, unknown>;
  summary: string;
  ok: boolean;
}

export interface CoachMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  skills?: string[];
  toolTrace?: CoachToolTraceItem[];
  mode?: 'deepseek' | 'gemini' | 'local_fallback';
}

export interface CoachTurnResult {
  reply: string;
  skills: string[];
  toolTrace: CoachToolTraceItem[];
  mode: 'deepseek' | 'gemini' | 'local_fallback';
  mutatedState: boolean;
  error?: string;
  memoryCandidates?: Array<{
    category: CoachMemoryItem['category'];
    fact: string;
  }>;
}

export type CoachSkillId =
  | 'boulder_specialist'
  | 'lead_endurance'
  | 'masters_longevity'
  | 'youth_reds_safety'
  | 'load_periodization'
  | 'cross_app_coordination'
  | 'progress_analyst';

export interface CoachSkillDefinition {
  id: CoachSkillId;
  name: string;
  shortName: string;
  description: string;
  promptSnippet: string;
}

export interface SelectedCoachSkills {
  skillIds: CoachSkillId[];
  skills: CoachSkillDefinition[];
  promptSnippet: string;
}

export interface CoachGoalPatch {
  discipline?: Discipline;
  targetBoulderIrcra?: number;
  targetLeadIrcra?: number;
  preferredTrainingDays?: number[];
  periodizationModel?: 'auto' | PeriodizationModel;
  totalWeeks?: number;
  preferredBoard?: 'auto' | ClimbingBoardType;
  kilterAngleDeg?: number | null;
}

export interface CoachPeerNoteInput {
  toApp: Exclude<CoachingAppId, 'cruxlab'>;
  category: CrossAppPeerNote['category'];
  priority: CrossAppPeerNote['priority'];
  message: string;
  context?: Record<string, unknown>;
  dedupeKey?: string;
  ttlHours?: number;
}

export interface CoachRuntimeContext {
  readonly athlete: AthleteProfile;
  readonly benchmarks: BenchmarkTest[];
  readonly sessionLogs: SessionLog[];
  readonly readinessLogs: DailyReadiness[];
  readonly activeGoal: TrainingGoal;
  readonly activePlan: TrainingPlan | null;
  readonly gradeScale: GradeScale;
  readonly crossAppContext: CrossAppContextSummary | null;
  readonly crossLabSettings?: CrossLabSettings;
  readonly coachMemories?: CoachMemoryItem[];

  logReadiness: (entry: Omit<DailyReadiness, 'score' | 'readinessZone'>) => DailyReadiness;
  addSessionLog: (log: Omit<SessionLog, 'id' | 'srpe' | 'fingerLoadIndex'>) => void;
  updateGoalAndPlan: (patch: CoachGoalPatch) => void;
  ackPeerNote: (noteId: string) => Promise<void>;
  createPeerNote: (note: CoachPeerNoteInput) => Promise<void>;
  refreshCrossAppContext: () => Promise<CrossAppContextSummary | null>;
}

export interface CoachToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface CoachToolExecutionResult {
  ok: boolean;
  mutated: boolean;
  summary: string;
  data?: Record<string, unknown>;
  error?: string;
}

export interface DeepSeekToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface DeepSeekChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  reasoning_content?: string | null;
  tool_calls?: DeepSeekToolCall[];
  tool_call_id?: string;
}

export interface DeepSeekCallOptions {
  apiKey: string;
  settings?: Partial<CoachSettings> | null;
  messages: DeepSeekChatMessage[];
  tools?: CoachToolDefinition[];
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

export interface DeepSeekCallResponse {
  ok: true;
  message: DeepSeekChatMessage;
  content: string;
  reasoningContent: string | null;
  toolCalls: DeepSeekToolCall[];
  usage: Record<string, unknown> | null;
  model: string;
}

export interface DeepSeekTestResult {
  ok: boolean;
  model: string;
  latencyMs: number;
  error: string | null;
  code?: string;
}

export interface RunCoachTurnOptions {
  userMessage: string;
  history?: Pick<CoachMessage, 'role' | 'content'>[];
  settings?: Partial<CoachSettings> | null;
  apiKey?: string;
  context: CoachRuntimeContext;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  maxRounds?: number;
}
