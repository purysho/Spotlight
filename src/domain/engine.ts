import { boundedInt, randomSeed, shuffleWithRng } from './prng';
import { newId, nowIso, toUint32 } from './ids';
import type {
  AliasMode,
  AttendanceStatus,
  ClassRoom,
  CommitResult,
  DrawState,
  ModeResult,
  Outcome,
  PendingDraw,
  ProposalResult,
  PublicStagePayload,
  Pupil,
  RosterEntry,
  SelectionMode,
  SelectionSettings,
  Session,
  SessionLogEntry,
  SimpleResult,
  Skill,
  TimerState,
  UndoSnapshot,
} from './types';

export const MAX_PUPILS = 150;
export const MAX_CLASSES = 100;
export const MAX_CLASS_TITLE = 100;
export const MAX_NAME = 80;
export const MAX_QUESTION = 500;
export const MAX_SKILL_NAME = 60;
export const MAX_SKILLS = 20;
export const UNDO_LIMIT = 50;

export const MODES: SelectionMode[] = ['balanced', 'shuffle', 'random', 'teacher'];

export const DEFAULT_SELECTION_SETTINGS: SelectionSettings = {
  aliasMode: 'alias',
  timerSeconds: 0,
  noImmediateRepeat: true,
  participationGoal: 0,
  question: '',
  complexMode: false,
};

export const EMPTY_TIMER: TimerState = {
  durationSeconds: 0,
  elapsedMs: 0,
  running: false,
  startedAtMono: null,
};

function isValidMode(mode: unknown): mode is SelectionMode {
  return mode === 'balanced' || mode === 'shuffle' || mode === 'random' || mode === 'teacher';
}

function isAliasMode(value: unknown): value is AliasMode {
  return value === 'alias' || value === 'name' || value === 'initials';
}

/** Roster order is frozen in the snapshot. No locale-dependent sorting is used. */
export function rosterInOrder(roster: readonly RosterEntry[]): RosterEntry[] {
  return roster.slice().sort((a, b) => a.order - b.order);
}

export function entryFor(session: Session, pupilId: string): RosterEntry | undefined {
  return session.rosterSnapshot.find((entry) => entry.id === pupilId);
}

/**
 * Eligibility is intentionally narrow: enabled in the session snapshot, marked
 * present, and not temporarily paused. Nothing is inferred from a name.
 */
export function isEligible(session: Session, entry: RosterEntry): boolean {
  return entry.enabled && session.attendance[entry.id] !== 'absent' && !session.pausedIds.includes(entry.id);
}

export function eligible(session: Session): RosterEntry[] {
  return rosterInOrder(session.rosterSnapshot).filter((entry) => isEligible(session, entry));
}

export function eligibleIds(session: Session): string[] {
  return eligible(session).map((entry) => entry.id);
}

function cloneDraw(session: Session): DrawState {
  return {
    counts: { ...session.counts },
    lastInvitedId: session.lastInvitedId,
    rngState: session.rngState,
    bag: session.bag.slice(),
    cycleServed: session.cycleServed.slice(),
    cycle: session.cycle,
  };
}

function applyDraw(session: Session, state: DrawState): Session {
  return {
    ...session,
    counts: { ...state.counts },
    lastInvitedId: state.lastInvitedId,
    rngState: state.rngState,
    bag: state.bag.slice(),
    cycleServed: state.cycleServed.slice(),
    cycle: state.cycle,
  };
}

function nextRevision(session: Session): number {
  return session.revision + 1;
}

function appendLog(session: Session, kind: SessionLogEntry['kind'], detail: string, revision: number, now: string): SessionLogEntry[] {
  return [...session.log, { id: newId(), kind, detail, createdAt: now, revision }];
}

function ensureBag(session: Session, state: DrawState): DrawState {
  const eligibleSet = new Set(eligibleIds(session));
  // Keep only still-eligible pupils who are already in the bag, in bag order.
  const kept = state.bag.filter((id) => eligibleSet.has(id));
  const alreadyQueued = new Set(kept);
  const alreadyServed = new Set(state.cycleServed);
  const additions = rosterInOrder(session.rosterSnapshot)
    .map((entry) => entry.id)
    .filter((id) => eligibleSet.has(id) && !alreadyQueued.has(id) && !alreadyServed.has(id));
  if (additions.length === 0) {
    return { ...state, bag: kept };
  }
  // Newly eligible pupils join the remaining bag exactly once, in a seeded order.
  const shuffled = shuffleWithRng(additions, state.rngState);
  return { ...state, bag: [...kept, ...shuffled.items], rngState: shuffled.state };
}

