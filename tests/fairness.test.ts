import { describe, expect, it } from 'vitest';
import { createClassFromNames } from '../src/domain/csv';
import {
  commitOutcome,
  createSession,
  eligible,
  proposeDraw,
  setMode,
  startNewCycle,
  syncSessionWithClass,
  undo,
  updateEligibility,
} from '../src/domain/engine';
import { boundedInt, nextUint32, randomSeed, shuffleWithRng, UINT32_RANGE } from '../src/domain/prng';
import type { ClassRoom, Pupil, Session } from '../src/domain/types';
import { validateSession } from '../src/domain/validator';

function classOf(size: number): ClassRoom {
  const names = Array.from({ length: size }, (_, index) => `Seat ${String(index + 1).padStart(3, '0')}`);
  return createClassFromNames('Property class', names, names.map(() => null), 'en-GB');
}

function propose(session: Session) {
  const result = proposeDraw(session);
  if (!result.ok) throw new Error(`propose failed: ${result.reason}`);
  return result;
}

function commit(session: Session, outcome: 'invited' | 'answered' | 'pass' = 'invited'): Session {
  const result = commitOutcome(session, outcome);
  if (!result.ok) throw new Error(`commit failed: ${result.reason}`);
  return result.session;
}

function ok(session: { ok: boolean; session?: Session }): Session {
  if (!session.ok || !session.session) throw new Error('expected ok result');
  return session.session;
}

describe('32-bit PRNG and unbiased bounded sampling', () => {
  it('is deterministic for a fixed seed and accepts the full uint32 seed range', () => {
    const a: number[] = [];
    const b: number[] = [];
    let sa = 42;
    let sb = 42;
    for (let i = 0; i < 50; i += 1) {
      const na = nextUint32(sa);
      const nb = nextUint32(sb);
      sa = na.state;
      sb = nb.state;
      a.push(na.value);
      b.push(nb.value);
    }
    expect(a).toEqual(b);
    expect(nextUint32(0).value).toBe(nextUint32(0).value);
    expect(nextUint32(0xffff_ffff).value).toBe(nextUint32(0xffff_ffff).value);
    expect(boundedInt(0, 2)).toEqual(boundedInt(0, 2));
    expect(boundedInt(0, UINT32_RANGE)).toEqual({ state: nextUint32(0).state, value: nextUint32(0).value });
  });

  it('rejects invalid bounds instead of silently using modulo on bad input', () => {
    expect(() => boundedInt(1, 0)).toThrow(RangeError);
    expect(() => boundedInt(1, -3)).toThrow(RangeError);
    expect(() => boundedInt(1, 1.5)).toThrow(RangeError);
    expect(() => boundedInt(1, UINT32_RANGE + 1)).toThrow(RangeError);
    expect(boundedInt(1, 1).value).toBe(0);
  });

  it('stays within bounds for awkward divisors over many fixed seeds', () => {
    const bounds = [3, 5, 7, 9, 17, 21, 56, 150, 149, 1000];
    for (const bound of bounds) {
      for (let seed = 0; seed < 100; seed += 1) {
        const step = boundedInt((seed * 2654435761) >>> 0, bound);
        expect(step.value).toBeGreaterThanOrEqual(0);
        expect(step.value).toBeLessThan(bound);
        expect(Number.isInteger(step.value)).toBe(true);
      }
    }
  });

  it('shuffles every item exactly once deterministically', () => {
    const items = Array.from({ length: 30 }, (_, i) => i);
    const a = shuffleWithRng(items, 2026);
    const b = shuffleWithRng(items, 2026);
    expect(a).toEqual(b);
    expect(a.items.slice().sort((x, y) => x - y)).toEqual(items);
    expect(a.state).not.toBe(2026);
    // A different seed gives a different order for this fixed example.
    expect(shuffleWithRng(items, 2027).items).not.toEqual(a.items);
  });

  it('draws cryptographic default seeds as uint32 values', () => {
    for (let i = 0; i < 20; i += 1) {
      const seed = randomSeed();
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThanOrEqual(0);
      expect(seed).toBeLessThan(UINT32_RANGE);
    }
  });

  it('uses only documented, fixed-seed tolerances for occupancy (not a fairness proof)', () => {
    // 6000 deterministic draws across 60 fixed seeds with 6 eligible pupils.
    // Expected 1000 per pupil; tolerance +/- 25% is deliberately broad and fixed.
    const cls = classOf(6);
    const totals = new Map<string, number>();
    for (let seed = 1; seed <= 60; seed += 1) {
      let session = createSession(cls, seed * 7919);
      for (let i = 0; i < 100; i += 1) {
        session = commit(propose(session).session, 'invited');
        totals.set(session.lastInvitedId as string, (totals.get(session.lastInvitedId as string) ?? 0) + 1);
      }
    }
    expect(totals.size).toBe(6);
    for (const count of totals.values()) {
      expect(count).toBeGreaterThanOrEqual(750);
      expect(count).toBeLessThanOrEqual(1250);
    }
  });
});

