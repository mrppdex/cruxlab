/**
 * CruxLab Domain Contracts & Engine Interface Specifications
 *
 * Strict TypeScript interfaces shared across:
 * - src/data/*   (researchLibrary, benchmarks, demoAthlete)
 * - src/engine/* (grades, criticalForce, loadMath, periodization, youthSafety, diagnostics, competitionSim)
 * - src/store/*  (state persistence & actions)
 * - src/components/* (UI views & telemetry charts)
 */

export type GradeScale = 'font' | 'v_scale' | 'french' | 'yds';

export type Discipline = 'boulder' | 'lead' | 'combined';

export type ClimbingBoardType = 'kilterboard' | 'moonboard' | 'spraywall';

export type GripType = 'half_crimp' | 'open_hand' | 'full_crimp' | 'pinch' | 'sloper';

export type ThemeMode = 'light' | 'dark';

export interface AthleteProfile {
  id: string;
  name: string;
  age: number;
  sex: 'female' | 'male';
  heightCm: number;
  weightKg: number;
  sittingHeightCm?: number;
  apeIndexCm?: number;
  yearsClimbing: number;
  trainingHoursPerWeek: number;
  preferredTrainingDays: number[]; // sorted unique weekday indices 0=Mon..6=Sun, length 2-6
  primaryDiscipline?: Discipline; // defaults to 'combined' when undefined
  currentBoulderIrcra: number;
  currentLeadIrcra: number;
  flashBoulderIrcra: number;
  onsightLeadIrcra: number;
  equipmentAccess: string[];
  preferredBoard?: 'auto' | ClimbingBoardType;
  kilterAngleDeg?: number;
  injuryNotes: string;
  menarcheAge?: number;
  updatedAt?: number;
}

export interface BenchmarkTest {
  id: string;
  date: string;
  maxHang7sKg: number;
  maxHangEdgeMm: number;
  rfd200msKgPerSec: number;
  pullupMaxAddedKg: number;
  criticalForceKg: number;
  wPrimeKgSec: number;
  shoulderMobilityScore: number;
  hipMobilityScore: number;
  notes?: string;
  updatedAt?: number;
}

export interface CriticalForceTrial {
  durationSec: number;
  forceKg: number;
}

export interface CriticalForceResult {
  criticalForceKg: number;
  criticalForcePctBw: number;
  wPrimeKgSec: number;
  rSquared: number;
  method: 'giles_7_3' | 'multi_trial_ols';
  curvePoints: { durationSec: number; predictedForceKg: number }[];
}

export interface SessionLog {
  id: string;
  date: string;
  discipline: 'boulder' | 'lead' | 'strength' | 'conditioning' | 'mobility' | 'competition';
  title: string;
  durationMin: number;
  rpe: number;
  srpe: number;
  fingerLoadIndex: number;
  avgEdgeMm: number;
  gripType: GripType;
  completed: boolean;
  notes?: string;
  updatedAt?: number;
  origin?: 'coach' | 'sync' | 'athlete' | 'prior_plan';
  loggedAt?: string;
  rpeSource?: 'athlete' | 'planned' | 'derived';
  hangAddedKg?: number;
  hangSec?: number;
  bodyweightKg?: number;
  benchmarkTest?: string;
  plannedDate?: string;
  completionSource?: string;
}

export interface PlannedCompletionInput {
  actualRpe?: number;
  actualDurationMin?: number;
  rpeSource?: 'athlete' | 'planned';
  hangAddedKg?: number;
  hangSec?: number;
  bodyweightKg?: number;
  benchmarkTest?: string;
  plannedDate?: string;
  completionSource?: string;
}

export interface DailyReadiness {
  date: string;
  sleepQuality: 1 | 2 | 3 | 4 | 5;
  fingerStiffness: 1 | 2 | 3 | 4 | 5;
  skinCondition: 1 | 2 | 3 | 4 | 5;
  motivation: 1 | 2 | 3 | 4 | 5;
  soreness: 1 | 2 | 3 | 4 | 5;
  readinessZone: 'green' | 'amber' | 'red';
  score: number;
  updatedAt?: number;
}