function shuffledCycle(session: Session, rngState: number): { bag: string[]; rngState: number } {
  const ids = eligibleIds(session);
  const shuffled = shuffleWithRng(ids, rngState);
  const bag = shuffled.items;
  // Avoid an immediate repeat at a cycle boundary when another pupil exists.
  if (bag.length > 1 && session.lastInvitedId && bag[0] === session.lastInvitedId) {
    const swapWith = bag.length - 1;
    const first = bag[0] as string;
    bag[0] = bag[swapWith] as string;
    bag[swapWith] = first;
  }
  return { bag, rngState: shuffled.state };
}

/**
 * Propose a draw. Nothing is counted until commitOutcome is called. The
 * returned session contains exactly one pending draw and freezes both the
 * pre-draw state (for cancel) and the post-draw RNG/bag/cycle state.
 *
 * teacherPupilId is required only in teacher mode. Manual choices are always
 * recorded with mode "teacher"; they are never presented as random.
 */
export function proposeDraw(session: Session, teacherPupilId?: string): ProposalResult {
  if (session.status !== 'active') return { ok: false, reason: 'inactive' };
  if (session.pending) return { ok: false, reason: 'pending' };
  const eligibleEntries = eligible(session);
  if (eligibleEntries.length === 0) return { ok: false, reason: 'no-eligible' };

  const preDraw = cloneDraw(session);
  let postDraw: DrawState;
  let pupilId: string;
  let rngState = preDraw.rngState;

  if (session.mode === 'teacher') {
    if (!teacherPupilId) return { ok: false, reason: 'teacher-required' };
    const chosen = eligibleEntries.find((entry) => entry.id === teacherPupilId);
    if (!chosen) {
      return {
        ok: false,
        reason: entryFor(session, teacherPupilId) ? 'not-eligible' : 'unknown-pupil',
      };
    }
    pupilId = chosen.id;
    postDraw = { ...preDraw, counts: { ...preDraw.counts }, bag: preDraw.bag.slice(), cycleServed: preDraw.cycleServed.slice(), lastInvitedId: pupilId };
  } else if (session.mode === 'balanced') {
    const counts = preDraw.counts;
    const minimum = Math.min(...eligibleEntries.map((entry) => counts[entry.id] ?? 0));
    let candidates = eligibleEntries.filter((entry) => (counts[entry.id] ?? 0) === minimum);
    // Disclosed rule: exclude the previous pupil only when another pupil also
    // has the minimum count. Under fixed eligibility this keeps spread <= 1.
    if (preDraw.lastInvitedId && candidates.length > 1) {
      const withoutPrevious = candidates.filter((entry) => entry.id !== preDraw.lastInvitedId);
      if (withoutPrevious.length > 0) candidates = withoutPrevious;
    }
    const step = boundedInt(preDraw.rngState, candidates.length);
    rngState = step.state;
    pupilId = (candidates[step.value] as RosterEntry).id;
    postDraw = {
      ...preDraw,
      counts: { ...preDraw.counts },
      bag: preDraw.bag.slice(),
      cycleServed: preDraw.cycleServed.slice(),
      rngState,
      lastInvitedId: pupilId,
    };
  } else if (session.mode === 'random') {
    let candidates = eligibleEntries;
    if (session.settings.noImmediateRepeat && preDraw.lastInvitedId && candidates.length > 1) {
      const withoutPrevious = candidates.filter((entry) => entry.id !== preDraw.lastInvitedId);
      if (withoutPrevious.length > 0) candidates = withoutPrevious;
    }
    const step = boundedInt(preDraw.rngState, candidates.length);
    rngState = step.state;
    pupilId = (candidates[step.value] as RosterEntry).id;
    postDraw = {
      ...preDraw,
      counts: { ...preDraw.counts },
      bag: preDraw.bag.slice(),
      cycleServed: preDraw.cycleServed.slice(),
      rngState,
      lastInvitedId: pupilId,
    };
  } else {
    // Shuffle bag. A served pupil is never re-added during the same cycle.
    const withBag = ensureBag(session, preDraw);
    if (withBag.bag.length === 0) {
      return { ok: false, reason: 'cycle-complete' };
    }
    pupilId = withBag.bag[0] as string;
    postDraw = {
      ...withBag,
      counts: { ...withBag.counts },
      bag: withBag.bag.slice(1),
      cycleServed: withBag.cycleServed.includes(pupilId)
        ? withBag.cycleServed.slice()
        : [...withBag.cycleServed, pupilId],
      lastInvitedId: pupilId,
    };
  }

  const now = nowIso();
  const pending: PendingDraw = {
    pupilId,
    mode: session.mode,
    preDraw,
    postDraw,
    createdAt: now,
  };
  const revision = nextRevision(session);
  const next: Session = {
    ...session,
    pending,
    revision,
    updatedAt: now,
    log: appendLog(session, 'pending', `${session.mode}:${pupilId}`, revision, now),
  };
  return { ok: true, session: next, pending };
}

