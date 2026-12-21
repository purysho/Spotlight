import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createClassFromNames } from '../src/domain/csv';
import {
  cancelDraw,
  commitOutcome,
  createSession,
  pauseTimer,
  pauseTimerIfRunning,
  proposeDraw,
  resetTimer,
  startTimer,
  timerElapsedMs,
  undo,
  updateEligibility,
  updateSettings,
} from '../src/domain/engine';
import { buildHistoryRecord } from '../src/domain/history';
import type { ClassRoom, Session } from '../src/domain/types';
import { SessionConflictError, SpotlightRepository } from '../src/storage/db';
import { newId } from '../src/domain/ids';

function classOf(size: number): ClassRoom {
  const names = Array.from({ length: size }, (_, i) => `Timer pupil ${i + 1}`);
  return createClassFromNames('Repository class', names, names.map(() => null), 'en-GB');
}

function requireOk<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error('expected ok result');
  return result as Extract<T, { ok: true }>;
}

let repo: SpotlightRepository;
let dbName: string;

beforeEach(async () => {
  dbName = `spotlight-test-${newId()}`;
  repo = await SpotlightRepository.open(dbName);
});

afterEach(async () => {
  repo.close();
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(dbName);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
});

describe('IndexedDB active-session transactions', () => {
  it('saves, reloads and updates a session with revision compare-and-swap', async () => {
    const cls = classOf(4);
    const session = createSession(cls, 42);
    await repo.saveSession(session, 0);

    const loaded = (await repo.loadLibrary()).activeSession as Session;
    expect(loaded.id).toBe(session.id);
    expect(loaded.revision).toBe(1);

    const proposal = requireOk(proposeDraw(loaded));
    const next = requireOk(commitOutcome(proposal.session, 'answered')).session;
    await expect(repo.saveSession(next, loaded.revision)).resolves.toBeUndefined();
    const reloaded = (await repo.loadLibrary()).activeSession as Session;
    // loaded.revision=1, pending=2, committed=3.
    expect(reloaded.revision).toBe(loaded.revision + 2);
    expect(reloaded.counts[proposal.pending.pupilId]).toBe(1);
  });

  it('rejects a stale tab, a mismatched session and a second concurrent active session', async () => {
    const cls = classOf(3);
    const session = createSession(cls, 1);
    await repo.saveSession(session, 0);

    // Tab A commits and saves.
    const fromTabA = requireOk(commitOutcome(requireOk(proposeDraw(session)).session, 'invited')).session;
    await repo.saveSession(fromTabA, 1);

    // Tab B still holds revision 1 and tries to commit from that stale state.
    const proposalB = requireOk(proposeDraw(session));
    const fromTabB = requireOk(commitOutcome(proposalB.session, 'invited')).session;
    await expect(repo.saveSession(fromTabB, 1)).rejects.toBeInstanceOf(SessionConflictError);
    const stored = (await repo.loadLibrary()).activeSession as Session;
    expect(stored.revision).toBe(3);
    expect(Object.values(stored.counts).reduce((sum, n) => sum + n, 0)).toBe(1);

    // A second tab creating another session while one is active is refused.
    const other = createSession(cls, 2);
    await expect(repo.saveSession(other, 0)).rejects.toBeInstanceOf(SessionConflictError);

    // Changing the session ID under an existing revision is refused.
    await expect(repo.saveSession({ ...stored, id: newId() }, stored.revision)).rejects.toBeInstanceOf(SessionConflictError);
  });

  it('finalizes a session into opt-in history and clears the active session atomically', async () => {
    const cls = classOf(3);
    let session = createSession(cls, 9);
    await repo.saveSession(session, 0);
    session = requireOk(commitOutcome(requireOk(proposeDraw(session)).session, 'pass')).session;
    await repo.saveSession(session, 1);
    const record = buildHistoryRecord(session);
    await repo.finalizeSession(session.id, record);
    const library = await repo.loadLibrary();
    expect(library.activeSession).toBeNull();
    expect(library.history).toHaveLength(1);
    expect(library.history[0]?.totalInvitations).toBe(1);
    expect(library.history[0]?.byMode.balanced).toBe(1);

    // Finalizing again from a stale tab reports a conflict rather than duplicate history.
    await expect(repo.finalizeSession(session.id, record)).rejects.toBeInstanceOf(SessionConflictError);
  });

  it('does not write history when the teacher opts out, but still clears the active session', async () => {
    const cls = classOf(2);
    const session = createSession(cls, 5);
    await repo.saveSession(session, 0);
    await repo.finalizeSession(session.id, null);
    const library = await repo.loadLibrary();
    expect(library.activeSession).toBeNull();
    expect(library.history).toHaveLength(0);
  });

  it('deletes a class with its active session and private history in one cascade', async () => {
    const clsA = classOf(2);
    const clsB = classOf(2);
    const sessionA = createSession(clsA, 1);
    await repo.saveSession(sessionA, 0);
    const recordA = buildHistoryRecord(sessionA);
    await repo.saveClass(clsA);
    await repo.saveClass(clsB);
    await repo.finalizeSession(sessionA.id, recordA);
    // Add a second history record and an active session for A.
    const sessionA2 = createSession(clsA, 2);
    await repo.saveSession(sessionA2, 0);
    await repo.saveClass(clsA);

    await repo.deleteClassCascade(clsA.id);
    const library = await repo.loadLibrary();
    expect(library.classes.map((c) => c.id)).toEqual([clsB.id]);
    expect(library.activeSession).toBeNull();
    expect(library.history.some((record) => record.classId === clsA.id)).toBe(false);
  });

  it('reports storage failures instead of pretending a save succeeded', async () => {
    const cls = classOf(2);
    const session = createSession(cls, 3);
    repo.close();
    await expect(repo.saveSession(session, 0)).rejects.toBeTruthy();
  });

  it('replaces everything atomically for import, merges remapped classes, and prunes history by limit', async () => {
    const cls = classOf(2);
    const original = createSession(cls, 4);
    await repo.saveSession(original, 0);
    await repo.saveClass(cls);
    const backup = {
      app: 'spotlight' as const,
      schemaVersion: 1 as const,
      exportedAt: new Date().toISOString(),
      classes: [classOf(3)],
      activeSession: null,
      history: [],
      settings: { locale: 'zh-Hans' as const, theme: 'dark' as const, historyOptIn: true, historyLimit: 10, complexMode: true },
    };
    await repo.replaceAll(backup);
    let library = await repo.loadLibrary();
    expect(library.classes).toHaveLength(1);
    expect(library.classes[0]?.pupils).toHaveLength(3);
    expect(library.activeSession).toBeNull();
    expect(library.settings.locale).toBe('zh-Hans');

    // History pruning: add four records and keep the newest two.
    const base = buildHistoryRecord(createSession(library.classes[0] as ClassRoom, 7));
    for (let i = 0; i < 4; i += 1) {
      await repo.finalizeSession('not-active', null).catch(() => undefined);
      await repo.mergeClasses([], [{ ...base, id: newId(), endedAt: new Date(2026, 0, i + 1).toISOString() }]);
    }
    library = await repo.loadLibrary();
    expect(library.history).toHaveLength(4);
    const kept = await repo.pruneHistory(2);
    expect(kept).toHaveLength(2);
    expect((await repo.loadLibrary()).history).toHaveLength(2);
  });
});

