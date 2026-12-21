import { newId } from './ids';
import { textLength } from './ids';
import { MAX_CLASSES, MAX_CLASS_TITLE, MAX_NAME, MAX_QUESTION, MAX_SKILLS, MAX_PUPILS, MODES } from './constants';
import { validateSession } from './validator';
import type {
  AppSettings,
  BackupFile,
  ClassRoom,
  HistoryRecord,
  Locale,
  Session,
  Skill,
} from './types';

export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;
export const BACKUP_SCHEMA_VERSION = 1;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

export function defaultAppSettings(locale: Locale = 'en-GB'): AppSettings {
  return { locale, theme: 'system', historyOptIn: false, historyLimit: 25, complexMode: false };
}

export function isAppSettings(value: unknown): value is AppSettings {
  if (!value || typeof value !== 'object') return false;
  const s = value as Record<string, unknown>;
  return (
    (s.locale === 'en-GB' || s.locale === 'zh-Hans') &&
    (s.theme === 'system' || s.theme === 'light' || s.theme === 'dark') &&
    typeof s.historyOptIn === 'boolean' &&
    typeof s.historyLimit === 'number' &&
    [10, 25, 50, 100, 250].includes(s.historyLimit) &&
    typeof s.complexMode === 'boolean'
  );
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function validateSkill(value: unknown, seen: Set<string>, errors: string[], prefix: string): value is Skill {
  if (!value || typeof value !== 'object') {
    errors.push(`${prefix}: invalid skill`);
    return false;
  }
  const s = value as Record<string, unknown>;
  if (!isUuid(s.id)) errors.push(`${prefix}: malformed skill ID`);
  else if (seen.has(s.id)) errors.push(`${prefix}: duplicate skill ID`);
  else seen.add(s.id);
  if (!isString(s.name) || s.name.trim() === '' || textLength(s.name) > 60) errors.push(`${prefix}: invalid skill name`);
  if (!isIsoDate(s.createdAt)) errors.push(`${prefix}: invalid skill timestamp`);
  return true;
}

export interface BackupValidation {
  ok: boolean;
  errors: string[];
  backup?: BackupFile;
}

/** Strict, versioned backup validation. Unknown versions and malformed IDs are rejected. */
export function validateBackup(value: unknown, byteLength = 0): BackupValidation {
  const errors: string[] = [];
  if (byteLength > MAX_BACKUP_BYTES) errors.push('Backup exceeds 10 MB');
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, errors: ['Backup must be a JSON object'] };
  const b = value as Record<string, unknown>;
  if (b.app !== 'spotlight') errors.push('This is not a Spotlight backup');
  if (b.schemaVersion !== BACKUP_SCHEMA_VERSION) errors.push('Unsupported backup schema version');
  if (!isIsoDate(b.exportedAt)) errors.push('Invalid export timestamp');
  if (!Array.isArray(b.classes)) errors.push('Backup classes must be an array');
  const classList = Array.isArray(b.classes) ? (b.classes as unknown[]) : [];
  if (classList.length > MAX_CLASSES) errors.push(`Backup exceeds ${MAX_CLASSES} classes`);
  const classIds = new Set<string>();
  const pupilIds = new Set<string>();
  const skillIds = new Set<string>();
  const classes: ClassRoom[] = [];

  classList.forEach((raw, ci) => {
    const prefix = `classes[${ci}]`;
    if (!raw || typeof raw !== 'object') {
      errors.push(`${prefix}: invalid class`);
      return;
    }
    const c = raw as Record<string, unknown>;
    if (!isUuid(c.id)) errors.push(`${prefix}: malformed class ID`);
    else if (classIds.has(c.id)) errors.push(`${prefix}: duplicate class ID`);
    else classIds.add(c.id);
    if (!isString(c.title) || c.title.trim() === '' || textLength(c.title) > MAX_CLASS_TITLE) errors.push(`${prefix}: invalid class title`);
    if (c.schemaVersion !== 1) errors.push(`${prefix}: unsupported class schema`);
    if (!isIsoDate(c.createdAt) || !isIsoDate(c.updatedAt)) errors.push(`${prefix}: invalid class timestamps`);
    if (!Array.isArray(c.pupils)) errors.push(`${prefix}: pupils must be an array`);
    const pupilsRaw = Array.isArray(c.pupils) ? (c.pupils as unknown[]) : [];
    if (pupilsRaw.length > MAX_PUPILS) errors.push(`${prefix}: more than ${MAX_PUPILS} pupils`);
    const pupils: ClassRoom['pupils'] = [];
    pupilsRaw.forEach((rawPupil, pi) => {
      const p = rawPupil as Record<string, unknown> | null;
      if (!p || typeof p !== 'object') {
        errors.push(`${prefix}.pupils[${pi}]: invalid pupil`);
        return;
      }
      if (!isUuid(p.id)) errors.push(`${prefix}.pupils[${pi}]: malformed pupil ID`);
      else if (pupilIds.has(p.id)) errors.push(`${prefix}.pupils[${pi}]: duplicate pupil ID`);
      else pupilIds.add(p.id);
      if (!isString(p.displayName) || p.displayName.trim() === '' || textLength(p.displayName) > MAX_NAME) errors.push(`${prefix}.pupils[${pi}]: invalid display name`);
      if (!isString(p.alias) || p.alias.trim() === '' || textLength(p.alias) > MAX_NAME) errors.push(`${prefix}.pupils[${pi}]: invalid alias`);
      if (typeof p.enabled !== 'boolean') errors.push(`${prefix}.pupils[${pi}]: enabled must be boolean`);
      pupils.push({
        id: String(p.id),
        displayName: String(p.displayName),
        alias: String(p.alias),
        enabled: Boolean(p.enabled),
      });
    });

    const skillsRaw = Array.isArray(c.skills) ? (c.skills as unknown[]) : [];
    if (c.skills !== undefined && !Array.isArray(c.skills)) errors.push(`${prefix}: skills must be an array`);
    if (skillsRaw.length > MAX_SKILLS) errors.push(`${prefix}: more than ${MAX_SKILLS} skills`);
    const skills: Skill[] = [];
    skillsRaw.forEach((skill, si) => {
      if (validateSkill(skill, skillIds, errors, `${prefix}.skills[${si}]`)) {
        skills.push(skill as Skill);
      }
    });

    const ratingsRaw = c.skillRatings && typeof c.skillRatings === 'object' && !Array.isArray(c.skillRatings) ? (c.skillRatings as Record<string, unknown>) : {};
    const skillRatings: Record<string, Record<string, number>> = {};
    const pupilIdSet = new Set(pupils.map((p) => p.id));
    const skillIdSet = new Set(skills.map((s) => s.id));
    for (const [pupilId, rawRatings] of Object.entries(ratingsRaw)) {
      if (!pupilIdSet.has(pupilId)) {
        errors.push(`${prefix}.skillRatings: unknown pupil ${pupilId}`);
        continue;
      }
      if (!rawRatings || typeof rawRatings !== 'object' || Array.isArray(rawRatings)) {
        errors.push(`${prefix}.skillRatings.${pupilId}: invalid`);
        continue;
      }
      const ratings: Record<string, number> = {};
      for (const [skillId, rating] of Object.entries(rawRatings as Record<string, unknown>)) {
        if (!skillIdSet.has(skillId)) {
          errors.push(`${prefix}.skillRatings.${pupilId}: unknown skill ${skillId}`);
          continue;
        }
        if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 0 || rating > 5) {
          errors.push(`${prefix}.skillRatings.${pupilId}.${skillId}: rating must be 0..5`);
          continue;
        }
        if (rating > 0) ratings[skillId] = rating;
      }
      if (Object.keys(ratings).length > 0) skillRatings[pupilId] = ratings;
    }

    classes.push({
      id: String(c.id),
      title: String(c.title),
      pupils,
      skills,
      skillRatings,
      createdAt: String(c.createdAt),
      updatedAt: String(c.updatedAt),
      schemaVersion: 1,
    });
  });

  let activeSession: Session | null = null;
  if (b.activeSession !== null && b.activeSession !== undefined) {
    const candidate = b.activeSession as Session;
    if (!candidate || typeof candidate !== 'object') {
      errors.push('activeSession must be an object or null');
    } else {
      if (!isUuid(candidate.id)) errors.push('activeSession: malformed session ID');
      if (!classIds.has(candidate.classId)) errors.push('activeSession: class reference is broken');
      if (!Array.isArray(candidate.rosterSnapshot) || candidate.rosterSnapshot.some((entry) => !isUuid(entry.id))) {
        errors.push('activeSession: malformed roster snapshot');
      }
      if (!Array.isArray(candidate.events) || candidate.events.some((event) => !isUuid(event.id) || !isUuid(event.pupilId))) {
        errors.push('activeSession: malformed event IDs');
      } else {
        const validation = validateSession(candidate);
        errors.push(...validation.errors.map((error) => `activeSession: ${error}`));
      }
      activeSession = candidate;
    }
  }

  const history: HistoryRecord[] = [];
  if (b.history !== undefined && !Array.isArray(b.history)) errors.push('Backup history must be an array');
  if (Array.isArray(b.history)) {
    if (b.history.length > 500) errors.push('Backup history exceeds 500 records');
    b.history.slice(0, 501).forEach((raw, hi) => {
      const prefix = `history[${hi}]`;
      const h = raw as Record<string, unknown> | null;
      if (!h || typeof h !== 'object') {
        errors.push(`${prefix}: invalid record`);
        return;
      }
      if (!isUuid(h.id)) errors.push(`${prefix}: malformed ID`);
      if (!isUuid(h.classId)) errors.push(`${prefix}: malformed class ID`);
      if (!classIds.has(String(h.classId))) errors.push(`${prefix}: broken class reference`);
      if (!isString(h.classTitle)) errors.push(`${prefix}: invalid class title`);
      if (!isIsoDate(h.startedAt) || !isIsoDate(h.endedAt)) errors.push(`${prefix}: invalid timestamps`);
      if (h.schemaVersion !== 1) errors.push(`${prefix}: unsupported schema`);
      if (!Array.isArray(h.roster) || !Array.isArray(h.events) || !h.counts || typeof h.counts !== 'object') {
        errors.push(`${prefix}: missing roster, events or counts`);
        return;
      }
      const byMode = (h.byMode ?? {}) as Record<string, unknown>;
      for (const mode of MODES) {
        if (typeof byMode[mode] !== 'number') errors.push(`${prefix}: invalid mode totals`);
      }
      history.push(h as unknown as HistoryRecord);
    });
  }

  let settings: AppSettings = defaultAppSettings('en-GB');
  if (b.settings !== undefined) {
    if (!isAppSettings(b.settings)) errors.push('Backup settings are invalid');
    else settings = b.settings;
  }

  if (errors.length > 0) return { ok: false, errors };
  const backup: BackupFile = {
    app: 'spotlight',
    schemaVersion: 1,
    exportedAt: String(b.exportedAt),
    classes,
    activeSession,
    history,
    settings,
  };
  return { ok: true, errors: [], backup };
}