function undoSnapshot(session: Session): UndoSnapshot {
  return {
    attendance: { ...session.attendance },
    pausedIds: session.pausedIds.slice(),
    counts: { ...session.counts },
    lastInvitedId: session.lastInvitedId,
    rngState: session.rngState,
    bag: session.bag.slice(),
    cycleServed: session.cycleServed.slice(),
    cycle: session.cycle,
    eventCount: session.events.length,
    logCount: session.log.length,
  };
}

/**
 * Commit the pending draw as one invitation. invited, answered and pass all
 * count once; a pass never removes eligibility.
 */
export function commitOutcome(session: Session, outcome: Outcome): CommitResult {
  if (session.status !== 'active') return { ok: false, reason: 'inactive' };
  const pending = session.pending;
  if (!pending) return { ok: false, reason: 'no-pending' };
  if (outcome !== 'invited' && outcome !== 'answered' && outcome !== 'pass') {
    return { ok: false, reason: 'invalid-pending', details: ['Unknown outcome'] };
  }
  const entry = entryFor(session, pending.pupilId);
  if (!entry || !isValidMode(pending.mode) || pending.mode !== session.mode) {
    return { ok: false, reason: 'invalid-pending', details: ['Pending pupil or mode does not match this session'] };
  }
  const now = nowIso();
  const revision = nextRevision(session);
  const base = pending.postDraw;
  const counts = { ...base.counts, [pending.pupilId]: (base.counts[pending.pupilId] ?? 0) + 1 };
  const snapshot = undoSnapshot(session);
  const undoStack = [
    ...session.undoStack,
    { state: snapshot, label: `${pending.mode}:${pending.pupilId}:${outcome}`, createdAt: now },
  ].slice(-UNDO_LIMIT);
  const events = [
    ...session.events,
    {
      id: newId(),
      pupilId: pending.pupilId,
      kind: outcome,
      mode: pending.mode,
      sequence: session.events.length + 1,
      createdAt: now,
    },
  ];
  const next: Session = applyDraw(
    {
      ...session,
      events,
      undoStack,
      pending: null,
      revision,
      updatedAt: now,
    },
    { ...base, counts },
  );
  next.log = appendLog(session, 'commit', `${pending.mode}:${pending.pupilId}:${outcome}`, revision, now);
  return { ok: true, session: next };
}

/** Cancel without an invitation and restore the exact pre-draw RNG/bag state. */
export function cancelDraw(session: Session): SimpleResult {
  const pending = session.pending;
  if (!pending) return { ok: false, reason: 'no-pending' };
  const now = nowIso();
  const revision = nextRevision(session);
  const next: Session = applyDraw(
    {
      ...session,
      pending: null,
      revision,
      updatedAt: now,
      log: appendLog(session, 'cancel', `${pending.mode}:${pending.pupilId}`, revision, now),
    },
    pending.preDraw,
  );
  return { ok: true, session: next };
}

export interface EligibilityChange {
  pupilId: string;
  attendance?: AttendanceStatus;
  paused?: boolean;
  enabled?: boolean;
}

/**
 * Change attendance, pause state or enabled state. Any pending draw is
 * cancelled first and never becomes an invitation. The pre-draw RNG/bag state
 * is restored, then the eligibility change is applied.
 */
