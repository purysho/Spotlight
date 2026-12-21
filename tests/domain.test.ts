import { describe, expect, it } from 'vitest';
import {
  buildAggregateCsv,
  buildNamedCsv,
  createClassFromNames,
  parseCsvRows,
  parseRosterText,
  pupilsFromParsed,
  toCsv,
  formulaSafeCell,
} from '../src/domain/csv';
import { createDemoClass } from '../src/domain/demo';
import {
  buildPublicPayload,
  cancelDraw,
  commitOutcome,
  coverage,
  createSession,
  eligible,
  initialLabels,
  isPublicPayload,
  labelCollisions,
  proposeDraw,
  syncSessionWithClass,
  undo,
  updateEligibility,
  updateSettings,
  validateSettingsPatch,
} from '../src/domain/engine';
import { validateBackup } from '../src/domain/backup';
import { addSkill, removeSkill, setSkillRating, skillAverage } from '../src/domain/skills';
import type { ClassRoom, Pupil, Session } from '../src/domain/types';
import { validateSession } from '../src/domain/validator';
import { buildHistoryRecord } from '../src/domain/history';
import { MAX_NAME, MAX_QUESTION, MAX_SKILLS, MAX_SKILL_NAME } from '../src/domain/constants';

function classOf(size: number, title = 'Test class'): ClassRoom {
  const names = Array.from({ length: size }, (_, index) => `Pupil ${String(index + 1).padStart(3, '0')}`);
  return createClassFromNames(title, names, names.map(() => null), 'en-GB');
}

function drawAndCommit(session: Session, outcome: 'invited' | 'answered' | 'pass' = 'invited', teacherPupilId?: string): Session {
  const proposal = proposeDraw(session, teacherPupilId);
  if (!proposal.ok) throw new Error(`proposal failed: ${proposal.reason}`);
  const committed = commitOutcome(proposal.session, outcome);
  if (!committed.ok) throw new Error(`commit failed: ${committed.reason}`);
  return committed.session;
}