export interface LoadDataPoint {
  date: string;
  srpe: number;
  fingerLoad: number;
  totalAcute: number;
  totalChronic: number;
  totalAcwr: number;
  fingerAcute: number;
  fingerChronic: number;
  fingerAcwr: number;
  monotony?: number;
  strain?: number;
}

export interface BanisterPoint {
  date: string;
  dayIndex: number;
  fitness: number;
  fatigue: number;
  performance: number;
  isTaper?: boolean;
}

export interface PillarScore {
  key: string;
  label: string;
  athleteValue: number;
  targetNormValue: number;
  zScore: number;
  percentile: number;
  unit: string;
}

export interface GapAnalysis {
  predictedBoulderIrcra: number;
  predictedLeadIrcra: number;
  physicalVsTechnicalDelta: number;
  limiters: {
    pillar: string;
    gap: number;
    roiGradeGainPer10Pct: number;
    recommendation: string;
  }[];
}

export interface SafetyRule {
  id: string;
  title: string;
  severity: 'info' | 'warning' | 'critical';
  detail: string;
}

export interface SafetyAssessment {
  ageGroup: 'youth' | 'adult' | 'masters';
  isYouth: boolean;
  isMasters: boolean;
  maturityOffsetYears: number;
  phvStatus: 'pre_phv' | 'circa_phv' | 'post_phv';
  epiphysealRiskLevel: 'low' | 'moderate' | 'high';
  redsGuardrailActive: boolean;
  activeRules: SafetyRule[];
  blockedModalities: string[];
}

export type PeriodizationModel = 'block' | 'conjugate' | 'linear';

export interface TrainingGoal {
  id: string;
  type: 'difficulty_grade' | 'competition';
  discipline: Discipline;
  targetBoulderIrcra?: number;
  targetLeadIrcra?: number;
  competitionName?: string;
  competitionLevel?: 'regional' | 'national' | 'international';
  targetDate: string;
  weeksAvailable: number;
  sessionsPerWeek: number;
  preferredTrainingDays?: number[];
  preferredModel: 'auto' | PeriodizationModel;
  preferredBoard?: 'auto' | ClimbingBoardType;
  kilterAngleDeg?: number;
  tuneUpCompDates?: string[];
}

export type PhaseType =
  | 'anatomical_adaptation'
  | 'max_strength'
  | 'power_rfd'
  | 'strength_endurance'
  | 'peaking_taper'
  | 'competition';

export interface MacrocyclePhase {
  id: string;
  name: string;
  phaseType: PhaseType;
  startWeek: number;
  endWeek: number;
  focus: string;
  volumeMultiplier: number;
  intensityMultiplier: number;
}

export type SessionBlockCategory =
  | 'warmup'
  | 'finger_strength'
  | 'max_strength'
  | 'power_rfd'
  | 'endurance'
  | 'bouldering'
  | 'lead_climbing'
  | 'technical'
  | 'conditioning'
  | 'mobility'
  | 'cooldown';

export interface SessionBlock {
  id: string;
  name: string;
  category: SessionBlockCategory;
  durationMin: number;
  sets: number;
  reps: number;
  workSec: number;
  restSec: number;
  intensityPctMvc?: number;
  edgeMm?: number;
  gripType?: GripType;
  boardType?: ClimbingBoardType;
  boardAngleDeg?: number;
  boardAngleFixed?: boolean;
  targetGradeRange?: string;
  targetRpe: number;
  instructions: string;
  studyIds: string[];
}

export type SztabPriorityTier = 'primary_peak' | 'secondary_build' | 'maintenance' | 'excluded';

export interface OrchestratedMeta {
  orchestratedBy: 'climbing' | 'coach' | 'athlete' | 'sztab' | string;
  origin?: 'coach' | 'sync' | 'athlete' | 'prior_plan';
  ownership?: 'athlete_owned' | 'coach_authored' | string;
  priorityTier?: SztabPriorityTier;
  rationale?: string;
  syncedAt: string;
  directiveId?: string;
  sessionDate?: string;
  proposalId?: string;
}

export interface CoachMemoryItem {
  id: string;
  source: 'cruxlab' | 'biegatak' | 'fieldwork' | 'sztab' | string;
  category: 'injury' | 'preference' | 'equipment' | 'schedule' | 'physiology' | 'goal' | 'general';
  fact: string;
  createdAt: string;
  updatedAt: string;
}