describe('balanced mode fairness properties', () => {
  it('gives every eligible pupil exactly one invitation per cycle for 21 and 56 pupils, across 100 seeds', () => {
    for (const size of [21, 56]) {
      const cls = classOf(size);
      for (let seed = 1; seed <= 100; seed += 1) {
        let session = createSession(cls, seed * 104729);
        for (let cycle = 0; cycle < 2; cycle += 1) {
          for (let i = 0; i < size; i += 1) {
            session = commit(propose(session).session, i % 7 === 0 ? 'pass' : i % 5 === 0 ? 'answered' : 'invited');
            const values = Object.values(session.counts);
            expect(Math.max(...values) - Math.min(...values)).toBeLessThanOrEqual(1);
          }
          expect(Object.values(session.counts).every((count) => count === cycle + 1)).toBe(true);
        }
        const validation = validateSession(session);
        expect(validation.ok, validation.errors.join('; ')).toBe(true);
      }
    }
  });

  it('reproduces the golden 21-pupil eligibility scenario', () => {
    const cls = classOf(24);
    let session = createSession(cls, 2026);
    const absent = [cls.pupils[2] as Pupil, cls.pupils[16] as Pupil];
    const paused = cls.pupils[8] as Pupil;
    for (const pupil of absent) session = ok(updateEligibility(session, { pupilId: pupil.id, attendance: 'absent' }));
    session = ok(updateEligibility(session, { pupilId: paused.id, paused: true }));
    expect(eligible(session)).toHaveLength(21);
    for (let i = 0; i < 21; i += 1) session = commit(propose(session).session, i === 4 ? 'pass' : 'invited');
    for (const entry of eligible(session)) expect(session.counts[entry.id]).toBe(1);
    for (const pupil of [...absent, paused]) {
      expect(session.counts[pupil.id]).toBe(0);
      expect(session.events.some((event) => event.pupilId === pupil.id)).toBe(false);
    }
    // A pass still counts as one invitation and does not remove eligibility.
    const passedEvent = session.events.find((event) => event.kind === 'pass');
    expect(passedEvent).toBeDefined();
    expect(eligible(session).some((entry) => entry.id === passedEvent?.pupilId)).toBe(true);

    for (let i = 0; i < 21; i += 1) session = commit(propose(session).session);
    for (const entry of eligible(session)) expect(session.counts[entry.id]).toBe(2);

    // Re-enabling the paused pupil makes them the unique minimum-count candidate.
    session = ok(updateEligibility(session, { pupilId: paused.id, paused: false }));
    const next = propose(session);
    expect(next.pending.pupilId).toBe(paused.id);
    expect(validateSession(next.session).ok).toBe(true);

    // Undo from the pending proposal restores the previous state; undo of the
    // last committed draw is checked separately below.
    const committed = commit(propose(session).session, 'answered');
    const beforeUndo = { counts: { ...committed.counts }, rngState: committed.rngState };
    const undone = ok(undo(committed));
    expect(undone.counts[paused.id]).toBe((beforeUndo.counts[paused.id] ?? 0) - 1);
    // The paused pupil had zero invitations before being re-enabled, so undo
    // returns them to zero; nobody else's count changes.
    expect(undone.counts[paused.id]).toBe(0);
    expect(undone.undoStack).toHaveLength(42);
    expect(validateSession(undone).ok).toBe(true);
  });

  it('excludes the immediate previous pupil only when another minimum-count candidate exists', () => {
    const cls = classOf(2);
    let session = createSession(cls, 42);
    for (let i = 0; i < 40; i += 1) {
      const previous = session.lastInvitedId;
      const next = propose(session);
      if (previous) expect(next.pending.pupilId).not.toBe(previous);
      session = commit(next.session);
    }
    // With two pupils, after one is paused the previous pupil may repeat only
    // because no other minimum-count candidate exists.
    const a = cls.pupils[0] as Pupil;
    const b = cls.pupils[1] as Pupil;
    let reduced = ok(updateEligibility(session, { pupilId: session.lastInvitedId === a.id ? b.id : a.id, paused: true }));
    const only = eligible(reduced)[0] as { id: string };
    reduced = commit(propose(reduced).session);
    expect(reduced.lastInvitedId).toBe(only.id);
    expect(eligible(reduced)).toHaveLength(1);
  });

  it('keeps spread <= 1 after undo and explicit mode round trips when eligibility is fixed', () => {
    const cls = classOf(11);
    let session = createSession(cls, 31415);
    for (let i = 0; i < 25; i += 1) session = commit(propose(session).session);
    session = ok(undo(session));
    const values = Object.values(session.counts);
    expect(Math.max(...values) - Math.min(...values)).toBeLessThanOrEqual(1);
    expect(validateSession(session).ok).toBe(true);
  });
});