export function updateEligibility(session: Session, change: EligibilityChange): SimpleResult {
  if (session.status !== 'active') return { ok: false, reason: 'inactive' };
  const entry = entryFor(session, change.pupilId);
  if (!entry) return { ok: false, reason: 'unknown-pupil' };
  if (change.attendance !== undefined && change.attendance !== 'present' && change.attendance !== 'absent') {
    return { ok: false, reason: 'invalid-attendance' };
  }
  let working = session;
  let cancelledPending: PendingDraw | null = null;
  if (session.pending) {
    cancelledPending = session.pending;
    working = applyDraw({ ...session, pending: null }, session.pending.preDraw);
  }
  const now = nowIso();
  const revision = nextRevision(session);
  const attendance = { ...working.attendance };
  const details: string[] = [];
  if (change.attendance) {
    attendance[change.pupilId] = change.attendance;
    details.push(`attendance=${change.attendance}`);
  }
  let pausedIds = working.pausedIds.slice();
  if (change.paused !== undefined) {
    pausedIds = change.paused
      ? Array.from(new Set([...pausedIds, change.pupilId]))
      : pausedIds.filter((id) => id !== change.pupilId);
    details.push(`paused=${String(change.paused)}`);
  }
  let rosterSnapshot = working.rosterSnapshot;
  if (change.enabled !== undefined) {
    rosterSnapshot = working.rosterSnapshot.map((item) =>
      item.id === change.pupilId ? { ...item, enabled: change.enabled as boolean } : item,
    );
    details.push(`enabled=${String(change.enabled)}`);
  }
  if (details.length === 0) return { ok: false, reason: 'no-change' };

  let log = session.log;
  if (cancelledPending) {
    log = [...log, { id: newId(), kind: 'cancel', detail: `auto:${cancelledPending.mode}:${cancelledPending.pupilId}`, createdAt: now, revision }];
  }
  log = [...log, { id: newId(), kind: 'eligibility-change', detail: `${change.pupilId}:${details.join(',')}`, createdAt: now, revision }];

  // Remove newly ineligible pupils from the shuffle bag immediately so the
  // remaining bag is observable and valid even before the next draw.
  const nextWorking: Session = { ...working, attendance, pausedIds, rosterSnapshot, pending: null };
  const eligibleSet = new Set(eligibleIds(nextWorking));
  const bag = working.bag.filter((id) => eligibleSet.has(id));
  const next: Session = {
    ...nextWorking,
    bag,
    revision,
    updatedAt: now,
    log,
  };
  return { ok: true, session: next };
}

/**
 * Undo the last committed invitation transaction. One atomic step removes the
 * last event, restores counters, bag, cycle and eligibility state, and adds an
 * explicit private undo log entry. Undo is bounded to the last 50 commits.
 */
export function undo(session: Session): SimpleResult {
  if (session.status !== 'active') return { ok: false, reason: 'inactive' };
  const last = session.undoStack[session.undoStack.length - 1];
  if (!last) return { ok: false, reason: 'nothing-to-undo' };
  const now = nowIso();
  const revision = nextRevision(session);
  const state = last.state;
  const next: Session = {
    ...session,
    attendance: { ...state.attendance },
    pausedIds: state.pausedIds.slice(),
    counts: { ...state.counts },
    lastInvitedId: state.lastInvitedId,
    rngState: state.rngState,
    bag: state.bag.slice(),
    cycleServed: state.cycleServed.slice(),
    cycle: state.cycle,
    events: session.events.slice(0, state.eventCount),
    pending: null,
    undoStack: session.undoStack.slice(0, -1),
    revision,
    updatedAt: now,
    log: appendLog(session, 'undo', last.label, revision, now),
  };
  // If something was undone after an unexpected log mutation, never erase
  // history silently: only trim to the recorded explicit entry boundary.
  if (state.logCount <= session.log.length) {
    next.log = [...session.log.slice(0, state.logCount), ...next.log.slice(-1)];
  }
  return { ok: true, session: next };
}

/** Changing modes preserves every invitation, count and event. */
export function setMode(session: Session, mode: SelectionMode): ModeResult {
  if (session.status !== 'active') return { ok: false, reason: 'inactive' };
  if (!isValidMode(mode)) return { ok: false, reason: 'invalid-mode' };
  if (session.pending) return { ok: false, reason: 'pending' };
  if (session.mode === mode) return { ok: true, session };
  const now = nowIso();
  const revision = nextRevision(session);
  let next: Session = {
    ...session,
    mode,
    revision,
    updatedAt: now,
    log: appendLog(session, 'mode-change', `${session.mode}->${mode}`, revision, now),
  };
  if (mode === 'shuffle') {
    const eligibleSet = new Set(eligibleIds(session));
    if (session.bag.length === 0 && session.cycleServed.length === 0) {
      // First shuffle cycle for this session: begin it explicitly and preserve counts.
      const fresh = shuffledCycle(session, session.rngState);
      // The first shuffle cycle is cycle 1 when no shuffle cycle has run yet.
      const cycle = session.cycleServed.length === 0 && session.cycle === 1 ? 1 : session.cycle + 1;
      next = {
        ...next,
        cycle,
        cycleServed: [],
        bag: fresh.bag,
        rngState: fresh.rngState,
        log: [...next.log, { id: newId(), kind: 'cycle-new', detail: `cycle=${cycle}`, createdAt: now, revision }],
      };
    } else {
      next = {
        ...next,
        bag: session.bag.filter((id) => eligibleSet.has(id)),
        cycleServed: session.cycleServed.filter((id) => entryFor(session, id) !== undefined),
      };
    }
  }
  return { ok: true, session: next };
}