describe('optional participation timer', () => {
  it('is off by default, runs on monotonic time, pauses, resumes and resets without outcomes', () => {
    const cls = classOf(2);
    let session = createSession(cls, 6);
    expect(session.timer).toEqual({ durationSeconds: 0, elapsedMs: 0, running: false, startedAtMono: null });
    expect(startTimer(session, 1000).ok).toBe(false);
    session = requireOk(updateSettings(session, { timerSeconds: 30 })).session;
    expect(session.timer.durationSeconds).toBe(30);
    session = requireOk(startTimer(session, 5000)).session;
    expect(timerElapsedMs(session.timer, 9000)).toBe(4000);
    expect(timerElapsedMs(session.timer, 60_000)).toBe(30_000);
    expect(session.events).toHaveLength(0);
    session = requireOk(pauseTimer(session, 9000)).session;
    expect(session.timer.running).toBe(false);
    expect(session.timer.elapsedMs).toBe(4000);
    expect(timerElapsedMs(session.timer, 50_000)).toBe(4000);
    session = requireOk(startTimer(session, 10_000)).session;
    expect(timerElapsedMs(session.timer, 12_000)).toBe(6000);
    session = requireOk(pauseTimer(session, 12_000)).session;
    session = requireOk(resetTimer(session)).session;
    expect(session.timer.elapsedMs).toBe(0);
    expect(session.events).toHaveLength(0);
    expect(session.pending).toBeNull();
  });

  it('pauses a running timer on reload or backgrounding without recording an outcome', () => {
    const cls = classOf(2);
    let session = requireOk(updateSettings(createSession(cls, 6), { question: 'Q?', timerSeconds: 60 })).session;
    session = requireOk(startTimer(session, 1000)).session;
    const reloaded = pauseTimerIfRunning(session, 6000);
    expect(reloaded.timer.running).toBe(false);
    expect(reloaded.timer.startedAtMono).toBeNull();
    expect(reloaded.timer.elapsedMs).toBe(5000);
    expect(reloaded.events).toHaveLength(0);
    expect(reloaded.counts).toEqual(session.counts);
  });

  it('refuses to change timer duration while it is running and validates range', () => {
    const cls = classOf(2);
    let session = requireOk(updateSettings(createSession(cls, 6), { timerSeconds: 60 })).session;
    session = requireOk(startTimer(session, 0)).session;
    expect(updateSettings(session, { timerSeconds: 30 }).ok).toBe(false);
    expect(updateSettings(session, { timerSeconds: 4 }).ok).toBe(false);
    expect(updateSettings(session, { timerSeconds: 181 }).ok).toBe(false);
  });
});