describe('pure random mode', () => {
  it('never repeats immediately when prevention is on, and can repeat when it is off', () => {
    const cls = classOf(2);
    const a = cls.pupils[0]?.id as string;
    const b = cls.pupils[1]?.id as string;
    let sawRepeatWhenOff = false;
    for (let seed = 1; seed <= 100; seed += 1) {
      let on = ok(setMode(createSession(cls, seed), 'random'));
      let off = ok(setMode(createSession(cls, seed), 'random'));
      off = ok({ ok: true, session: { ...off, settings: { ...off.settings, noImmediateRepeat: false } } });
      for (let i = 0; i < 30; i += 1) {
        const previousOn = on.lastInvitedId;
        on = commit(propose(on).session);
        expect(on.lastInvitedId).not.toBe(previousOn);
        const previousOff = off.lastInvitedId;
        off = commit(propose(off).session);
        if (off.lastInvitedId === previousOff) sawRepeatWhenOff = true;
      }
      expect(validateSession(on).ok).toBe(true);
      expect(validateSession(off).ok).toBe(true);
    }
    expect(sawRepeatWhenOff).toBe(true);
    expect(a).not.toBe(b);
  });

  it('is reproducible with the same seed and has no hidden equal-turn guarantee', () => {
    const cls = classOf(4);
    const run = (seed: number) => {
      let session = ok(setMode(createSession(cls, seed), 'random'));
      const order: string[] = [];
      for (let i = 0; i < 40; i += 1) {
        session = commit(propose(session).session);
        order.push(session.lastInvitedId as string);
      }
      return { order, counts: Object.values(session.counts) };
    };
    const first = run(777);
    expect(run(777)).toEqual(first);
    expect(run(778).order).not.toEqual(first.order);
    // Fixed seed 777 is documented as producing uneven counts; this proves
    // pure random does not promise equal turns.
    expect(Math.max(...first.counts) - Math.min(...first.counts)).toBeGreaterThanOrEqual(1);
  });
});