describe('roster limits and eligibility', () => {
  it('handles empty, one-pupil and 150-pupil classes', () => {
    const empty = classOf(0);
    const emptySession = createSession(empty, 42);
    expect(eligible(emptySession)).toHaveLength(0);
    expect(proposeDraw(emptySession)).toEqual({ ok: false, reason: 'no-eligible' });

    const single = classOf(1);
    const singleSession = createSession(single, 42);
    expect(eligible(singleSession)).toHaveLength(1);
    const first = drawAndCommit(singleSession);
    expect(first.events).toHaveLength(1);
    // With only one eligible pupil, no other minimum-count candidate exists,
    // so balanced mode may select that pupil again without relaxing anything.
    const second = drawAndCommit(first);
    expect(second.events).toHaveLength(2);

    const full = classOf(150);
    const fullSession = createSession(full, 123);
    expect(eligible(fullSession)).toHaveLength(150);
    let current = fullSession;
    for (let i = 0; i < 150; i += 1) current = drawAndCommit(current);
    expect(new Set(current.events.map((event) => event.pupilId)).size).toBe(150);
    expect(Object.values(current.counts).every((count) => count === 1)).toBe(true);
    expect(validateSession(current).ok).toBe(true);
  });

  it('rejects adding more than 150 names during import', () => {
    const parsed = parseRosterText(Array.from({ length: 160 }, (_, i) => `Name ${i + 1}`).join('\n'));
    expect(parsed.names).toHaveLength(150);
    expect(parsed.truncated).toBe(true);
  });

  it('allows duplicate names with unique IDs and unique seat labels', () => {
    const parsed = parseRosterText('Alex\nAlex\n周晓明\n周晓明');
    expect(parsed.duplicates).toEqual([
      { name: 'Alex', count: 2 },
      { name: '周晓明', count: 2 },
    ]);
    const { pupils } = pupilsFromParsed(parsed, 'en-GB');
    expect(pupils).toHaveLength(4);
    expect(new Set(pupils.map((pupil) => pupil.id)).size).toBe(4);
    expect(new Set(pupils.map((pupil) => pupil.alias)).size).toBe(4);
    const cls = createClassFromNames('Duplicates', parsed.names, parsed.aliases, 'en-GB');
    const session = createSession(cls, 9);
    expect(labelCollisions(session, 'alias')).toEqual([]);
    expect(labelCollisions(session, 'name')).toEqual(
      expect.arrayContaining([{ label: 'Alex', count: 2 }, { label: '周晓明', count: 2 }]),
    );
    expect(initialLabels(session).get(cls.pupils[0]?.id ?? '')).toBe('AL 1');
  });

  it('keeps Unicode names intact and bounds inputs by codepoint', () => {
    const names = ['李小明', 'Nguyễn An', 'محمد', 'Zoë 🎤', '山田 太郎'];
    const parsed = parseRosterText(names.join('\n'));
    expect(parsed.names).toEqual(names);
    const cls = createClassFromNames('Unicode 班级', parsed.names, parsed.aliases, 'zh-Hans');
    expect(cls.pupils.map((p) => p.displayName)).toEqual(names);
    expect(parsed.names[0]).toBe('李小明');
    expect(validateSettingsPatch({ question: 'x'.repeat(MAX_QUESTION + 1) })).toContain('question');
    expect(validateSettingsPatch({ question: 'x'.repeat(MAX_QUESTION) })).toEqual([]);
    expect(validateSettingsPatch({ timerSeconds: 4 })).toContain('timerSeconds');
    expect(validateSettingsPatch({ timerSeconds: 180 })).toEqual([]);
    expect(validateSettingsPatch({ participationGoal: 6 })).toContain('participationGoal');
  });

  it('excludes absent, paused and disabled pupils without recording a reason', () => {
    const cls = classOf(5);
    let session = createSession(cls, 7);
    const [a, b, c, d, e] = cls.pupils as [Pupil, Pupil, Pupil, Pupil, Pupil];
    session = (updateEligibility(session, { pupilId: a.id, attendance: 'absent' }) as { ok: true; session: Session }).session;
    session = (updateEligibility(session, { pupilId: b.id, paused: true }) as { ok: true; session: Session }).session;
    session = (updateEligibility(session, { pupilId: c.id, enabled: false }) as { ok: true; session: Session }).session;
    expect(eligible(session).map((entry) => entry.id)).toEqual([d.id, e.id]);
    expect(validateSession(session).ok).toBe(true);
    // Pausing without a reason requires no extra field and never changes counts.
    expect(Object.values(session.counts).every((count) => count === 0)).toBe(true);
  });
});

describe('imports, CSV and formula safety', () => {
  it('parses quoted CSV, BOM, CRLF and embedded commas', () => {
    const csv = '\uFEFFName,Alias\r\n"Smith, Alex",Seat A\r\n"O""Brien",Seat B\r\n"Multi\r\nLine",Seat C\r\n';
    const rows = parseCsvRows(csv);
    expect(rows[0]).toEqual(['Name', 'Alias']);
    expect(rows[1]).toEqual(['Smith, Alex', 'Seat A']);
    expect(rows[2]).toEqual(['O"Brien', 'Seat B']);
    expect(rows[3]).toEqual(['Multi\r\nLine', 'Seat C']);
    const parsed = parseRosterText(csv);
    expect(parsed.skippedHeader).toBe(true);
    expect(parsed.names).toEqual(['Smith, Alex', 'O"Brien', 'Multi Line']);
    expect(parsed.aliases).toEqual(['Seat A', 'Seat B', 'Seat C']);
  });

  it('accepts one name per line without a header', () => {
    const parsed = parseRosterText('  Ada Lovelace  \n\nGrace Hopper\n');
    expect(parsed.skippedHeader).toBe(false);
    expect(parsed.names).toEqual(['Ada Lovelace', 'Grace Hopper']);
  });

  it('neutralises formula injection in every exported cell', () => {
    expect(formulaSafeCell('=1+1')).toBe("'=1+1");
    expect(formulaSafeCell('+SUM(A1)')).toBe("'+SUM(A1)");
    expect(formulaSafeCell('-2')).toBe("'-2");
    expect(formulaSafeCell('@cmd')).toBe("'@cmd");
    expect(formulaSafeCell('safe')).toBe('safe');
    const csv = toCsv([['=cmd|calc', '@SUM(A1)', '+1', '-1', 'He said "hi", ok']]);
    expect(csv).toBe('\'=cmd|calc,\'@SUM(A1),\'+1,\'-1,"He said ""hi"", ok"\r\n');
    expect(toCsv([['-1']])).not.toContain('\n-1');
  });

  it('exports aggregate CSV without names by default and named CSV only on request', () => {
    const cls = classOf(3, 'Privacy');
    let session = createSession(cls, 5);
    session = drawAndCommit(session, 'pass');
    const aggregate = buildAggregateCsv(session);
    expect(aggregate).not.toContain('Pupil 001');
    expect(aggregate).toContain('Student 01,1,0,1');
    const named = buildNamedCsv(session);
    expect(named).toContain('Pupil 001');
    expect(named).toContain('display_name');
  });
});

