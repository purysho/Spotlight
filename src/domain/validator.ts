import type { RosterEntry, SelectionMode, Session } from './types';

/**
 * Independent validator. It intentionally does NOT import the selector, PRNG
 * or transaction functions from engine.ts. Everything here is recomputed from
 * the session's roster snapshot, events, pending draw and private log.
 */
export interface ValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

const MODES: readonly SelectionMode[] = ['balanced', 'shuffle', 'random', 'teacher'];
const OUTCOMES = ['invited', 'answered', 'pass'] as const;

function isMode(value: unknown): value is SelectionMode {
  return typeof value === 'string' && (MODES as readonly string[]).includes(value);
}

function isUint32(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff;
}

function unique<T>(values: readonly T[]): boolean {
  return new Set(values).size === values.length;
}

export function validateSession(session: Session): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!session || typeof session !== 'object') {
    return { ok: false, errors: ['Session is not an object'], warnings };
  }
  if (session.schemaVersion !== 1) errors.push('Unsupported schemaVersion');
  if (session.status !== 'active' && session.status !== 'ended') errors.push('Invalid session status');
  if (!isMode(session.mode)) errors.push('Invalid selection mode');
  if (!isUint32(session.seed)) errors.push('Seed must be an unsigned 32-bit integer');
  if (!isUint32(session.rngState)) errors.push('RNG state must be an unsigned 32-bit integer');
  if (!Number.isInteger(session.cycle) || session.cycle < 1) errors.push('Cycle must be a positive integer');
  if (!Number.isInteger(session.revision) || session.revision < 1) errors.push('Revision must be a positive integer');

  const roster: RosterEntry[] = Array.isArray(session.rosterSnapshot) ? session.rosterSnapshot.slice().sort((a, b) => a.order - b.order) : [];
  if (!Array.isArray(session.rosterSnapshot)) errors.push('Roster snapshot is missing');
  if (roster.length > 150) errors.push('Roster snapshot exceeds 150 pupils');
  const ids = roster.map((entry) => entry.id);
  if (!unique(ids)) errors.push('Duplicate pupil IDs in roster snapshot');
  if (!unique(roster.map((entry) => entry.order))) errors.push('Duplicate roster order values');
  if (roster.some((entry, index) => entry.order !== index)) errors.push('Roster order is not a stable contiguous sequence');
  const idSet = new Set(ids);
  const byId = new Map(roster.map((entry) => [entry.id, entry]));

  // Attendance and pause state.
  for (const [pupilId, status] of Object.entries(session.attendance ?? {})) {
    if (!idSet.has(pupilId)) errors.push(`Attendance references unknown pupil ${pupilId}`);
    if (status !== 'present' && status !== 'absent') errors.push(`Invalid attendance value for ${pupilId}`);
  }
  if (!unique(session.pausedIds ?? [])) errors.push('Duplicate pupil ID in paused list');
  for (const pupilId of session.pausedIds ?? []) {
    if (!idSet.has(pupilId)) errors.push(`Paused list references unknown pupil ${pupilId}`);
  }
  const isEligibleNow = (entry: RosterEntry): boolean =>
    entry.enabled && session.attendance[entry.id] !== 'absent' && !session.pausedIds.includes(entry.id);
  const eligibleNow = roster.filter(isEligibleNow).map((entry) => entry.id);
  const eligibleSetNow = new Set(eligibleNow);

  // Counts are recomputed from the event log, never trusted from state.
  const fromEvents: Record<string, number> = {};
  for (const id of ids) fromEvents[id] = 0;
  if (!Array.isArray(session.events)) {
    errors.push('Event log is missing');
  } else {
    session.events.forEach((event, index) => {
      if (event.sequence !== index + 1) errors.push(`Event sequence mismatch at index ${index}`);
      if (!idSet.has(event.pupilId)) errors.push(`Event ${event.sequence} references a pupil outside the roster snapshot`);
      if (!isMode(event.mode)) errors.push(`Event ${event.sequence} has an invalid mode`);
      if (!(OUTCOMES as readonly string[]).includes(event.kind)) errors.push(`Event ${event.sequence} has an invalid outcome`);
      fromEvents[event.pupilId] = (fromEvents[event.pupilId] ?? 0) + 1;
    });
  }
  for (const [pupilId, count] of Object.entries(session.counts ?? {})) {
    if (!idSet.has(pupilId)) errors.push(`Counts reference unknown pupil ${pupilId}`);
    if (!Number.isInteger(count) || count < 0) errors.push(`Negative or non-integer count for ${pupilId}`);
    if (count !== (fromEvents[pupilId] ?? 0)) {
      errors.push(`Count for ${pupilId} is ${String(count)} but the event log contains ${fromEvents[pupilId] ?? 0}`);
    }
  }
  for (const id of ids) {
    if ((session.counts[id] ?? 0) !== (fromEvents[id] ?? 0)) {
      if (!(id in (session.counts ?? {}))) errors.push(`No count entry for pupil ${id}`);
    }
  }
  const totalFromCounts = Object.values(session.counts ?? {}).reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0);
  if (totalFromCounts !== (session.events?.length ?? 0)) {
    errors.push(`Total counts (${totalFromCounts}) do not equal committed invitations (${session.events?.length ?? 0})`);
  }

  // Bag and cycle membership.
  if (!Array.isArray(session.bag)) errors.push('Shuffle bag is missing');
  if (!Array.isArray(session.cycleServed)) errors.push('Cycle-served list is missing');
  const bag = session.bag ?? [];
  const served = session.cycleServed ?? [];
  if (!unique(bag)) errors.push('Shuffle bag contains duplicate pupil IDs');
  if (!unique(served)) errors.push('Cycle-served list contains duplicate pupil IDs');
  for (const id of bag) {
    if (!idSet.has(id)) errors.push(`Shuffle bag contains unknown pupil ${id}`);
    else if (!eligibleSetNow.has(id)) errors.push(`Shuffle bag contains ineligible pupil ${id}`);
    if (served.includes(id)) errors.push(`Pupil ${id} is both served in this cycle and still in the bag`);
  }
  for (const id of served) {
    if (!idSet.has(id)) errors.push(`Cycle-served list contains unknown pupil ${id}`);
    else if ((fromEvents[id] ?? 0) < 1) errors.push(`Pupil ${id} is marked served but has no committed invitation`);
  }
  if (session.mode !== 'shuffle' && (bag.length > 0 || served.length > 0)) {
    // Retaining a pause bag across mode switches is allowed; no error.
  }

  // Pending draw invariants.
  if (session.pending) {
    if (session.status !== 'active') errors.push('Ended session cannot hold a pending draw');
    const pending = session.pending;
    if (!idSet.has(pending.pupilId)) errors.push('Pending draw references a pupil outside the roster snapshot');
    if (!isMode(pending.mode) || pending.mode !== session.mode) errors.push('Pending draw mode does not match the session mode');
    if (session.pending && !eligibleSetNow.has(pending.pupilId)) errors.push('Pending draw pupil is not currently eligible');
    const pre = pending.preDraw;
    const post = pending.postDraw;
    if (!pre || !post) {
      errors.push('Pending draw is missing frozen state');
    } else {
      if (pre.lastInvitedId !== session.lastInvitedId) errors.push('Pending pre-draw lastInvitedId differs from current state');
      if (pre.rngState !== session.rngState) errors.push('Pending pre-draw RNG differs from current state');
      if (pre.bag.join('|') !== session.bag.join('|')) errors.push('Pending pre-draw bag differs from current state');
      if (pre.cycleServed.join('|') !== session.cycleServed.join('|')) errors.push('Pending pre-draw served list differs from current state');
      if (pre.cycle !== session.cycle) errors.push('Pending pre-draw cycle differs from current state');
      if (JSON.stringify(pre.counts) !== JSON.stringify(session.counts)) errors.push('Pending pre-draw counts differ from current state');
      if (post.lastInvitedId !== pending.pupilId) errors.push('Pending post-draw lastInvitedId must be the selected pupil');
      if (JSON.stringify(pre.counts) !== JSON.stringify(post.counts)) errors.push('Pending draw must not change counts before commit');
      if (!isUint32(post.rngState)) errors.push('Pending post-draw RNG state is invalid');
      if (pending.mode === 'teacher' || pending.mode === 'shuffle') {
        if (post.rngState !== pre.rngState) errors.push(`Pending ${pending.mode} draw must not consume PRNG state`);
      } else if (pre.counts) {
        // A seeded PRNG step must change state for a non-degenerate selection in random modes.
        const eligibleCount = eligibleNow.length;
        if (eligibleCount > 1 && post.rngState === pre.rngState) errors.push(`Pending ${pending.mode} draw did not advance the PRNG state`);
      }
    }
  }

  // Bounded undo history.
  if (!Array.isArray(session.undoStack)) errors.push('Undo stack is missing');
  else if (session.undoStack.length > 50) errors.push('Undo stack exceeds the 50-commit limit');

  // Private log replay: commits must match events and must occur only while eligible.
  if (!Array.isArray(session.log)) {
    errors.push('Private session log is missing');
  } else {
    // Each pupil's eligibility is tracked from three independent flags. The
    // session starts with everyone present, unpaused and enabled as recorded
    // in the roster snapshot.
    const replayState = new Map<string, { enabled: boolean; absent: boolean; paused: boolean }>();
    for (const entry of roster) replayState.set(entry.id, { enabled: entry.enabled, absent: false, paused: false });
    // A roster sync can add or remove pupils mid-session. It is logged, but the
    // compact log does not carry the full before/after roster, so eligibility
    // replay is conservative for the whole session when one occurred.
    let eligibilityUnknown = session.log.some(
      (entry) => entry.kind === 'eligibility-change' && (entry.detail === 'roster-sync' || entry.detail.endsWith(':roster-sync')),
    );
    let eventIndex = 0;
    for (const log of session.log) {
      if (log.kind === 'eligibility-change') {
        if (log.detail === 'roster-sync' || log.detail.endsWith(':roster-sync')) {
          // Roster import/removal or a class sync while a session is active
          // cannot be replayed from the compact log alone; later eligibility
          // checks are skipped rather than guessed.
          eligibilityUnknown = true;
        } else {
          const colon = log.detail.indexOf(':');
          const pupilId = colon >= 0 ? log.detail.slice(0, colon) : log.detail;
          const tokens = colon >= 0 ? log.detail.slice(colon + 1).split(',') : [];
          const state = replayState.get(pupilId);
          if (!state) {
            eligibilityUnknown = true;
          } else {
            for (const token of tokens) {
              if (token === 'attendance=absent') state.absent = true;
              else if (token === 'attendance=present') state.absent = false;
              else if (token === 'paused=true') state.paused = true;
              else if (token === 'paused=false') state.paused = false;
              else if (token === 'enabled=true') state.enabled = true;
              else if (token === 'enabled=false') state.enabled = false;
            }
          }
        }
      }
      if (log.kind === 'commit') {
        const [mode, pupilId, outcome] = log.detail.split(':');
        const event = session.events?.[eventIndex];
        eventIndex += 1;
        if (!event) {
          errors.push('Commit log entry has no matching event');
          continue;
        }
        if (event.mode !== mode || event.pupilId !== pupilId || event.kind !== outcome) {
          errors.push(`Commit log and event ${event.sequence} disagree`);
        }
        if (!eligibilityUnknown) {
          const state = pupilId ? replayState.get(pupilId) : undefined;
          if (!state || !state.enabled || state.absent || state.paused) {
            errors.push(`Event ${event.sequence} selected pupil ${pupilId} outside the replayed eligible set`);
          }
        }
      }
    }
    if (eventIndex !== (session.events?.length ?? 0)) errors.push('Private log commit count does not match the event log');
  }

  // Balanced spread bound: only claim it when eligibility never changed and
  // there were no manual selections or mode switches.
  const cleanForSpread =
    session.mode === 'balanced' &&
    session.events.length > 0 &&
    session.events.every((event) => event.mode === 'balanced') &&
    !session.log.some((entry) => entry.kind === 'eligibility-change' || entry.kind === 'mode-change');
  if (cleanForSpread) {
    const counts = eligibleNow.map((id) => fromEvents[id] ?? 0);
    if (counts.length > 0) {
      const spread = Math.max(...counts) - Math.min(...counts);
      if (spread > 1) errors.push(`Balanced spread is ${spread} under fixed eligibility; expected at most 1`);
    }
  } else if (session.mode === 'balanced') {
    warnings.push('Balanced spread bound not asserted because eligibility, mode or manual choice changed');
  }

  return { ok: errors.length === 0, errors, warnings };
}