/** Explicitly begin a new shuffle cycle after the current bag is exhausted. */
export function startNewCycle(session: Session): SimpleResult {
  if (session.status !== 'active') return { ok: false, reason: 'inactive' };
  if (session.mode !== 'shuffle') return { ok: false, reason: 'not-shuffle-mode' };
  if (session.pending) return { ok: false, reason: 'pending' };
  const withBag = ensureBag(session, cloneDraw(session));
  if (withBag.bag.length > 0) return { ok: false, reason: 'cycle-not-exhausted' };
  if (eligible(session).length === 0) return { ok: false, reason: 'no-eligible' };
  const now = nowIso();
  const revision = nextRevision(session);
  const cycle = session.cycle + 1;
  const fresh = shuffledCycle(session, withBag.rngState);
  const next: Session = {
    ...session,
    cycle,
    cycleServed: [],
    bag: fresh.bag,
    rngState: fresh.rngState,
    revision,
    updatedAt: now,
    log: appendLog(session, 'cycle-new', `cycle=${cycle}`, revision, now),
  };
  return { ok: true, session: next };
}

/**
 * Replace the random stream. In shuffle mode the remaining eligible, unserved
 * pupils are reshuffled. Passing an explicit seed makes the next results
 * reproducible from this point; omitting it draws a fresh cryptographic seed.
 */
export function reshuffle(session: Session, explicitSeed?: number): SimpleResult {
  if (session.status !== 'active') return { ok: false, reason: 'inactive' };
  if (session.pending) return { ok: false, reason: 'pending' };
  let seed: number;
  if (explicitSeed === undefined) {
    seed = randomSeed();
  } else {
    const valid = toUint32(explicitSeed);
    if (valid === null) return { ok: false, reason: 'invalid-seed' };
    seed = valid;
  }
  const now = nowIso();
  const revision = nextRevision(session);
  let working: Session = { ...session };
  if (session.mode === 'shuffle') {
    const eligibleSet = new Set(eligibleIds(session));
    const served = new Set(session.cycleServed);
    const remaining = rosterInOrder(session.rosterSnapshot)
      .map((entry) => entry.id)
      .filter((id) => eligibleSet.has(id) && !served.has(id));
    const result = shuffleWithRng(remaining, seed);
    const bag = result.items;
    if (bag.length > 1 && session.lastInvitedId && bag[0] === session.lastInvitedId) {
      const first = bag[0] as string;
      bag[0] = bag[bag.length - 1] as string;
      bag[bag.length - 1] = first;
    }
    working = { ...working, bag, rngState: result.state };
  } else {
    working = { ...working, rngState: seed >>> 0 };
  }
  const next: Session = {
    ...working,
    seed,
    revision,
    updatedAt: now,
    log: appendLog(session, 'reshuffle', `seed=${seed}`, revision, now),
  };
  return { ok: true, session: next };
}

export function validateSettingsPatch(patch: Partial<SelectionSettings>): string[] {
  const errors: string[] = [];
  if (patch.aliasMode !== undefined && !isAliasMode(patch.aliasMode)) errors.push('aliasMode');
  if (patch.timerSeconds !== undefined) {
    if (!Number.isInteger(patch.timerSeconds) || (patch.timerSeconds !== 0 && (patch.timerSeconds < 5 || patch.timerSeconds > 180))) {
      errors.push('timerSeconds');
    }
  }
  if (patch.noImmediateRepeat !== undefined && typeof patch.noImmediateRepeat !== 'boolean') errors.push('noImmediateRepeat');
  if (patch.participationGoal !== undefined) {
    if (!Number.isInteger(patch.participationGoal) || patch.participationGoal < 0 || patch.participationGoal > 5) errors.push('participationGoal');
  }
  if (patch.question !== undefined) {
    if (typeof patch.question !== 'string' || Array.from(patch.question).length > MAX_QUESTION) errors.push('question');
  }
  if (patch.complexMode !== undefined && typeof patch.complexMode !== 'boolean') errors.push('complexMode');
  return errors;
}

