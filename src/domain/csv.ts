import { clampText, newId, nowIso, textLength } from './ids';
import type { ClassRoom, Locale, Pupil, Session } from './types';
import { MAX_NAME, MAX_PUPILS, initialLabels, rosterInOrder } from './engine';

export interface CsvParseResult {
  names: string[];
  aliases: Array<string | null>;
  errors: string[];
  duplicates: Array<{ name: string; count: number }>;
  truncated: boolean;
  skippedHeader: boolean;
}

const HEADER_WORDS = new Set([
  'name',
  'student',
  'student name',
  'student_name',
  'displayname',
  'display_name',
  'pupil',
  'full name',
  '姓名',
  '学生',
  '名字',
]);
const ALIAS_WORDS = new Set(['alias', 'label', 'seat', 'seat label', 'seat_label', '代号', '座位', '标签', '匿名']);

/** RFC-4180-style parser that also tolerates pasted one-name-per-line text. */
export function parseCsvRows(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] as string;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''));
}

/**
 * Reads a roster from pasted lines or CSV. The first column is always the
 * display name. A quoted CSV header may name an "alias"/"seat label" column.
 * No cell is ever interpreted as HTML, a formula or executable content.
 */
export function parseRosterText(input: string): CsvParseResult {
  const rows = parseCsvRows(input);
  const errors: string[] = [];
  const names: string[] = [];
  const aliases: Array<string | null> = [];
  let skippedHeader = false;
  let aliasIndex = -1;
  let start = 0;
  const first = rows[0];
  if (first) {
    const lowered = first.map((cell) => cell.trim().toLowerCase());
    if (lowered[0] !== undefined && HEADER_WORDS.has(lowered[0])) {
      skippedHeader = true;
      start = 1;
      const foundAlias = lowered.findIndex((cell) => ALIAS_WORDS.has(cell));
      aliasIndex = foundAlias > 0 ? foundAlias : -1;
    }
  }
  let truncated = false;
  for (let r = start; r < rows.length; r += 1) {
    const cells = rows[r] as string[];
    const rawName = (cells[0] ?? '').trim().replace(/\s+/gu, ' ');
    if (!rawName) continue;
    if (names.length >= MAX_PUPILS) {
      truncated = true;
      break;
    }
    const clamped = clampText(rawName, MAX_NAME);
    if (clamped.truncated) truncated = true;
    names.push(clamped.value);
    const rawAlias = aliasIndex >= 0 ? (cells[aliasIndex] ?? '').trim().replace(/\s+/gu, ' ') : '';
    aliases.push(rawAlias ? clampText(rawAlias, MAX_NAME).value : null);
  }
  if (rows.length === 0) errors.push('empty-roster');
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  const duplicates = Array.from(counts.entries())
    .filter(([, count]) => count > 1)
    .map(([name, count]) => ({ name, count }));
  return { names, aliases, errors, duplicates, truncated, skippedHeader };
}

export function defaultAliasPrefix(locale: Locale): string {
  return locale === 'zh-Hans' ? '学生' : 'Student';
}

export function seatLabel(prefix: string, index: number, total: number): string {
  const width = Math.max(2, String(total).length);
  return `${prefix} ${String(index + 1).padStart(width, '0')}`;
}

/** Turn parsed names into pupils. Aliases are unique by construction. */
export function pupilsFromParsed(
  parsed: CsvParseResult,
  locale: Locale,
  existing: readonly Pupil[] = [],
): { pupils: Pupil[]; duplicatesResolved: number; usedFallbackAliases: number } {
  const prefix = defaultAliasPrefix(locale);
  const usedAliases = new Set(existing.map((pupil) => pupil.alias));
  const usedNames = new Set(existing.map((pupil) => pupil.displayName));
  const total = existing.length + parsed.names.length;
  let duplicatesResolved = 0;
  let usedFallbackAliases = 0;
  const pupils: Pupil[] = [];
  parsed.names.forEach((name, index) => {
    let alias = parsed.aliases[index] ?? null;
    let displayName = name;
    if (!alias || usedAliases.has(alias)) {
      if (alias) usedFallbackAliases += 1;
      alias = null;
    }
    if (usedNames.has(displayName)) duplicatesResolved += 1;
    const baseIndex = existing.length + index;
    if (!alias) {
      let candidate = seatLabel(prefix, baseIndex, Math.max(total, baseIndex + 1));
      let bump = baseIndex;
      while (usedAliases.has(candidate)) {
        bump += 1;
        candidate = seatLabel(prefix, bump, Math.max(total, bump + 1));
      }
      alias = candidate;
    }
    usedAliases.add(alias);
    usedNames.add(displayName);
    pupils.push({ id: newId(), displayName, alias, enabled: true });
  });
  return { pupils, duplicatesResolved, usedFallbackAliases };
}