export interface SharedCalendarSession {
  id: string;
  proposalId?: string;
  sport: 'biegatak' | 'fieldwork' | 'cruxlab';
  trackId?: string;
  date: string;
  slot?: string;
  startTime?: string;
  durationMin: number;
  title: string;
  focusLabel?: string;
  intensity?: string;
  specSummary?: string;
  orchestratedBy?: string;
  acceptanceStatus: 'pending' | 'accepted' | 'rejected' | 'active';
  status?: 'pending' | 'accepted' | 'rejected' | 'active';
  completed?: boolean;
  deepLink: string;
}

export interface SharedCalendarSnapshot {
  updatedAt: string;
  weekStartIso: string;
  proposalId?: string;
  sessions: SharedCalendarSession[];
}

export interface PlannedSession {
  id: string;
  dayOfWeek: number;
  dayLabel: string;
  discipline: 'boulder' | 'lead' | 'strength' | 'recovery' | 'competition';
  title: string;
  focus: string;
  targetDurationMin: number;
  targetRpe: number;
  estimatedSrpe: number;
  estimatedFingerLoad: number;
  blocks: SessionBlock[];
  safetyNotes: string[];
  studyIds: string[];
  boardType?: ClimbingBoardType;
  boardAngleDeg?: number;
  boardAngleFixed?: boolean;
  targetGradeRange?: string;
  completed?: boolean;
  linkedLogId?: string;
  orchestratedMeta?: OrchestratedMeta;
}

export interface MicrocycleWeek {
  weekNumber: number;
  startDate: string;
  phaseName: string;
  phaseType: PhaseType;
  isDeload: boolean;
  isTaper: boolean;
  targetTotalLoad: number;
  targetFingerLoad: number;
  sessions: PlannedSession[];
}

export interface TrainingPlan {
  id: string;
  athleteId: string;
  createdAt: string;
  goal: TrainingGoal;
  selectedModel: PeriodizationModel;
  modelRationale: string;
  phases: MacrocyclePhase[];
  weeks: MicrocycleWeek[];
  banisterForecast: BanisterPoint[];
  safetySummary: SafetyAssessment;
  orchestratedMeta?: OrchestratedMeta;
}

export type ResearchCategory =
  | 'finger_strength'
  | 'critical_force'
  | 'energy_systems'
  | 'youth_safety'
  | 'female_physiology'
  | 'periodization_stats'
  | 'competition';

export interface ResearchStudy {
  id: string;
  authors: string;
  year: number;
  title: string;
  journal: string;
  doiOrUrl: string;
  category: ResearchCategory;
  keyFinding: string;
  statisticalTakeaway: string;
  protocolSummary?: string;
}

export interface NormativeBenchmark {
  ircra: number;
  boulderFont: string;
  boulderV: string;
  leadFrench: string;
  leadYds: string;
  femaleMaxHangPctBw: number;
  femaleCfPctBw: number;
  femaleRfd200PctBw: number;
  femalePullupPctBw: number;
  femaleWPrimePctBwSec: number;
  femaleFlashRatePct: number;
}

export interface CompetitionSimInput {
  discipline: Discipline;
  boulderIrcra: number;
  leadIrcra: number;
  flashBoulderIrcra: number;
  onsightLeadIrcra: number;
  criticalForcePctBw: number;
  rfd200PctBw: number;
  readinessScore: number;
  competitionLevel: 'regional' | 'national' | 'international';
  boulderRoundGradesIrcra?: number[];
  leadRouteLengthMoves?: number;
  leadRouteCruxIrcra?: number;
}

export interface CompetitionSimResult {
  boulderExpectedScore: number; // 0-100 IFSC Boulder points (4 boulders * 25 pts)
  boulderTopProbabilityPct: number;
  boulderZoneProbabilityPct: number;
  boulderExpectedAttemptsPerTop: number;
  leadExpectedScore: number; // 0-100 IFSC Lead points
  leadExpectedHighpointPct: number;
  leadCruxPassProbabilityPct: number;
  combinedExpectedScore: number; // 0-200 IFSC Combined points
  projectedRankPercentile: number;
  keyInsights: string[];
}