/** Update teacher settings. Draw-shaping settings are locked while a draw is pending. */
export function updateSettings(session: Session, patch: Partial<SelectionSettings>): SimpleResult {
  if (session.status !== 'active') return { ok: false, reason: 'inactive' };
  const errors = validateSettingsPatch(patch);
  if (errors.length > 0) return { ok: false, reason: 'invalid-settings', details: errors };
  const shapeKeys: Array<keyof SelectionSettings> = ['aliasMode', 'timerSeconds', 'noImmediateRepeat', 'participationGoal', 'question'];
  const changesShape = shapeKeys.some((key) => patch[key] !== undefined && patch[key] !== session.settings[key]);
  if (changesShape && session.pending) return { ok: false, reason: 'pending' };
  const nextSettings: SelectionSettings = { ...session.settings, ...patch };
  if (patch.timerSeconds !== undefined && patch.timerSeconds !== session.settings.timerSeconds) {
    if (session.timer.running) return { ok: false, reason: 'timer-running' };
    nextSettings.timerSeconds = patch.timerSeconds;
  }
  const now = nowIso();
  const revision = nextRevision(session);
  let timer = session.timer;
  if (nextSettings.timerSeconds !== session.timer.durationSeconds && !session.timer.running) {
    timer = { ...EMPTY_TIMER, durationSeconds: nextSettings.timerSeconds };
  }
  const questionChanged = patch.question !== undefined && patch.question !== session.settings.question;
  const kind: SessionLogEntry['kind'] = questionChanged && Object.keys(patch).length === 1 ? 'question' : 'settings';
  const next: Session = {
    ...session,
    settings: nextSettings,
    timer,
    revision,
    updatedAt: now,
    log: appendLog(session, kind, Object.keys(patch).sort().join(','), revision, now),
  };
  return { ok: true, session: next };
}

export function startTimer(session: Session, nowMono: number): SimpleResult {
  const durationMs = session.timer.durationSeconds * 1000;
  if (durationMs <= 0) return { ok: false, reason: 'timer-off' };
  if (session.timer.running) return { ok: true, session };
  const now = nowIso();
  const elapsedMs = session.timer.elapsedMs >= durationMs ? 0 : session.timer.elapsedMs;
  const next: Session = {
    ...session,
    timer: { ...session.timer, elapsedMs, running: true, startedAtMono: nowMono },
    revision: nextRevision(session),
    updatedAt: now,
  };
  return { ok: true, session: next };
}

export function pauseTimer(session: Session, nowMono: number): SimpleResult {
  if (!session.timer.running) return { ok: true, session };
  const durationMs = session.timer.durationSeconds * 1000;
  const elapsed = session.timer.startedAtMono === null ? 0 : Math.max(0, nowMono - session.timer.startedAtMono);
  const now = nowIso();
  const next: Session = {
    ...session,
    timer: {
      ...session.timer,
      elapsedMs: Math.min(durationMs, session.timer.elapsedMs + elapsed),
      running: false,
      startedAtMono: null,
    },
    revision: nextRevision(session),
    updatedAt: now,
  };
  return { ok: true, session: next };
}

export function resetTimer(session: Session): SimpleResult {
  if (session.timer.running) return { ok: false, reason: 'timer-running' };
  const next: Session = {
    ...session,
    timer: { ...session.timer, elapsedMs: 0, startedAtMono: null },
    revision: nextRevision(session),
    updatedAt: nowIso(),
  };
  return { ok: true, session: next };
}

export function timerElapsedMs(timer: TimerState, nowMono: number): number {
  const durationMs = timer.durationSeconds * 1000;
  if (durationMs <= 0) return 0;
  if (!timer.running || timer.startedAtMono === null) return Math.min(durationMs, Math.max(0, timer.elapsedMs));
  return Math.min(durationMs, timer.elapsedMs + Math.max(0, nowMono - timer.startedAtMono));
}

/** Stop a running timer at the first reliable opportunity (for example on reload). */
export function pauseTimerIfRunning(session: Session, nowMono: number): Session {
  if (!session.timer.running) return session;
  const result = pauseTimer(session, nowMono);
  return result.ok ? result.session : session;
}

export function markEnded(session: Session): SimpleResult {
  if (session.pending) return { ok: false, reason: 'pending' };
  if (session.status === 'ended') return { ok: true, session };
  const now = nowIso();
  const revision = nextRevision(session);
  return {
    ok: true,
    session: {
      ...session,
      status: 'ended',
      timer: { ...session.timer, elapsedMs: timerElapsedMs(session.timer, 0), running: false, startedAtMono: null },
      revision,
      updatedAt: now,
      log: appendLog(session, 'end', 'session-ended', revision, now),
    },
  };
}

export function activeGoal(session: Session): number {
  return session.settings.participationGoal > 0 ? session.settings.participationGoal : 1;
}

/** Coverage counts eligible pupils who reached the goal. It is not an attainment measure. */
export function coverage(session: Session): { current: number; target: number; distinctInvited: number; eligibleCount: number } {
  const eligibleEntries = eligible(session);
  const target = activeGoal(session);
  const distinctInvited = eligibleEntries.filter((entry) => (session.counts[entry.id] ?? 0) >= 1).length;
  const current = eligibleEntries.filter((entry) => (session.counts[entry.id] ?? 0) >= target).length;
  return { current, target, distinctInvited, eligibleCount: eligibleEntries.length };
}