describe('backup validation', () => {
  function validBackup() {
    const cls = classOf(2, 'Backup');
    const session = createSession(cls, 10);
    const history = buildHistoryRecord(session);
    const backup = { app: 'spotlight', schemaVersion: 1, exportedAt: new Date().toISOString(), classes: [cls], activeSession: session, history: [history], settings: { locale: 'en-GB', theme: 'system', historyOptIn: false, historyLimit: 25, complexMode: false } };
    return { backup, cls, session };
  }

  it('accepts a valid versioned backup', () => {
    const { backup } = validBackup();
    const result = validateBackup(backup);
    expect(result.ok).toBe(true);
    expect(result.backup?.classes).toHaveLength(1);
  });

  it('rejects unknown versions, malformed IDs, duplicate IDs, broken references and oversized data', () => {
    const { backup, cls, session } = validBackup();
    expect(validateBackup({ ...backup, schemaVersion: 2 }).ok).toBe(false);
    expect(validateBackup({ ...backup, app: 'other' }).ok).toBe(false);
    expect(validateBackup({ ...backup, exportedAt: 'not-a-date' }).ok).toBe(false);
    expect(validateBackup({ ...backup, classes: [{ ...cls, id: 'not-a-uuid' }] }).ok).toBe(false);
    const duplicatePupil = { ...cls.pupils[1], id: cls.pupils[0]?.id };
    expect(validateBackup({ ...backup, classes: [{ ...cls, pupils: [cls.pupils[0], duplicatePupil] }] }).ok).toBe(false);
    expect(validateBackup({ ...backup, activeSession: { ...session, classId: '00000000-0000-4000-8000-000000000000' } }).ok).toBe(false);
    expect(validateBackup({ ...backup, classes: [{ ...cls, title: 'x'.repeat(101) }] }).ok).toBe(false);
    expect(validateBackup(backup, 10 * 1024 * 1024 + 1).ok).toBe(false);
    expect(validateBackup({ ...backup, activeSession: { ...session, pending: { ...session.pending, pupilId: cls.pupils[0]?.id } } }).ok).toBe(false);
  });

  it('rejects skill names and references that are malformed', () => {
    const { backup, cls } = validBackup();
    const withSkill = addSkill(cls, 'Clarity').class;
    const skill = withSkill.skills[0];
    const corrupt = { ...withSkill, skillRatings: { [withSkill.pupils[0]?.id ?? 'x']: { '00000000-0000-4000-8000-000000000000': 3 } } };
    expect(validateBackup({ ...backup, classes: [corrupt] }).ok).toBe(false);
    expect(validateBackup({ ...backup, classes: [{ ...withSkill, skills: [{ ...skill, name: 'x'.repeat(MAX_SKILL_NAME + 1) }] }] }).ok).toBe(false);
  });
});