export interface CrossLabSettings {
  /** Enables/disables the Cross-Lab AI Agent (cross_app_coordination skill, cross-lab tools, and peer handoff notes). */
  crossAppAgentEnabled: boolean;
  /** Enables/disables factoring Fieldwork (strength/Beastmaker) load & notes into CruxLab. */
  includeFieldworkLoad: boolean;
  /** Enables/disables factoring BiegaTak (running) load & notes into CruxLab. */
  includeBiegatakLoad: boolean;
}

export interface ClimbingStoreState {
  theme: ThemeMode;
  gradeScale: GradeScale;
  athlete: AthleteProfile;
  benchmarks: BenchmarkTest[];
  sessionLogs: SessionLog[];
  readinessLogs: DailyReadiness[];
  activeGoal: TrainingGoal;
  activePlan: TrainingPlan | null;
  coachMemories: CoachMemoryItem[];
  deletedMemoryIds: string[];
  crossLabSettings: CrossLabSettings;

  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setGradeScale: (scale: GradeScale) => void;
  updateAthlete: (patch: Partial<AthleteProfile>) => void;
  addBenchmarkTest: (test: Omit<BenchmarkTest, 'id'>) => void;
  addSessionLog: (log: Omit<SessionLog, 'id' | 'srpe' | 'fingerLoadIndex'>) => void;
  toggleSessionCompleted: (sessionId: string) => void;
  logReadiness: (entry: Omit<DailyReadiness, 'score' | 'readinessZone'>) => void;
  updateGoal: (patch: Partial<TrainingGoal>) => void;
  syncPreferredTrainingDays: (days: number[], syncAthleteAndPlan?: boolean) => void;
  regeneratePlan: () => void;
  togglePlannedSessionCompleted: (
    weekNumber: number,
    sessionId: string,
    nowOverride?: number,
    completionInput?: PlannedCompletionInput,
  ) => void;
  updateCrossLabSettings: (patch: Partial<CrossLabSettings>) => void;
  resetToDemo: () => void;
}

export type CoachingAppId = 'fieldwork' | 'biegatak' | 'cruxlab' | 'sztab';

export interface CrossAppLoadEvent {
  id?: string;
  sourceApp?: CoachingAppId;
  source_app?: CoachingAppId;
  externalEventId?: string;
  external_event_id?: string;
  occurredAt?: string;
  occurred_at?: string;
  localDate?: string;
  local_date?: string;
  durationMin?: number;
  duration_min?: number;
  modality: string;
  rpe: number | null;
  loadScore?: number;
  load_score?: number;
  lowerBodyLoad?: number;
  lower_body_load?: number;
  upperBodyLoad?: number;
  upper_body_load?: number;
  fingerLoad?: number;
  finger_load?: number;
  cardioLoad?: number;
  cardio_load?: number;
  distanceKm?: number | null;
  distance_km?: number | null;
  elevationGainM?: number | null;
  elevation_gain_m?: number | null;
  soreness?: Record<string, number>;
  summary?: string;
  metadata?: Record<string, unknown>;
}

export interface CrossAppPeerNote {
  id: string;
  from_app: CoachingAppId;
  to_app: CoachingAppId;
  category:
    | 'fatigue_warning'
    | 'volume_adjustment'
    | 'injury_caution'
    | 'schedule_conflict'
    | 'recovery_clear'
    | 'goal_alignment';
  priority: 'low' | 'medium' | 'high';
  message: string;
  context?: Record<string, unknown> | null;
  context_json?: Record<string, unknown> | string | null;
  dedupe_key?: string | null;
  created_at: string;
  expires_at: string;
  acknowledged_at?: string | null;
}

export interface CrossAppContextSummary {
  app: CoachingAppId;
  peerApp?: CoachingAppId;
  peerApps?: CoachingAppId[];
  days?: number;
  generatedAt?: string;
  recentLoad: CrossAppLoadEvent[];
  peerLoad?: CrossAppLoadEvent[];
  peerLoadByApp?: Partial<Record<CoachingAppId, CrossAppLoadEvent[]>>;
  activePeerNotes: CrossAppPeerNote[];
  recentSentNotes?: CrossAppPeerNote[];
}