export function displayNameFor(session: Session, entry: RosterEntry, labels = initialLabels(session)): string {
  if (session.settings.aliasMode === 'name') return entry.displayName;
  if (session.settings.aliasMode === 'initials') return labels.get(entry.id) ?? deriveInitials(entry.displayName);
  return entry.alias;
}

function deriveInitials(displayName: string): string {
  const words = displayName.trim().split(/\s+/u).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return Array.from(words[0] as string).slice(0, 2).join('').toUpperCase();
  return words.map((word) => Array.from(word)[0] ?? '').join('').toUpperCase();
}

/** Initials are derived deterministically, and collisions get a stable seat suffix. */
export function initialLabels(session: Session): Map<string, string> {
  const entries = rosterInOrder(session.rosterSnapshot);
  const bases = entries.map((entry) => deriveInitials(entry.displayName));
  const totals = new Map<string, number>();
  for (const base of bases) totals.set(base, (totals.get(base) ?? 0) + 1);
  const seen = new Map<string, number>();
  const result = new Map<string, string>();
  entries.forEach((entry, index) => {
    const base = bases[index] as string;
    if ((totals.get(base) ?? 0) > 1) {
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      result.set(entry.id, `${base} ${n}`);
    } else {
      result.set(entry.id, base);
    }
  });
  return result;
}

/** Labels that would be ambiguous on the projector in the chosen alias mode. */
export function labelCollisions(session: Session, mode: AliasMode = session.settings.aliasMode): Array<{ label: string; count: number }> {
  if (mode === 'initials') return [];
  const labels = new Map<string, number>();
  for (const entry of rosterInOrder(session.rosterSnapshot)) {
    const label = mode === 'name' ? entry.displayName : entry.alias;
    labels.set(label, (labels.get(label) ?? 0) + 1);
  }
  return Array.from(labels.entries())
    .filter(([, count]) => count > 1)
    .map(([label, count]) => ({ label, count }));
}

/**
 * The only payload allowed into the projector route/window. It contains no
 * roster, counts by pupil, attendance, pause list, events or notes.
 */
export function buildPublicPayload(session: Session, nowMono: number, localeHint: 'en-GB' | 'zh-Hans' = 'en-GB'): PublicStagePayload {
  const selectedId = session.pending?.pupilId ?? session.lastInvitedId;
  const entry = selectedId ? entryFor(session, selectedId) : undefined;
  const stageProgress = coverage(session);
  return {
    sessionId: session.id,
    revision: session.revision,
    locale: localeHint,
    hasSelection: Boolean(entry),
    selectionKey: entry ? `${session.pending ? 'p' : 'c'}:${session.events.length}` : '',
    displayName: entry ? displayNameFor(session, entry) : '',
    question: session.settings.question,
    modeLabel: session.mode,
    progress: stageProgress,
    timer: {
      durationSeconds: session.timer.durationSeconds,
      elapsedMs: session.timer.elapsedMs,
      running: session.timer.running,
      startedAtMono: session.timer.startedAtMono,
    },
    neutralNext: false,
    reducedMotion: false,
  };
}

/** Validate the shape of an untrusted projector message before it is rendered. */
export function isPublicPayload(value: unknown): value is PublicStagePayload {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  if (typeof v.sessionId !== 'string' || typeof v.displayName !== 'string' || typeof v.question !== 'string') return false;
  if (typeof v.selectionKey !== 'string' || !/^[pc]:\d+$|^$/.test(v.selectionKey)) return false;
  if (v.locale !== 'en-GB' && v.locale !== 'zh-Hans') return false;
  if (typeof v.hasSelection !== 'boolean' || typeof v.revision !== 'number' || typeof v.reducedMotion !== 'boolean') return false;
  if (!isValidMode(v.modeLabel) || typeof v.progress !== 'object' || v.progress === null) return false;
  if (typeof v.timer !== 'object' || v.timer === null) return false;
  return Array.from(v.displayName as string).length <= MAX_NAME && Array.from(v.question as string).length <= MAX_QUESTION;
}

export function createSession(cls: ClassRoom, seed?: number): Session {
  const now = nowIso();
  const sessionSeed = seed === undefined ? randomSeed() : (toUint32(seed) ?? randomSeed());
  const rosterSnapshot: RosterEntry[] = cls.pupils.map((pupil, index) => ({
    id: pupil.id,
    displayName: pupil.displayName,
    alias: pupil.alias,
    enabled: pupil.enabled,
    order: index,
  }));
  const attendance: Record<string, AttendanceStatus> = {};
  const counts: Record<string, number> = {};
  for (const entry of rosterSnapshot) {
    attendance[entry.id] = 'present';
    counts[entry.id] = 0;
  }
  const revision = 1;
  return {
    id: newId(),
    classId: cls.id,
    classTitle: cls.title,
    rosterSnapshot,
    attendance,
    pausedIds: [],
    mode: 'balanced',
    seed: sessionSeed,
    rngState: sessionSeed,
    bag: [],
    cycleServed: [],
    cycle: 1,
    counts,
    lastInvitedId: null,
    pending: null,
    events: [],
    undoStack: [],
    settings: { ...DEFAULT_SELECTION_SETTINGS },
    timer: { ...EMPTY_TIMER },
    status: 'active',
    revision,
    createdAt: now,
    updatedAt: now,
    log: [{ id: newId(), kind: 'session-start', detail: `seed=${sessionSeed}`, createdAt: now, revision }],
    schemaVersion: 1,
  };
}