describe('skills complex mode helpers', () => {
  it('adds, rates, renames, averages and removes skills safely', () => {
    const cls = classOf(3);
    let result = addSkill(cls, 'Clarity');
    expect(result.error).toBeUndefined();
    const skill = result.class.skills[0];
    if (!skill) throw new Error('missing skill');
    expect(addSkill(result.class, 'clarity').error).toBe('duplicate');
    expect(addSkill(result.class, '   ').error).toBe('empty');
    let limitClass = result.class;
    for (let i = 1; i < MAX_SKILLS; i += 1) limitClass = addSkill(limitClass, `Skill ${i}`).class;
    expect(addSkill(limitClass, 'One too many').error).toBe('limit');

    const p1 = cls.pupils[0]?.id as string;
    const p2 = cls.pupils[1]?.id as string;
    let rated = setSkillRating(result.class, p1, skill.id, 4);
    rated = setSkillRating(rated, p2, skill.id, 2);
    expect(setSkillRating(rated, p1, skill.id, 6)).toBe(rated);
    expect(skillAverage(rated, skill.id)).toBe(3);
    rated = setSkillRating(rated, p2, skill.id, 0);
    expect(rated.skillRatings[p2]).toBeUndefined();
    expect(skillAverage(rated, skill.id)).toBe(4);
    const removed = removeSkill(rated, skill.id);
    expect(removed.skills).toHaveLength(0);
    expect(Object.values(removed.skillRatings).every((ratings) => Object.keys(ratings).length === 0)).toBe(true);
  });
});