export interface CruxLabCrossAppSummary {
  available: boolean;
  fieldwork48h: CrossAppLoadEvent[];
  fieldwork7d: CrossAppLoadEvent[];
  biegatak48h: CrossAppLoadEvent[];
  biegatak7d: CrossAppLoadEvent[];
  fieldworkFingerFatigue48h: boolean;
  fieldworkUpperFatigue48h: boolean;
  biegatakSystemicFatigue48h: boolean;
  maxFieldworkFinger48h: number;
  maxFieldworkUpper48h: number;
  maxBiegatakLower48h: number;
  activePeerNotes: CrossAppPeerNote[];
  highPriorityNote: CrossAppPeerNote | null;
  recommendedZoneFloor: 'green' | 'amber';
  warnings: string[];
}

/* ==========================================================================
   Expected Signatures for Downstream Modules (src/data/* and src/engine/*)
   ==========================================================================

   src/data/researchLibrary.ts:
     export const RESEARCH_LIBRARY: ResearchStudy[];
     export function getStudiesByIds(ids: string[]): ResearchStudy[];

   src/data/benchmarks.ts:
     export const NORMATIVE_BENCHMARKS: NormativeBenchmark[];
     export function getBenchmarkForIrcra(ircra: number): NormativeBenchmark;

   src/data/demoAthlete.ts:
     export const DEMO_ATHLETE: AthleteProfile;
     export const DEMO_BENCHMARKS: BenchmarkTest[];
     export const DEMO_SESSION_LOGS: SessionLog[];
     export const DEMO_READINESS_LOGS: DailyReadiness[];
     export const DEMO_GOAL: TrainingGoal;

   src/engine/grades.ts:
     export function ircraToGradeLabel(ircra: number, scale: GradeScale): string;
     export function gradeLabelToIrcra(label: string, scale: GradeScale): number | null;
     export function formatBoulderAndLead(boulderIrcra: number, leadIrcra: number, scale: GradeScale): { boulder: string; lead: string };

   src/engine/criticalForce.ts:
     export function computeCriticalForceGiles73(
       endForceKg: number,
       bodyWeightKg: number,
       meanPeakForceKg?: number,
       repetitionsToEnd?: number
     ): CriticalForceResult;
     export function computeCriticalForceMultiTrial(
       trials: CriticalForceTrial[],
       bodyWeightKg: number
     ): CriticalForceResult;

   src/engine/loadMath.ts:
     export function computeSessionSrpe(durationMin: number, rpe: number): number;
     export function computeFingerLoadIndex(params: {
       durationMin: number;
       rpe: number;
       discipline: SessionLog['discipline'];
       avgEdgeMm: number;
       gripType: GripType;
     }): number;
     export function computeEwmaAcwrSeries(logs: SessionLog[]): LoadDataPoint[];
     export function computeMonotonyAndStrain(weeklySrpe: number[]): { monotony: number; strain: number };
     export function computeBanisterForecast(params: {
       dailyLoads: number[];
       startDate: string;
       taperStartDay?: number;
       tau1?: number;
       tau2?: number;
       k1?: number;
       k2?: number;
     }): BanisterPoint[];

   src/engine/youthSafety.ts:
     export function computeMaturityOffset(athlete: AthleteProfile): number;
     export function assessYouthAndFemaleSafety(
       athlete: AthleteProfile,
       loadSeries: LoadDataPoint[],
       readiness?: DailyReadiness
     ): SafetyAssessment;

   src/engine/diagnostics.ts:
     export function computePillarScores(
       athlete: AthleteProfile,
       latestBenchmark: BenchmarkTest,
       targetIrcra: number,
       disciplineOverride?: Discipline
     ): PillarScore[];
     export function computeGapAnalysis(
       athlete: AthleteProfile,
       latestBenchmark: BenchmarkTest,
       targetIrcra: number,
       disciplineOverride?: Discipline
     ): GapAnalysis;

   src/engine/periodization.ts:
     export function selectPeriodizationModel(goal: TrainingGoal, athlete: AthleteProfile): {
       model: PeriodizationModel;
       rationale: string;
     };
     export function generateTrainingPlan(params: {
       athlete: AthleteProfile;
       goal: TrainingGoal;
       safety: SafetyAssessment;
       latestBenchmark?: BenchmarkTest;
       startDate?: string;
     }): TrainingPlan;

   src/engine/competitionSim.ts:
     export function simulateIfscCompetition(input: CompetitionSimInput): CompetitionSimResult;
   ========================================================================== */