/**
 * Keep the active session's roster snapshot aligned with edits to its class.
 * Historical sessions are never touched. A pending draw is cancelled if the
 * roster change could affect eligibility. Existing counts are preserved.
 */
export function syncSessionWithClass(session: Session, cls: ClassRoom): Session {
  if (session.status !== 'active' || session.classId !== cls.id) return session;
  if (session.classTitle === cls.title) {
    // Title-only changes need no snapshot rebuild; fall through only when pupils differ.
  }
  const byId = new Map(session.rosterSnapshot.map((entry) => [entry.id, entry]));
  const classIds = new Set(cls.pupils.map((pupil) => pupil.id));
  const hasHistory = new Set([...session.events.map((event) => event.pupilId), ...Object.entries(session.counts).filter(([, n]) => n > 0).map(([id]) => id), ...(session.lastInvitedId ? [session.lastInvitedId] : [])]);
  let changed = session.classTitle !== cls.title;
  const nextRoster: RosterEntry[] = [];
  let nextOrder = 0;

  // Preserve existing snapshot order and stable IDs; update names, labels and enabled.
  for (const entry of rosterInOrder(session.rosterSnapshot)) {
    const pupil = cls.pupils.find((candidate) => candidate.id === entry.id);
    if (pupil) {
      if (pupil.displayName !== entry.displayName || pupil.alias !== entry.alias || pupil.enabled !== entry.enabled) changed = true;
      nextRoster.push({ ...entry, displayName: pupil.displayName, alias: pupil.alias, enabled: pupil.enabled, order: nextOrder });
      nextOrder += 1;
    } else if (hasHistory.has(entry.id)) {
      // A removed pupil with recorded history stays as an ineligible snapshot entry.
      if (entry.enabled) changed = true;
      nextRoster.push({ ...entry, enabled: false, order: nextOrder });
      nextOrder += 1;
    } else {
      changed = true;
    }
  }
  // Append pupils added to the class since the session began.
  for (const pupil of cls.pupils) {
    if (byId.has(pupil.id)) continue;
    nextRoster.push({ ...pupil, order: nextOrder });
    nextOrder += 1;
    changed = true;
  }
  if (!changed) return session;

  const now = nowIso();
  const revision = nextRevision(session);
  let working: Session = session;
  let log = session.log;
  if (session.pending) {
    working = applyDraw({ ...working, pending: null }, session.pending.preDraw);
    log = [...log, { id: newId(), kind: 'cancel', detail: `auto:${session.pending.mode}:${session.pending.pupilId}`, createdAt: now, revision }];
  }
  const rosterIds = new Set(nextRoster.map((entry) => entry.id));
  const attendance = { ...working.attendance };
  const counts = { ...working.counts };
  for (const entry of nextRoster) {
    if (attendance[entry.id] === undefined) attendance[entry.id] = 'present';
    if (counts[entry.id] === undefined) counts[entry.id] = 0;
  }
  const eligibleSet = new Set(nextRoster.filter((entry) => isEligible({ ...working, rosterSnapshot: nextRoster, attendance }, entry)).map((e) => e.id));
  return {
    ...working,
    classTitle: cls.title,
    rosterSnapshot: nextRoster,
    attendance,
    counts,
    pausedIds: working.pausedIds.filter((id) => rosterIds.has(id)),
    bag: working.bag.filter((id) => eligibleSet.has(id) && rosterIds.has(id)),
    cycleServed: working.cycleServed.filter((id) => rosterIds.has(id)),
    pending: null,
    revision,
    updatedAt: now,
    log: [...log, { id: newId(), kind: 'eligibility-change', detail: 'roster-sync', createdAt: now, revision }],
  };
}

export function newSkill(name: string): Skill | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  return { id: newId(), name: trimmed, createdAt: nowIso() };
}

export function pupilLabel(pupil: Pick<Pupil, 'displayName' | 'alias'>, aliasMode: AliasMode = 'alias'): string {
  return aliasMode === 'name' ? pupil.displayName : pupil.alias;
}
