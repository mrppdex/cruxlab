import type {
  AthleteProfile,
  BenchmarkTest,
  DailyReadiness,
  GripType,
  SessionLog,
  TrainingGoal,
} from '../types/climbing';

export const DEMO_ATHLETE: AthleteProfile = {
  id: 'athlete-maya-chen',
  name: 'Maya Chen',
  age: 16.2,
  sex: 'female',
  heightCm: 163,
  weightKg: 53.5,
  sittingHeightCm: 86.5,
  apeIndexCm: 3.5,
  yearsClimbing: 6.5,
  trainingHoursPerWeek: 14,
  preferredTrainingDays: [0, 1, 2, 3, 4, 5],
  currentBoulderIrcra: 23, // Font 7C / V9
  currentLeadIrcra: 24, // French 8a / 5.13b
  flashBoulderIrcra: 20, // Font 7A+ / V7
  onsightLeadIrcra: 21, // French 7b+ / 5.12c
  equipmentAccess: [
    '20mm_hangboard',
    '15mm_hangboard',
    'loading_pin',
    'force_gauge',
    'kilter_board',
    'moonboard',
    'spray_wall',
    'lead_wall',
    'pullup_bar',
  ],
  preferredBoard: 'auto',
  injuryNotes: 'Mild right A2 pulley soreness 4 months ago (resolved); monitor high-intensity full crimp volume.',
  menarcheAge: 13.4,
};

export const DEMO_BENCHMARKS: BenchmarkTest[] = [
  {
    id: 'bench-1',
    date: '2026-10-27',
    maxHang7sKg: 75.0, // 140.2% BW
    maxHangEdgeMm: 20,
    rfd200msKgPerSec: 262, // 489.7% BW/s
    pullupMaxAddedKg: 21.0, // 139.3% BW total
    criticalForceKg: 28.8, // 53.8% BW
    wPrimeKgSec: 298, // 557.0% BW*s
    shoulderMobilityScore: 8.2,
    hipMobilityScore: 7.8,
    notes: 'Pre-block baseline test (20 mm half-crimp).',
  },
  {
    id: 'bench-2',
    date: '2026-12-05',
    maxHang7sKg: 78.5, // 146.7% BW
    maxHangEdgeMm: 20,
    rfd200msKgPerSec: 285, // 532.7% BW/s
    pullupMaxAddedKg: 23.0, // 143.0% BW total
    criticalForceKg: 30.2, // 56.4% BW
    wPrimeKgSec: 315, // 588.8% BW*s
    shoulderMobilityScore: 8.5,
    hipMobilityScore: 8.1,
    notes: 'Post-block retest: +4.7% Max Hang, +8.8% RFD200ms, +4.9% CF.',
  },
];

interface RawSessionSeed {
  dayOffset: number; // 0..41 from 2026-10-27
  discipline: SessionLog['discipline'];
  title: string;
  durationMin: number;
  rpe: number;
  avgEdgeMm: number;
  gripType: GripType;
  notes?: string;
}

const GRIP_LOAD_FACTOR: Record<GripType, number> = {
  open_hand: 0.85,
  sloper: 0.9,
  pinch: 0.95,
  half_crimp: 1.0,
  full_crimp: 1.25,
};

const DISCIPLINE_FINGER_FACTOR: Record<SessionLog['discipline'], number> = {
  boulder: 1.15,
  lead: 1.0,
  strength: 1.25,
  conditioning: 0.45,
  mobility: 0.1,
  competition: 1.3,
};

function addDaysIso(baseIso: string, offset: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offset));
  return dt.toISOString().slice(0, 10);
}

function buildSeedSession(seed: RawSessionSeed, idx: number): SessionLog {
  const srpe = Math.round(seed.durationMin * seed.rpe);
  const edgeFactor = Math.max(0.6, Math.min(1.5, 20 / Math.max(8, seed.avgEdgeMm)));
  const fingerLoadIndex = Math.round(
    srpe *
      DISCIPLINE_FINGER_FACTOR[seed.discipline] *
      GRIP_LOAD_FACTOR[seed.gripType] *
      edgeFactor *
      0.55
  );
  return {
    id: `demo-sess-${idx + 1}`,
    date: addDaysIso('2026-10-27', seed.dayOffset),
    discipline: seed.discipline,
    title: seed.title,
    durationMin: seed.durationMin,
    rpe: seed.rpe,
    srpe,
    fingerLoadIndex,
    avgEdgeMm: seed.avgEdgeMm,
    gripType: seed.gripType,
    completed: true,
    notes: seed.notes,
  };
}