/** A display label that is guaranteed readable when the alias/name is very long. */
export function shortLabel(label: string, max = 28): string {
  const chars = Array.from(label);
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : label;
}

export function createClassFromNames(
  title: string,
  names: string[],
  aliases: Array<string | null>,
  locale: Locale,
): ClassRoom {
  const parsed: CsvParseResult = {
    names,
    aliases,
    errors: [],
    duplicates: [],
    truncated: false,
    skippedHeader: false,
  };
  const { pupils } = pupilsFromParsed(parsed, locale);
  const now = nowIso();
  return {
    id: newId(),
    title: clampText(title.trim() || (locale === 'zh-Hans' ? '未命名班级' : 'Untitled class'), 100).value,
    pupils,
    skills: [],
    skillRatings: {},
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
  };
}

/**
 * Spreadsheet programs treat cells starting with = + - @ (or tab/CR) as
 * formulas. Prefixing with an apostrophe keeps the cell as literal text.
 */
export function formulaSafeCell(value: string): string {
  const text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) return `'${text}`;
  return text;
}

export function csvCell(value: string | number): string {
  const safe = formulaSafeCell(String(value));
  if (/[",\r\n]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

export function toCsv(rows: Array<Array<string | number>>): string {
  return `${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** Default export: seat labels and aggregate counts only, never student names. */
export function buildAggregateCsv(session: Session): string {
  const rows: Array<Array<string | number>> = [['seat_label', 'invitations', 'answered', 'passed']];
  const labels = initialLabels(session);
  for (const entry of rosterInOrder(session.rosterSnapshot)) {
    if (!entry.enabled) continue;
    const events = session.events.filter((event) => event.pupilId === entry.id);
    const label =
      session.settings.aliasMode === 'name'
        ? entry.alias
        : session.settings.aliasMode === 'initials'
          ? labels.get(entry.id) ?? entry.alias
          : entry.alias;
    rows.push([
      label,
      events.length,
      events.filter((event) => event.kind === 'answered').length,
      events.filter((event) => event.kind === 'pass').length,
    ]);
  }
  return toCsv(rows);
}

/** Explicit private export: includes display names, aliases and attendance. */
export function buildNamedCsv(session: Session): string {
  const rows: Array<Array<string | number>> = [
    ['display_name', 'seat_label', 'eligible', 'attendance', 'paused', 'invitations', 'answered', 'passed'],
  ];
  for (const entry of rosterInOrder(session.rosterSnapshot)) {
    const events = session.events.filter((event) => event.pupilId === entry.id);
    rows.push([
      entry.displayName,
      entry.alias,
      entry.enabled && session.attendance[entry.id] !== 'absent' && !session.pausedIds.includes(entry.id) ? 'yes' : 'no',
      session.attendance[entry.id] ?? 'present',
      session.pausedIds.includes(entry.id) ? 'yes' : 'no',
      events.length,
      events.filter((event) => event.kind === 'answered').length,
      events.filter((event) => event.kind === 'pass').length,
    ]);
  }
  return toCsv(rows);
}

export function safeTitleForFile(title: string): string {
  const cleaned = title.replace(/[^\p{L}\p{N} _-]/gu, '').trim().replace(/\s+/gu, '-');
  return (cleaned || 'Spotlight-class').slice(0, 48);
}

export { textLength };