describe('demo, public payload and roster sync', () => {
  it('bundles 24 and 56 fictional pupils with unique aliases', () => {
    for (const size of [24, 56] as const) {
      const cls = createDemoClass('en-GB', size);
      expect(cls.pupils).toHaveLength(size);
      expect(new Set(cls.pupils.map((p) => p.alias)).size).toBe(size);
      expect(cls.pupils[0]?.alias).toBe('Student 01');
      expect(cls.pupils[size - 1]?.alias).toBe(`Student ${size}`);
      expect(cls.skills).toHaveLength(3);
    }
    expect(createDemoClass('zh-Hans', 24).pupils[0]?.alias).toBe('学生 01');
  });

  it('keeps private roster, counts, attendance and history out of the projector payload', () => {
    const cls = createDemoClass('en-GB', 24);
    let session = createSession(cls, 42);
    session = (updateEligibility(session, { pupilId: cls.pupils[0]?.id as string, attendance: 'absent' }) as { ok: true; session: Session }).session;
    session = (updateEligibility(session, { pupilId: cls.pupils[1]?.id as string, paused: true }) as { ok: true; session: Session }).session;
    session = drawAndCommit(session, 'pass');
    const payload = buildPublicPayload(session, 0);
    expect(isPublicPayload(payload)).toBe(true);
    const serialized = JSON.stringify(payload);
    expect(Object.keys(payload).sort()).toEqual([
      'displayName',
      'hasSelection',
      'modeLabel',
      'neutralNext',
      'progress',
      'question',
      'reducedMotion',
      'revision',
      'selectionKey',
      'sessionId',
      'timer',
      'locale',
    ].sort());
    for (const leaked of ['rosterSnapshot', 'attendance', 'pausedIds', 'counts', 'events', 'undoStack', 'Pupil 00', 'absent']) {
      expect(serialized).not.toContain(leaked);
    }
    expect(serialized).not.toContain(session.rosterSnapshot[2]?.id as string);
    expect(serialized).not.toContain('Student 24');
    const bad = { ...payload, displayName: 'x'.repeat(81) };
    expect(isPublicPayload(bad)).toBe(false);
  });

  it('syncs roster edits into an active session without losing counts or historical pupils', () => {
    const cls = classOf(3, 'Before');
    let session = createSession(cls, 17);
    session = drawAndCommit(session);
    const invitedId = session.lastInvitedId as string;
    const edited: ClassRoom = {
      ...cls,
      title: 'After',
      pupils: [
        ...cls.pupils.map((pupil) => (pupil.id === invitedId ? { ...pupil, displayName: 'Renamed pupil' } : pupil)),
        { id: '11111111-1111-4111-8111-111111111111', displayName: 'New pupil', alias: 'Seat 04', enabled: true },
      ],
    };
    const synced = syncSessionWithClass(session, edited);
    expect(synced.classTitle).toBe('After');
    expect(synced.counts[invitedId]).toBe(1);
    expect(synced.rosterSnapshot).toHaveLength(4);
    expect(synced.rosterSnapshot.find((entry) => entry.id === invitedId)?.displayName).toBe('Renamed pupil');
    expect(synced.rosterSnapshot.find((entry) => entry.id === '11111111-1111-4111-8111-111111111111')?.alias).toBe('Seat 04');
    expect(synced.rosterSnapshot.map((entry) => entry.order)).toEqual([0, 1, 2, 3]);

    // Removing a pupil with history keeps an ineligible snapshot entry.
    const removed = syncSessionWithClass(synced, { ...edited, pupils: edited.pupils.filter((pupil) => pupil.id !== invitedId) });
    const historical = removed.rosterSnapshot.find((entry) => entry.id === invitedId);
    expect(historical?.enabled).toBe(false);
    expect(eligible(removed).some((entry) => entry.id === invitedId)).toBe(false);
    expect(removed.counts[invitedId]).toBe(1);
    expect(validateSession(removed).ok).toBe(true);
  });

  it('rejects a pending draw after the selected pupil is marked absent, without an invitation', () => {
    const cls = classOf(3);
    const session = createSession(cls, 3);
    const proposal = proposeDraw(session);
    if (!proposal.ok) throw new Error('expected proposal');
    const next = updateEligibility(proposal.session, { pupilId: proposal.pending.pupilId, attendance: 'absent' });
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(next.session.pending).toBeNull();
    expect(next.session.events).toHaveLength(0);
    expect(next.session.counts[proposal.pending.pupilId]).toBe(0);
    expect(validateSession(next.session).ok).toBe(true);
  });

  it('block a new draw while one is pending and requires the teacher to resolve it', () => {
    const cls = classOf(3);
    const session = createSession(cls, 8);
    const first = proposeDraw(session);
    if (!first.ok) throw new Error('expected proposal');
    expect(proposeDraw(first.session)).toEqual({ ok: false, reason: 'pending' });
    expect(updateSettings(first.session, { question: 'New question?' }).ok).toBe(false);
    // complexMode is presentation-only and may still be toggled while pending.
    expect(updateSettings(first.session, { complexMode: true }).ok).toBe(true);
  });

  it('cancel returns to the exact pre-draw state', () => {
    const cls = classOf(7);
    const session = createSession(cls, 99);
    const proposed = proposeDraw(session);
    if (!proposed.ok) throw new Error('expected proposal');
    const cancelled = cancelDraw(proposed.session);
    if (!cancelled.ok) throw new Error('cancel failed');
    expect(cancelled.session.pending).toBeNull();
    expect(cancelled.session.rngState).toBe(session.rngState);
    expect(cancelled.session.bag).toEqual(session.bag);
    expect(cancelled.session.cycleServed).toEqual(session.cycleServed);
    expect(cancelled.session.counts).toEqual(session.counts);
    expect(cancelled.session.events).toEqual(session.events);
    expect(validateSession(cancelled.session).ok).toBe(true);
  });

  it('undo restores counters, bag, seed and attendance together', () => {
    const cls = classOf(4);
    let session = createSession(cls, 55);
    const absentId = cls.pupils[0]?.id as string;
    session = (updateEligibility(session, { pupilId: absentId, attendance: 'absent' }) as { ok: true; session: Session }).session;
    session = drawAndCommit(session, 'answered');
    session = drawAndCommit(session, 'pass');
    const before = { counts: { ...session.counts }, rngState: session.rngState, events: session.events.length, lastInvitedId: session.lastInvitedId };
    const undone = undo(session);
    if (!undone.ok) throw new Error('undo failed');
    expect(undone.session.events).toHaveLength(before.events - 1);
    // The undone invitation is removed from that pupil's count.
    const removedEvent = session.events[session.events.length - 1];
    expect(undone.session.counts[removedEvent?.pupilId ?? '']).toBe((before.counts[removedEvent?.pupilId ?? ''] ?? 0) - 1);
    expect(undone.session.lastInvitedId).not.toBe(before.lastInvitedId);
    expect(undone.session.attendance[absentId]).toBe('absent');
    expect(undone.session.undoStack).toHaveLength(1);
    expect(validateSession(undone.session).ok).toBe(true);
    // A second undo returns to the state before the first invitation.
    const second = undo(undone.session);
    if (!second.ok) throw new Error('second undo failed');
    expect(second.session.events).toHaveLength(0);
    expect(Object.values(second.session.counts).every((count) => count === 0)).toBe(true);
    expect(second.session.attendance[absentId]).toBe('absent');
    expect(validateSession(second.session).ok).toBe(true);
  });

  it('keeps undo bounded to 50 committed transactions', () => {
    const cls = classOf(3);
    let session = createSession(cls, 4);
    for (let i = 0; i < 60; i += 1) session = drawAndCommit(session);
    expect(session.undoStack).toHaveLength(50);
    expect(session.events).toHaveLength(60);
    expect(validateSession(session).ok).toBe(true);
  });

  it('records a pending draw and completes it after a JSON reload', () => {
    const cls = classOf(5);
    const session = createSession(cls, 1234);
    const proposed = proposeDraw(session);
    if (!proposed.ok) throw new Error('expected proposal');
    const reloaded = JSON.parse(JSON.stringify(proposed.session)) as Session;
    expect(reloaded.pending?.pupilId).toBe(proposed.pending.pupilId);
    const committed = commitOutcome(reloaded, 'invited');
    if (!committed.ok) throw new Error('commit failed');
    expect(committed.session.counts[proposed.pending.pupilId]).toBe(1);
    expect(committed.session.pending).toBeNull();
    expect(validateSession(committed.session).ok).toBe(true);
  });

  it('coverage counts eligible pupils and excludes absent pupils', () => {
    const cls = classOf(5);
    let session = createSession(cls, 2);
    session = (updateEligibility(session, { pupilId: cls.pupils[0]?.id as string, attendance: 'absent' }) as { ok: true; session: Session }).session;
    for (let i = 0; i < 4; i += 1) session = drawAndCommit(session);
    expect(coverage(session)).toEqual({ current: 4, target: 1, distinctInvited: 4, eligibleCount: 4 });
    session = (updateSettings(session, { participationGoal: 2 }) as { ok: true; session: Session }).session;
    expect(coverage(session)).toEqual({ current: 0, target: 2, distinctInvited: 4, eligibleCount: 4 });
  });

  it('independent validator detects deliberately corrupted state', () => {
    const cls = classOf(4);
    let session = createSession(cls, 21);
    session = drawAndCommit(session, 'invited');
    session = drawAndCommit(session, 'pass');
    expect(validateSession(session).ok).toBe(true);

    const wrongCount = { ...session, counts: { ...session.counts, [cls.pupils[0]?.id as string]: 9 } };
    expect(validateSession(wrongCount).errors.join(' ')).toMatch(/event log contains/);

    const duplicateBag = { ...session, bag: [cls.pupils[3]?.id as string, cls.pupils[3]?.id as string] };
    expect(validateSession(duplicateBag).errors.join(' ')).toMatch(/duplicate/i);

    const servedId = session.events[0]?.pupilId as string;
    const bagWithServed = { ...session, bag: [servedId], cycleServed: [servedId] };
    expect(validateSession(bagWithServed).errors.join(' ')).toMatch(/served in this cycle/);

    const pendingProposal = proposeDraw(session);
    if (!pendingProposal.ok) throw new Error('expected proposal');
    const corruptPending = {
      ...pendingProposal.session,
      attendance: { ...pendingProposal.session.attendance, [pendingProposal.pending.pupilId]: 'absent' as const },
    };
    expect(validateSession(corruptPending).errors.join(' ')).toMatch(/not currently eligible/);

    // A fake commit outside the replayed eligible set: the log says the pupil
    // was paused before the commit, while the event and count agree.
    const victim = cls.pupils[3]?.id as string;
    const fakeEvents = [
      ...session.events,
      { id: '22222222-2222-4222-8222-222222222222', pupilId: victim, kind: 'invited' as const, mode: 'balanced' as const, sequence: 3, createdAt: new Date().toISOString() },
    ];
    const fakeLog = [
      ...session.log,
      { id: '33333333-3333-4333-8333-333333333333', kind: 'eligibility-change' as const, detail: `${victim}:paused=true`, createdAt: new Date().toISOString(), revision: session.revision + 1 },
      { id: '44444444-4444-4444-8444-444444444444', kind: 'commit' as const, detail: `balanced:${victim}:invited`, createdAt: new Date().toISOString(), revision: session.revision + 2 },
    ];
    const fake = { ...session, events: fakeEvents, counts: { ...session.counts, [victim]: 1 }, log: fakeLog };
    expect(validateSession(fake).errors.join(' ')).toMatch(/outside the replayed eligible set/);
  });
});