// 42-day realistic training history (2026-10-27 to 2026-12-07)
const SESSION_SEEDS: RawSessionSeed[] = [
  // Week 1 (Build 1)
  { dayOffset: 0, discipline: 'strength', title: '20mm Max Hang + Baseline Testing', durationMin: 75, rpe: 7, avgEdgeMm: 20, gripType: 'half_crimp' },
  { dayOffset: 1, discipline: 'boulder', title: 'Kilter Board Limit Bouldering (40°)', durationMin: 105, rpe: 8, avgEdgeMm: 18, gripType: 'half_crimp' },
  { dayOffset: 2, discipline: 'mobility', title: 'Active Recovery & Hip/Shoulder Mobility', durationMin: 45, rpe: 3, avgEdgeMm: 35, gripType: 'open_hand' },
  { dayOffset: 3, discipline: 'lead', title: 'Lead Aerobic Capacity (4x4 Submax)', durationMin: 110, rpe: 7, avgEdgeMm: 22, gripType: 'open_hand' },
  { dayOffset: 5, discipline: 'boulder', title: 'Competition-Style Coordination & Slopers', durationMin: 115, rpe: 8, avgEdgeMm: 24, gripType: 'sloper' },
  { dayOffset: 6, discipline: 'conditioning', title: 'Core Tension & Antagonist Prehab', durationMin: 50, rpe: 5, avgEdgeMm: 30, gripType: 'open_hand' },

  // Week 2 (Build 2)
  { dayOffset: 7, discipline: 'strength', title: 'Explosive RFD Pulls + Weighted Pull-Ups', durationMin: 80, rpe: 8, avgEdgeMm: 20, gripType: 'half_crimp' },
  { dayOffset: 8, discipline: 'boulder', title: 'Spray Wall Projecting (V7–V9)', durationMin: 110, rpe: 8, avgEdgeMm: 16, gripType: 'half_crimp' },
  { dayOffset: 9, discipline: 'mobility', title: 'Forearm Flush + Thoracic Mobility', durationMin: 40, rpe: 3, avgEdgeMm: 35, gripType: 'open_hand' },
  { dayOffset: 10, discipline: 'lead', title: 'Lead Redpoint Attempts (7c–8a)', durationMin: 120, rpe: 8, avgEdgeMm: 18, gripType: 'half_crimp' },
  { dayOffset: 12, discipline: 'boulder', title: 'IFSC 5-Min Rotation Simulation', durationMin: 105, rpe: 8.5, avgEdgeMm: 20, gripType: 'half_crimp' },
  { dayOffset: 13, discipline: 'conditioning', title: 'Scapular Stability & Eccentric Wrist', durationMin: 45, rpe: 4.5, avgEdgeMm: 30, gripType: 'open_hand' },

  // Week 3 (Overreach)
  { dayOffset: 14, discipline: 'strength', title: '15mm MaxHangs + Foot-On Power Pulls', durationMin: 85, rpe: 8.5, avgEdgeMm: 15, gripType: 'half_crimp' },
  { dayOffset: 15, discipline: 'boulder', title: 'High-Intensity Board Session (V8–V10)', durationMin: 120, rpe: 9, avgEdgeMm: 15, gripType: 'half_crimp' },
  { dayOffset: 17, discipline: 'lead', title: 'Lead Anaerobic Capacity (Linked 7b+ Laps)', durationMin: 125, rpe: 8.5, avgEdgeMm: 18, gripType: 'half_crimp' },
  { dayOffset: 18, discipline: 'boulder', title: 'Technical Slab & Pinch Sequencing', durationMin: 95, rpe: 7.5, avgEdgeMm: 22, gripType: 'pinch' },
  { dayOffset: 19, discipline: 'strength', title: '7s:3s Critical Force Repeaters', durationMin: 75, rpe: 8, avgEdgeMm: 20, gripType: 'open_hand' },
  { dayOffset: 20, discipline: 'mobility', title: 'Active Recovery & Breathing Reset', durationMin: 40, rpe: 3, avgEdgeMm: 35, gripType: 'open_hand' },

  // Week 4 (Peak Overload + Tune-Up Comp)
  { dayOffset: 21, discipline: 'boulder', title: 'Pre-Comp Sharpness & Flash Bouldering', durationMin: 90, rpe: 7.5, avgEdgeMm: 20, gripType: 'half_crimp' },
  { dayOffset: 22, discipline: 'lead', title: 'Onsight Lead Pacing Practice', durationMin: 95, rpe: 7.5, avgEdgeMm: 22, gripType: 'open_hand' },
  { dayOffset: 24, discipline: 'mobility', title: 'Light Activation & Skin Care', durationMin: 35, rpe: 3, avgEdgeMm: 35, gripType: 'open_hand' },
  { dayOffset: 26, discipline: 'competition', title: 'Regional Combined Tune-Up Comp', durationMin: 150, rpe: 9, avgEdgeMm: 18, gripType: 'half_crimp', notes: 'Placed 2nd overall; flashed 3/4 boulders, fell at clip 28 on finals lead route.' },
  { dayOffset: 27, discipline: 'mobility', title: 'Post-Comp Recovery & Soft Tissue', durationMin: 40, rpe: 2.5, avgEdgeMm: 35, gripType: 'open_hand' },

  // Week 5 (Deload Week)
  { dayOffset: 29, discipline: 'boulder', title: 'Low-Volume Technical Movement Play', durationMin: 75, rpe: 5.5, avgEdgeMm: 26, gripType: 'open_hand' },
  { dayOffset: 31, discipline: 'lead', title: 'Easy Aerobic Lead Mileage (6c–7a)', durationMin: 80, rpe: 5.5, avgEdgeMm: 25, gripType: 'open_hand' },
  { dayOffset: 33, discipline: 'conditioning', title: 'Antagonist Push & Hip Mobility', durationMin: 50, rpe: 4.5, avgEdgeMm: 32, gripType: 'open_hand' },
  { dayOffset: 34, discipline: 'boulder', title: 'Submax Flash Circuit (V5–V7)', durationMin: 70, rpe: 6, avgEdgeMm: 24, gripType: 'sloper' },

  // Week 6 (Fresh Build + Retest)
  { dayOffset: 35, discipline: 'strength', title: '20mm RFD + Max Hang Maintenance', durationMin: 75, rpe: 7.5, avgEdgeMm: 20, gripType: 'half_crimp' },
  { dayOffset: 36, discipline: 'boulder', title: 'Spray Wall Limit Moves (Open/Half Crimp)', durationMin: 105, rpe: 8, avgEdgeMm: 18, gripType: 'half_crimp' },
  { dayOffset: 38, discipline: 'lead', title: 'Lead Crux-to-Recovery Intervals', durationMin: 110, rpe: 8, avgEdgeMm: 20, gripType: 'half_crimp' },
  { dayOffset: 39, discipline: 'strength', title: 'Mid-Cycle Benchmark & 7s:3s CF Retest', durationMin: 70, rpe: 7.5, avgEdgeMm: 20, gripType: 'half_crimp' },
  { dayOffset: 41, discipline: 'boulder', title: 'Modern Comp Style & Dynamic Coordination', durationMin: 100, rpe: 8, avgEdgeMm: 22, gripType: 'sloper' },
];