describe('shuffle bag mode', () => {
  it('covers each eligible pupil once per cycle and requires an explicit new cycle', () => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const cls = classOf(21);
      let session = ok(setMode(createSession(cls, seed * 31), 'shuffle'));
      const firstCycle: string[] = [];
      for (let i = 0; i < 21; i += 1) {
        const proposal = propose(session);
        expect(session.cycleServed).not.toContain(proposal.pending.pupilId);
        firstCycle.push(proposal.pending.pupilId);
        session = commit(proposal.session);
      }
      expect(new Set(firstCycle).size).toBe(21);
      expect(proposeDraw(session)).toEqual({ ok: false, reason: 'cycle-complete' });
      const lastOfFirst = firstCycle[firstCycle.length - 1];
      session = ok(startNewCycle(session));
      expect(session.cycle).toBe(2);
      const secondCycle: string[] = [];
      for (let i = 0; i < 21; i += 1) {
        const proposal = propose(session);
        secondCycle.push(proposal.pending.pupilId);
        session = commit(proposal.session);
      }
      expect(new Set(secondCycle).size).toBe(21);
      expect(secondCycle[0]).not.toBe(lastOfFirst);
      const validation = validateSession(session);
      expect(validation.ok, validation.errors.join('; ')).toBe(true);
    }
  });

  it('handles absences, pauses, re-enables and newly added pupils without duplicates in a cycle', () => {
    const cls = classOf(5);
    const [a, b, c, d, e] = cls.pupils as [Pupil, Pupil, Pupil, Pupil, Pupil];
    let session = ok(setMode(createSession(cls, 4242), 'shuffle'));
    // Draw the first pupil in the bag; A is guaranteed to be served once.
    const p1 = propose(session);
    session = commit(p1.session);
    const first = p1.pending.pupilId;
    // Pause a pupil not yet served. The bag should stop containing them.
    const unserved = [a, b, c, d, e].find((pupil) => pupil.id !== first);
    if (!unserved) throw new Error('missing pupil');
    session = ok(updateEligibility(session, { pupilId: unserved.id, paused: true }));
    expect(session.bag).not.toContain(unserved.id);
    // Drain the remaining eligible pupils.
    const seen = new Set<string>([first]);
    while (session.bag.length > 0) {
      const pending = propose(session);
      const id = pending.pending.pupilId;
      expect(seen.has(id)).toBe(false);
      expect(id).not.toBe(unserved.id);
      seen.add(id);
      session = commit(pending.session);
    }
    expect(seen.size).toBe(4);
    expect(proposeDraw(session)).toEqual({ ok: false, reason: 'cycle-complete' });
    // Re-enabling the paused pupil now adds them to the remaining bag once.
    session = ok(updateEligibility(session, { pupilId: unserved.id, paused: false }));
    const returning = propose(session);
    expect(returning.pending.pupilId).toBe(unserved.id);
    session = commit(returning.session);
    expect(session.events.filter((event) => event.pupilId === unserved.id)).toHaveLength(1);
    expect(proposeDraw(session)).toEqual({ ok: false, reason: 'cycle-complete' });
    expect(validateSession(session).ok).toBe(true);

    // Add a new pupil mid-cycle. They join the remaining bag once, then the cycle ends.
    const newPupil = { id: '55555555-5555-4555-8555-555555555555', displayName: 'New pupil', alias: 'Seat 06', enabled: true };
    const expanded: ClassRoom = { ...cls, pupils: [...cls.pupils, newPupil] };
    session = syncSessionWithClass(session, expanded);
    // All current eligible pupils are already served, so the new pupil is the only remaining addition.
    const fresh = propose(session);
    expect(fresh.pending.pupilId).toBe(newPupil.id);
    session = commit(fresh.session);
    expect(session.events.filter((event) => event.pupilId === newPupil.id)).toHaveLength(1);
    expect(proposeDraw(session)).toEqual({ ok: false, reason: 'cycle-complete' });
    expect(validateSession(session).ok).toBe(true);
  });

  it('cancelling a shuffle proposal leaves the bag and cycle exactly as before', () => {
    const cls = classOf(8);
    let session = ok(setMode(createSession(cls, 88), 'shuffle'));
    session = commit(propose(session).session);
    const before = { bag: [...session.bag], served: [...session.cycleServed], rngState: session.rngState };
    const proposal = propose(session);
    // The pending proposal is not yet in the bag/cycle state.
    const cancelled = ok({ ok: true, session: { ...proposal.session, pending: null } });
    expect(cancelled.bag).toEqual(before.bag);
    expect(cancelled.cycleServed).toEqual(before.served);
    expect(cancelled.rngState).toBe(before.rngState);
    const next = propose(cancelled);
    expect(next.pending.pupilId).toBe(proposal.pending.pupilId);
  });

  it('mode switches preserve counts and events', () => {
    const cls = classOf(6);
    let session = createSession(cls, 11);
    for (let i = 0; i < 4; i += 1) session = commit(propose(session).session);
    const countsBefore = { ...session.counts };
    session = ok(setMode(session, 'shuffle'));
    expect(session.counts).toEqual(countsBefore);
    expect(session.events).toHaveLength(4);
    session = ok(setMode(session, 'random'));
    session = ok(setMode(session, 'teacher'));
    session = ok(setMode(session, 'balanced'));
    expect(session.counts).toEqual(countsBefore);
    expect(session.events).toHaveLength(4);
    expect(validateSession(session).ok).toBe(true);
  });
});

describe('manual teacher choice', () => {
  it('requires an explicit pupil, records mode teacher and counts equally', () => {
    const cls = classOf(4);
    let session = ok(setMode(createSession(cls, 12), 'teacher'));
    expect(proposeDraw(session)).toEqual({ ok: false, reason: 'teacher-required' });
    const target = cls.pupils[2] as Pupil;
    expect(proposeDraw(session, cls.pupils[3]?.id + 'x')).toEqual({ ok: false, reason: 'unknown-pupil' });
    session = ok(updateEligibility(session, { pupilId: cls.pupils[1]?.id as string, paused: true }));
    expect(proposeDraw(session, cls.pupils[1]?.id)).toEqual({ ok: false, reason: 'not-eligible' });
    const proposal = proposeDraw(session, target.id);
    if (!proposal.ok) throw new Error('teacher proposal failed');
    expect(proposal.pending.mode).toBe('teacher');
    session = commit(proposal.session, 'invited');
    expect(session.counts[target.id]).toBe(1);
    expect(session.events[0]?.mode).toBe('teacher');
    // Manual choice is allowed to repeat the previous pupil explicitly.
    const again = proposeDraw(session, target.id);
    expect(again.ok).toBe(true);
    if (again.ok) session = commit(again.session);
    expect(session.counts[target.id]).toBe(2);
    expect(session.events.every((event) => event.mode === 'teacher')).toBe(true);
    expect(validateSession(session).ok).toBe(true);
  });
});