describe('session cancellation and resolution', () => {
  it('keeps pending state across save/reload and never auto-draws on reload', async () => {
    const cls = classOf(5);
    let session = createSession(cls, 321);
    await repo.saveSession(session, 0);
    const pending = requireOk(proposeDraw(session));
    await repo.saveSession(pending.session, session.revision);
    const reloaded = (await repo.loadLibrary()).activeSession as Session;
    expect(reloaded.pending?.pupilId).toBe(pending.pending.pupilId);
    expect(reloaded.events).toHaveLength(0);
    const cancelled = requireOk(cancelDraw(reloaded)).session;
    expect(cancelled.pending).toBeNull();
    expect(cancelled.rngState).toBe(session.rngState);
    await repo.saveSession(cancelled, reloaded.revision);
    expect((await repo.loadLibrary()).activeSession?.pending).toBeNull();
  });

  it('does not change the final counts when a pending selection is cancelled and undone', () => {
    const cls = classOf(3);
    let session = createSession(cls, 7);
    const pending = requireOk(proposeDraw(session));
    session = requireOk(cancelDraw(pending.session)).session;
    expect(session.events).toHaveLength(0);
    expect(undo(session).ok).toBe(false);
    const p2 = requireOk(proposeDraw(session));
    // No covert reroll: the same pending pupil returns after a plain cancel.
    expect(p2.pending.pupilId).toBe(pending.pending.pupilId);
  });

  it('cancelling a pending draw after marking a different pupil absent makes no invitation', () => {
    const cls = classOf(5);
    const session = createSession(cls, 13);
    const pending = requireOk(proposeDraw(session));
    const other = cls.pupils.find((pupil) => pupil.id !== pending.pending.pupilId);
    if (!other) throw new Error('missing pupil');
    const updated = requireOk(updateEligibility(pending.session, { pupilId: other.id, attendance: 'absent' })).session;
    expect(updated.pending).toBeNull();
    expect(updated.events).toHaveLength(0);
    expect(Object.values(updated.counts).every((count) => count === 0)).toBe(true);
    expect(updated.attendance[other.id]).toBe('absent');
  });
});
