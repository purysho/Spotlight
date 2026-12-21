import { eligible, rosterInOrder } from './engine';
import { newId, nowIso } from './ids';
import type { HistoryRecord, SelectionMode, Session } from './types';

export function buildHistoryRecord(session: Session): HistoryRecord {
  const byMode: Record<SelectionMode, number> = { balanced: 0, shuffle: 0, random: 0, teacher: 0 };
  for (const event of session.events) byMode[event.mode] += 1;
  const eligibleSet = new Set(eligible(session).map((entry) => entry.id));
  const roster = rosterInOrder(session.rosterSnapshot).map((entry) => ({
    id: entry.id,
    displayName: entry.displayName,
    alias: entry.alias,
    count: session.counts[entry.id] ?? 0,
    eligible: eligibleSet.has(entry.id),
  }));
  return {
    id: newId(),
    classId: session.classId,
    classTitle: session.classTitle,
    startedAt: session.createdAt,
    endedAt: nowIso(),
    rosterCount: session.rosterSnapshot.length,
    eligibleCountAtEnd: eligibleSet.size,
    totalInvitations: session.events.length,
    distinctInvited: roster.filter((entry) => entry.count > 0).length,
    byMode,
    counts: { ...session.counts },
    roster,
    events: session.events.map((event) => ({ ...event })),
    schemaVersion: 1,
  };
}

export function historyPeak(record: HistoryRecord): number {
  return Object.values(record.counts).reduce((max, count) => Math.max(max, count), 0);
}

export function historyModeSummary(record: HistoryRecord): string {
  return (Object.entries(record.byMode) as Array<[SelectionMode, number]>)
    .filter(([, count]) => count > 0)
    .map(([mode, count]) => `${mode} ${count}`)
    .join(' · ');
}
