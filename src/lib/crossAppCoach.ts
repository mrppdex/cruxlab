import type {
  AthleteProfile,
  CoachingAppId,
  CrossAppContextSummary,
  CrossAppLoadEvent,
  CrossAppPeerNote,
  CrossLabSettings,
  CruxLabCrossAppSummary,
  DailyReadiness,
  SafetyAssessment,
  SafetyRule,
  SessionLog,
} from '../types/climbing';

function isPlainObject(v: unknown): v is Record<string, any> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function toTimestamp(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim()) {
    const t = Date.parse(v);
    if (Number.isFinite(t)) return t;
  }
  return 0;
}

function lwwPick<T>(
  localVal: T | undefined,
  localTs: number,
  remoteVal: T | undefined,
  remoteTs: number,
): T | undefined {
  if (localVal === undefined) return remoteVal;
  if (remoteVal === undefined) return localVal;
  return localTs >= remoteTs ? localVal : remoteVal;
}

function clampScore(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/**
 * Deterministic conflict-safe merge for CruxLab cloud sync (strips any accidental secrets).
 */
export function mergeCruxlabLocalAndRemote(localRaw: any, remoteRaw: any): any {
  const strip = (s: any) => {
    if (!isPlainObject(s)) return {};
    const copy = structuredClone(s);
    delete copy.apiKey;
    delete copy.token;
    if (isPlainObject(copy.runtimeConfig)) {
      delete copy.runtimeConfig.apiKey;
      delete copy.runtimeConfig.token;
    }
    if (isPlainObject(copy.coachSettings)) {
      delete copy.coachSettings.apiKey;
      delete copy.coachSettings.token;
    }
    return copy;
  };

  const local = strip(localRaw);
  const remote = strip(remoteRaw);
  if (!Object.keys(remote).length) return local;
  if (!Object.keys(local).length) return remote;

  const localHasEdits = local.hasUserEdits !== false;
  const remoteHasEdits = remote.hasUserEdits !== false;
  if (!localHasEdits && remoteHasEdits) return remote;
  if (localHasEdits && !remoteHasEdits) return local;

  const localTs = isPlainObject(local.sectionTimestamps) ? local.sectionTimestamps : {};
  const remoteTs = isPlainObject(remote.sectionTimestamps) ? remote.sectionTimestamps : {};
  const fallbackLocal = toTimestamp(local.updatedAt);
  const fallbackRemote = toTimestamp(remote.updatedAt);
  const lTs = (k: string) => toTimestamp(localTs[k]) || fallbackLocal;
  const rTs = (k: string) => toTimestamp(remoteTs[k]) || fallbackRemote;

  const athleteMap = new Map<string, any>();
  for (const raw of [...(remote.athletes || []), ...(local.athletes || [])]) {
    if (!isPlainObject(raw) || !raw.id) continue;
    const id = String(raw.id);
    const prev = athleteMap.get(id);
    if (!prev || toTimestamp(raw.updatedAt) >= toTimestamp(prev.updatedAt)) {
      athleteMap.set(id, raw);
    }
  }
  const mergedAthletes = [...athleteMap.values()];
  const pickedAthlete = lwwPick(local.athlete, lTs('athlete'), remote.athlete, rTs('athlete'));
  const activeAthlete =
    (pickedAthlete?.id && mergedAthletes.find((a) => a.id === pickedAthlete.id)) ||
    pickedAthlete ||
    mergedAthletes[0];

  const benchMap = new Map<string, any>();
  for (const raw of [...(remote.benchmarks || []), ...(local.benchmarks || [])]) {
    if (!isPlainObject(raw)) continue;
    const key = raw.id
      ? String(raw.id)
      : `${raw.date ?? ''}|${raw.maxHang7sKg ?? 0}|${raw.criticalForceKg ?? 0}`;
    const prev = benchMap.get(key);
    if (!prev || toTimestamp(raw.updatedAt ?? raw.date) >= toTimestamp(prev.updatedAt ?? prev.date)) {
      benchMap.set(key, raw);
    }
  }
  const mergedBenchmarks = [...benchMap.values()].sort((a, b) =>
    String(a.date || '').localeCompare(String(b.date || '')),
  );

  const sessMap = new Map<string, any>();
  for (const raw of [...(remote.sessionLogs || []), ...(local.sessionLogs || [])]) {
    if (!isPlainObject(raw)) continue;
    const key = raw.id
      ? String(raw.id)
      : `${raw.date ?? ''}|${raw.discipline ?? ''}|${raw.title ?? ''}|${raw.durationMin ?? 0}`;
    const prev = sessMap.get(key);
    if (!prev) {
      sessMap.set(key, raw);
      continue;
    }
    const prevTs = toTimestamp(prev.updatedAt ?? prev.date);
    const nextTs = toTimestamp(raw.updatedAt ?? raw.date);
    if (nextTs > prevTs || (nextTs === prevTs && Boolean(raw.completed) && !Boolean(prev.completed))) {
      sessMap.set(key, raw);
    }
  }
  const mergedSessions = [...sessMap.values()].sort((a, b) =>
    String(a.date || '').localeCompare(String(b.date || '')),
  );

  const readinessMap = new Map<string, any>();
  for (const raw of [...(remote.readinessLogs || []), ...(local.readinessLogs || [])]) {
    if (!isPlainObject(raw) || !raw.date) continue;
    const key = String(raw.date).slice(0, 10);
    const prev = readinessMap.get(key);
    if (!prev || toTimestamp(raw.updatedAt) >= toTimestamp(prev.updatedAt)) {
      readinessMap.set(key, raw);
    }
  }
  const mergedReadiness = [...readinessMap.values()].sort((a, b) =>
    String(a.date || '').localeCompare(String(b.date || '')),
  );

  let mergedPlan = lwwPick(local.activePlan, lTs('activePlan'), remote.activePlan, rTs('activePlan'));
  if (
    isPlainObject(local.activePlan) &&
    isPlainObject(remote.activePlan) &&
    local.activePlan.id === remote.activePlan.id &&
    Array.isArray(local.activePlan.weeks) &&
    Array.isArray(remote.activePlan.weeks) &&
    isPlainObject(mergedPlan)
  ) {
    const completedIds = new Set<string>();
    for (const plan of [local.activePlan, remote.activePlan]) {
      for (const w of plan.weeks || []) {
        for (const s of w?.sessions || []) {
          if (s?.completed && s?.id) completedIds.add(`${w.weekNumber}|${s.id}`);
        }
      }
    }
    const planCopy = structuredClone(mergedPlan);
    planCopy.weeks = (planCopy.weeks || []).map((w: any) => ({
      ...w,
      sessions: (w.sessions || []).map((s: any) =>
        completedIds.has(`${w.weekNumber}|${s.id}`) ? { ...s, completed: true } : s,
      ),
    }));
    mergedPlan = planCopy;
  }

  const coachHistMap = new Map<string, any>();
  const remoteCoachHistory = Array.isArray(remote.coachHistory) ? remote.coachHistory : [];
  const localCoachHistory = Array.isArray(local.coachHistory) ? local.coachHistory : [];
  for (const m of [...remoteCoachHistory, ...localCoachHistory]) {
    if (!isPlainObject(m) || typeof m.content !== 'string') continue;
    const key = m.id
      ? String(m.id)
      : `${m.createdAt ?? m.ts ?? 0}|${m.role ?? 'user'}|${String(m.content || '').slice(0, 48)}`;
    if (!coachHistMap.has(key)) coachHistMap.set(key, m);
  }
  const mergedCoachHistory = [...coachHistMap.values()]
    .sort((a, b) => toTimestamp(a.createdAt ?? a.ts) - toTimestamp(b.createdAt ?? b.ts))
    .slice(-60);

  const mergedTimestamps: Record<string, number> = {};
  for (const k of new Set([...Object.keys(localTs), ...Object.keys(remoteTs)])) {
    mergedTimestamps[k] = Math.max(toTimestamp(localTs[k]), toTimestamp(remoteTs[k]));
  }

  return {
    app: 'cruxlab',
    hasUserEdits: localHasEdits || remoteHasEdits,
    planCopyVersion: Math.max(
      Number(local.planCopyVersion || 2),
      Number(remote.planCopyVersion || 2),
    ),
    updatedAt: Math.max(fallbackLocal, fallbackRemote, Date.now()),
    sectionTimestamps: mergedTimestamps,
    theme: lwwPick(local.theme, lTs('theme'), remote.theme, rTs('theme')) ?? 'dark',
    gradeScale:
      lwwPick(local.gradeScale, lTs('gradeScale'), remote.gradeScale, rTs('gradeScale')) ?? 'font',
    athletes: mergedAthletes.length > 0 ? mergedAthletes : activeAthlete ? [activeAthlete] : [],
    athlete: activeAthlete,
    benchmarks: mergedBenchmarks,
    sessionLogs: mergedSessions,
    readinessLogs: mergedReadiness,
    activeGoal: lwwPick(local.activeGoal, lTs('activeGoal'), remote.activeGoal, rTs('activeGoal')),
    activePlan: mergedPlan ?? null,
    coachSettings: lwwPick(
      local.coachSettings,
      lTs('coachSettings'),
      remote.coachSettings,
      rTs('coachSettings'),
    ),
    crossLabSettings: lwwPick(
      local.crossLabSettings,
      lTs('crossLabSettings'),
      remote.crossLabSettings,
      rTs('crossLabSettings'),
    ),
    coachHistory: mergedCoachHistory,
  };
}

const MODALITY_MAP: Record<SessionLog['discipline'], string> = {
  boulder: 'climbing_boulder',
  lead: 'climbing_lead',
  strength: 'climbing_fingerboard',
  conditioning: 'climbing_conditioning',
  mobility: 'climbing_mobility',
  competition: 'climbing_competition',
};

/**
 * Normalize a completed CruxLab session into the shared training_load_events schema.
 */
export function normalizeCruxlabSessionToLoadEvent(
  session: SessionLog,
  athlete?: AthleteProfile,
): CrossAppLoadEvent {
  const localDate = String(session.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const occurredAt = session.updatedAt
    ? new Date(session.updatedAt).toISOString()
    : `${localDate}T18:00:00.000Z`;
  const durationMin = Math.max(1, Math.round(session.durationMin || 60));
  const rpe = Math.max(1, Math.min(10, Number(session.rpe || 7)));
  const srpe = Number(session.srpe || durationMin * rpe);

  // Map Finger Load Index (typically 0..500+) into 0..100 normalized scale
  const fingerLoad = clampScore(Math.min(100, (Number(session.fingerLoadIndex || 0) / 360) * 100));

  const upperBase =
    session.discipline === 'boulder' || session.discipline === 'competition'
      ? 0.85
      : session.discipline === 'strength'
        ? 0.9
        : session.discipline === 'lead'
          ? 0.72
          : session.discipline === 'conditioning'
            ? 0.55
            : 0.15;
  const effortScale = (rpe / 10) * Math.min(1.25, durationMin / 75);
  const upperBodyLoad = clampScore(upperBase * effortScale * 90);

  const lowerBase =
    session.discipline === 'boulder' || session.discipline === 'competition'
      ? 0.38
      : session.discipline === 'lead'
        ? 0.3
        : session.discipline === 'conditioning'
          ? 0.4
          : 0.18;
  const lowerBodyLoad = clampScore(lowerBase * effortScale * 75);

  const cardioBase =
    session.discipline === 'lead'
      ? 0.75
      : session.discipline === 'conditioning'
        ? 0.7
        : session.discipline === 'competition'
          ? 0.65
          : session.discipline === 'boulder'
            ? 0.42
            : 0.25;
  const cardioLoad = clampScore(cardioBase * effortScale * 85);

  const modality = MODALITY_MAP[session.discipline] || 'climbing_boulder';

  return {
    sourceApp: 'cruxlab',
    externalEventId: String(session.id),
    occurredAt,
    localDate,
    durationMin,
    modality,
    rpe,
    loadScore: srpe,
    lowerBodyLoad,
    upperBodyLoad,
    fingerLoad,
    cardioLoad,
    distanceKm: null,
    elevationGainM: null,
    soreness: {},
    summary: `${durationMin}m CruxLab ${session.title} (RPE ${rpe}, finger ${fingerLoad}/100, upper ${upperBodyLoad}/100)`,
    metadata: {
      discipline: session.discipline,
      gripType: session.gripType,
      avgEdgeMm: session.avgEdgeMm,
      athleteName: athlete?.name ?? null,
    },
  };
}

export interface OutgoingPeerNote {
  fromApp: 'cruxlab';
  toApp: Exclude<CoachingAppId, 'cruxlab'>;
  category: CrossAppPeerNote['category'];
  priority: CrossAppPeerNote['priority'];
  message: string;
  context?: Record<string, unknown>;
  dedupeKey?: string;
  ttlHours?: number;
}

/**
 * Evaluate completed CruxLab sessions and readiness to emit prioritized handoff notes
 * for Fieldwork and BiegaTak.
 */
export function evaluateCruxlabHandoffNotes(
  session: SessionLog,
  loadEvent?: CrossAppLoadEvent,
  latestReadiness?: DailyReadiness,
): OutgoingPeerNote[] {
  const ev = loadEvent || normalizeCruxlabSessionToLoadEvent(session);
  const notes: OutgoingPeerNote[] = [];
  const fingerLoad = ev.fingerLoad ?? 0;
  const upperLoad = ev.upperBodyLoad ?? 0;

  if (fingerLoad >= 55 || upperLoad >= 70 || session.discipline === 'competition') {
    notes.push({
      fromApp: 'cruxlab',
      toApp: 'fieldwork',
      category: 'fatigue_warning',
      priority: fingerLoad >= 75 || (ev.rpe ?? 0) >= 8.5 ? 'high' : 'medium',
      message: `CruxLab logged ${ev.durationMin}m ${session.discipline} climbing (${ev.localDate}, finger ${fingerLoad}/100, upper ${upperLoad}/100). Skip heavy Beastmaker hangs and trim upper-body pulling for 48h.`,
      context: {
        sessionId: session.id,
        fingerLoad,
        upperBodyLoad: upperLoad,
        rpe: ev.rpe,
      },
      dedupeKey: `cl-climb-${ev.localDate}`,
      ttlHours: 48,
    });
  }

  if (latestReadiness && latestReadiness.fingerStiffness <= 2) {
    notes.push({
      fromApp: 'cruxlab',
      toApp: 'fieldwork',
      category: 'injury_caution',
      priority: 'high',
      message: `CruxLab readiness flagged finger stiffness (${latestReadiness.fingerStiffness}/5 on ${latestReadiness.date}). Hold off on weighted hangs and intense crimping.`,
      context: {
        date: latestReadiness.date,
        fingerStiffness: latestReadiness.fingerStiffness,
      },
      dedupeKey: `cl-finger-stiff-${latestReadiness.date}`,
      ttlHours: 72,
    });
  }

  if (session.discipline === 'competition' || (ev.rpe ?? 0) >= 8.5 || (ev.loadScore ?? 0) >= 850) {
    notes.push({
      fromApp: 'cruxlab',
      toApp: 'biegatak',
      category: 'volume_adjustment',
      priority: 'medium',
      message: `CruxLab logged high systemic climbing strain (${ev.durationMin}m ${session.title}, sRPE ${ev.loadScore ?? 0}, RPE ${ev.rpe ?? '—'}). Allow extra recovery before hard running intervals.`,
      context: {
        sessionId: session.id,
        srpe: ev.loadScore,
        rpe: ev.rpe,
      },
      dedupeKey: `cl-systemic-${ev.localDate}`,
      ttlHours: 48,
    });
  }

  return notes;
}

export interface SummarizeCrossAppOptions {
  includeFieldwork?: boolean;
  includeBiegatak?: boolean;
  includePeerNotes?: boolean;
}

export function resolveCrossLabOptions(
  settings?: Partial<CrossLabSettings> | null,
): SummarizeCrossAppOptions {
  return {
    includeFieldwork: settings?.includeFieldworkLoad !== false,
    includeBiegatak: settings?.includeBiegatakLoad !== false,
    includePeerNotes: settings?.crossAppAgentEnabled !== false,
  };
}

/**
 * Summarize synced Fieldwork & BiegaTak load and active peer notes for CruxLab.
 */
export function summarizeCrossAppForCruxlab(
  crossAppContext: CrossAppContextSummary | null | undefined,
  nowMs = Date.now(),
  options?: SummarizeCrossAppOptions,
): CruxLabCrossAppSummary {
  const includeFieldwork = options?.includeFieldwork !== false;
  const includeBiegatak = options?.includeBiegatak !== false;
  const includePeerNotes = options?.includePeerNotes !== false;

  if (
    !crossAppContext ||
    typeof crossAppContext !== 'object' ||
    (!includeFieldwork && !includeBiegatak && !includePeerNotes)
  ) {
    return {
      available: false,
      fieldwork48h: [],
      fieldwork7d: [],
      biegatak48h: [],
      biegatak7d: [],
      fieldworkFingerFatigue48h: false,
      fieldworkUpperFatigue48h: false,
      biegatakSystemicFatigue48h: false,
      maxFieldworkFinger48h: 0,
      maxFieldworkUpper48h: 0,
      maxBiegatakLower48h: 0,
      activePeerNotes: [],
      highPriorityNote: null,
      recommendedZoneFloor: 'green',
      warnings: [],
    };
  }

  const peerLoad = Array.isArray(crossAppContext.peerLoad)
    ? crossAppContext.peerLoad
    : Array.isArray(crossAppContext.recentLoad)
      ? crossAppContext.recentLoad.filter((e) => (e.source_app ?? e.sourceApp) !== 'cruxlab')
      : [];

  const cutoff48h = nowMs - 48 * 3600 * 1000;
  const cutoff7d = nowMs - 7 * 24 * 3600 * 1000;

  const fieldwork48h: CrossAppLoadEvent[] = [];
  const fieldwork7d: CrossAppLoadEvent[] = [];
  const biegatak48h: CrossAppLoadEvent[] = [];
  const biegatak7d: CrossAppLoadEvent[] = [];

  let maxFieldworkFinger48h = 0;
  let maxFieldworkUpper48h = 0;
  let maxBiegatakLower48h = 0;
  let biegatakSystemicFatigue48h = false;

  for (const ev of peerLoad) {
    const source = ev.source_app ?? ev.sourceApp;
    const ts = Date.parse(ev.occurred_at ?? ev.occurredAt ?? '');
    if (!Number.isFinite(ts) || ts < cutoff7d || ts > nowMs + 6 * 3600 * 1000) continue;

    if (source === 'fieldwork' && includeFieldwork) {
      fieldwork7d.push(ev);
      if (ts >= cutoff48h) {
        fieldwork48h.push(ev);
        maxFieldworkFinger48h = Math.max(
          maxFieldworkFinger48h,
          Number(ev.finger_load ?? ev.fingerLoad ?? 0),
        );
        maxFieldworkUpper48h = Math.max(
          maxFieldworkUpper48h,
          Number(ev.upper_body_load ?? ev.upperBodyLoad ?? 0),
        );
      }
    } else if (source === 'biegatak' && includeBiegatak) {
      biegatak7d.push(ev);
      if (ts >= cutoff48h) {
        biegatak48h.push(ev);
        const lower = Number(ev.lower_body_load ?? ev.lowerBodyLoad ?? 0);
        const cardio = Number(ev.cardio_load ?? ev.cardioLoad ?? 0);
        const dist = Number(ev.distance_km ?? ev.distanceKm ?? 0);
        maxBiegatakLower48h = Math.max(maxBiegatakLower48h, lower);
        if (lower >= 70 || cardio >= 75 || dist >= 16) {
          biegatakSystemicFatigue48h = true;
        }
      }
    }
  }

  const fieldworkFingerFatigue48h = maxFieldworkFinger48h >= 45;
  const fieldworkUpperFatigue48h = maxFieldworkUpper48h >= 65;

  const rawPeerNotes = Array.isArray(crossAppContext.activePeerNotes)
    ? crossAppContext.activePeerNotes
    : [];
  const activePeerNotes = includePeerNotes
    ? rawPeerNotes.filter((n) => {
        if (n.from_app === 'fieldwork' && !includeFieldwork) return false;
        if (n.from_app === 'biegatak' && !includeBiegatak) return false;
        return true;
      })
    : [];
  const highPriorityNote =
    activePeerNotes.find(
      (n) =>
        n.priority === 'high' &&
        (n.category === 'fatigue_warning' || n.category === 'injury_caution'),
    ) || null;

  const warnings: string[] = [];
  if (fieldworkFingerFatigue48h) {
    warnings.push(
      `Fieldwork logged fingerboard/grip load within 48h (${maxFieldworkFinger48h}/100). Protect A2/A4 pulleys and cap crimp intensity.`,
    );
  }
  if (fieldworkUpperFatigue48h) {
    warnings.push(
      `Fieldwork logged heavy upper-body pulling within 48h (${maxFieldworkUpper48h}/100). Trim campus/max-pull volume.`,
    );
  }
  if (biegatakSystemicFatigue48h) {
    warnings.push(
      `BiegaTak logged demanding running load within 48h (lower-body ${maxBiegatakLower48h}/100). Account for systemic CNS fatigue.`,
    );
  }
  if (highPriorityNote) {
    warnings.unshift(highPriorityNote.message);
  }

  const recommendedZoneFloor: 'green' | 'amber' =
    fieldworkFingerFatigue48h || Boolean(highPriorityNote) ? 'amber' : 'green';

  return {
    available: true,
    fieldwork48h,
    fieldwork7d,
    biegatak48h,
    biegatak7d,
    fieldworkFingerFatigue48h,
    fieldworkUpperFatigue48h,
    biegatakSystemicFatigue48h,
    maxFieldworkFinger48h,
    maxFieldworkUpper48h,
    maxBiegatakLower48h,
    activePeerNotes,
    highPriorityNote,
    recommendedZoneFloor,
    warnings,
  };
}

/**
 * Layer Fieldwork & BiegaTak cross-lab fatigue guardrails onto CruxLab's SafetyAssessment.
 */
export function applyCrossAppToSafety(
  safety: SafetyAssessment,
  summary: CruxLabCrossAppSummary,
): SafetyAssessment {
  if (!summary.available) return safety;

  const activeRules: SafetyRule[] = [...safety.activeRules];
  const blockedModalities = new Set(safety.blockedModalities);
  let epiphysealRiskLevel = safety.epiphysealRiskLevel;

  if (summary.fieldworkFingerFatigue48h) {
    blockedModalities.add('high_intensity_finger_loading');
    if (epiphysealRiskLevel === 'low') epiphysealRiskLevel = 'moderate';
    activeRules.push({
      id: 'cross-app-fieldwork-finger',
      title: 'Cross-Lab Finger Recovery (Fieldwork <48h)',
      severity: summary.maxFieldworkFinger48h >= 65 ? 'critical' : 'warning',
      detail: `Fieldwork logged fingerboard/climbing strength (${summary.maxFieldworkFinger48h}/100) within 48h. Defer max-hang or full-crimp limit sessions.`,
    });
  }

  if (summary.fieldworkUpperFatigue48h) {
    activeRules.push({
      id: 'cross-app-fieldwork-upper',
      title: 'Cross-Lab Upper-Body Load (Fieldwork <48h)',
      severity: 'warning',
      detail: `Fieldwork logged high upper-body strength (${summary.maxFieldworkUpper48h}/100) within 48h. Reduce weighted pull-up and lock-off volume.`,
    });
  }

  if (summary.biegatakSystemicFatigue48h) {
    activeRules.push({
      id: 'cross-app-biegatak-systemic',
      title: 'Cross-Lab Systemic Endurance Load (BiegaTak <48h)',
      severity: 'info',
      detail: `BiegaTak logged demanding running load (lower-body ${summary.maxBiegatakLower48h}/100) within 48h. Prioritize technique/submax volume if legs or CNS feel flat.`,
    });
  }

  if (summary.highPriorityNote) {
    if (epiphysealRiskLevel === 'low') epiphysealRiskLevel = 'moderate';
    activeRules.push({
      id: `cross-app-note-${summary.highPriorityNote.id}`,
      title: `Coach Handoff (${summary.highPriorityNote.from_app.toUpperCase()})`,
      severity: 'warning',
      detail: summary.highPriorityNote.message,
    });
  }

  return {
    ...safety,
    epiphysealRiskLevel,
    activeRules,
    blockedModalities: Array.from(blockedModalities),
  };
}