/** Merge backup classes into the current library with brand-new IDs everywhere. */
export function remapBackupForMerge(backup: BackupFile): {
  classes: ClassRoom[];
  history: HistoryRecord[];
} {
  const classMap = new Map<string, string>();
  const pupilMap = new Map<string, string>();
  const skillMap = new Map<string, string>();
  const classes: ClassRoom[] = backup.classes.map((cls) => {
    const newClassId = newId();
    classMap.set(cls.id, newClassId);
    const pupils = cls.pupils.map((pupil) => {
      const id = newId();
      pupilMap.set(pupil.id, id);
      return { ...pupil, id };
    });
    const skills = cls.skills.map((skill) => {
      const id = newId();
      skillMap.set(skill.id, id);
      return { ...skill, id };
    });
    const skillRatings: Record<string, Record<string, number>> = {};
    for (const [pupilId, ratings] of Object.entries(cls.skillRatings)) {
      const mappedPupil = pupilMap.get(pupilId);
      if (!mappedPupil) continue;
      const mapped: Record<string, number> = {};
      for (const [skillId, rating] of Object.entries(ratings)) {
        const mappedSkill = skillMap.get(skillId);
        if (mappedSkill) mapped[mappedSkill] = rating;
      }
      skillRatings[mappedPupil] = mapped;
    }
    return { ...cls, id: newClassId, pupils, skills, skillRatings };
  });
  const history: HistoryRecord[] = backup.history
    .filter((record) => classMap.has(record.classId))
    .map((record) => ({
      ...record,
      id: newId(),
      classId: classMap.get(record.classId) as string,
      counts: Object.fromEntries(
        Object.entries(record.counts)
          .map(([pupilId, count]) => [pupilMap.get(pupilId), count] as const)
          .filter((entry): entry is readonly [string, number] => typeof entry[0] === 'string'),
      ),
      roster: record.roster.map((entry) => ({
        ...entry,
        id: pupilMap.get(entry.id) ?? entry.id,
      })),
      events: record.events.map((event) => ({
        ...event,
        id: newId(),
        pupilId: pupilMap.get(event.pupilId) ?? event.pupilId,
      })),
    }));
  return { classes, history };
}

export function createBackup(
  classes: ClassRoom[],
  activeSession: Session | null,
  history: HistoryRecord[],
  settings: AppSettings,
): BackupFile {
  return {
    app: 'spotlight',
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    classes,
    activeSession,
    history,
    settings,
  };
}

export function maxSkillName(): number {
  return 60;
}

export function maxQuestion(): number {
  return MAX_QUESTION;
}