export const DEMO_SESSION_LOGS: SessionLog[] = SESSION_SEEDS.map(buildSeedSession);

function buildReadiness(
  dayOffset: number,
  sleepQuality: 1 | 2 | 3 | 4 | 5,
  fingerStiffness: 1 | 2 | 3 | 4 | 5,
  skinCondition: 1 | 2 | 3 | 4 | 5,
  motivation: 1 | 2 | 3 | 4 | 5,
  soreness: 1 | 2 | 3 | 4 | 5
): DailyReadiness {
  // Note: for fingerStiffness and soreness, 5 = fresh/no stiffness, 1 = very stiff/sore
  const rawAvg = (sleepQuality + fingerStiffness + skinCondition + motivation + soreness) / 5;
  const score = Math.round(rawAvg * 20);
  const readinessZone: DailyReadiness['readinessZone'] =
    score >= 76 && fingerStiffness >= 3 ? 'green' : score >= 58 ? 'amber' : 'red';
  return {
    date: addDaysIso('2026-10-27', dayOffset),
    sleepQuality,
    fingerStiffness,
    skinCondition,
    motivation,
    soreness,
    readinessZone,
    score,
  };
}

export const DEMO_READINESS_LOGS: DailyReadiness[] = Array.from({ length: 42 }, (_, i) => {
  // Realistic 42-day readiness pattern dipping slightly after Week 3 overload & comp
  if (i === 16 || i === 19) return buildReadiness(i, 3, 3, 3, 4, 3); // amber (64)
  if (i === 27) return buildReadiness(i, 3, 2, 2, 4, 2); // post-comp amber (52 -> red/amber)
  if (i >= 28 && i <= 33) return buildReadiness(i, 4, 4, 4, 4, 4); // deload recovery (80)
  if (i % 7 === 2 || i % 7 === 5) return buildReadiness(i, 4, 3, 4, 4, 4); // 76 green
  if (i % 6 === 0) return buildReadiness(i, 5, 4, 4, 5, 4); // 88 green
  return buildReadiness(i, 4, 4, 4, 5, 4); // 84 green
});

export const DEMO_GOAL: TrainingGoal = {
  id: 'goal-youth-nationals-2027',
  type: 'competition',
  discipline: 'combined',
  targetBoulderIrcra: 25, // Font 8A / V11
  targetLeadIrcra: 26, // French 8b / 5.13d
  competitionName: 'National Youth Championship (Boulder & Lead)',
  competitionLevel: 'national',
  targetDate: '2027-02-28',
  weeksAvailable: 12,
  sessionsPerWeek: 6,
  preferredTrainingDays: [0, 1, 2, 3, 4, 5],
  preferredModel: 'auto',
  tuneUpCompDates: ['2027-01-24'],
};
