import { newId, nowIso } from './ids';
import { clampText } from './ids';
import type { ClassRoom, Locale, Pupil, Skill } from './types';

function aliasPrefix(locale: Locale): string {
  return locale === 'zh-Hans' ? '学生' : 'Student';
}

/** Fictional demo rosters. No real pupil data is bundled. */
export function createDemoClass(locale: Locale, size: 24 | 56 = 24): ClassRoom {
  const prefix = aliasPrefix(locale);
  const pupils: Pupil[] = [];
  for (let i = 1; i <= size; i += 1) {
    const label = `${prefix} ${String(i).padStart(2, '0')}`;
    pupils.push({ id: newId(), displayName: label, alias: label, enabled: true });
  }
  const skills: Skill[] = [
    { id: newId(), name: locale === 'zh-Hans' ? '表达清晰度' : 'Clarity of expression', createdAt: nowIso() },
    { id: newId(), name: locale === 'zh-Hans' ? '论据与例子' : 'Evidence and examples', createdAt: nowIso() },
    { id: newId(), name: locale === 'zh-Hans' ? '倾听与回应' : 'Listening and responding', createdAt: nowIso() },
  ];
  const skillRatings: Record<string, Record<string, number>> = {};
  // A little fictional starting data makes the skill map meaningful in the demo.
  pupils.slice(0, 6).forEach((pupil, index) => {
    const ratings: Record<string, number> = {};
    skills.forEach((skill, skillIndex) => {
      const rating = 2 + ((index + skillIndex * 2) % 3);
      ratings[skill.id] = rating;
    });
    skillRatings[pupil.id] = ratings;
  });
  const now = nowIso();
  const title =
    size === 24
      ? locale === 'zh-Hans'
        ? '5A 班（24 人演示）'
        : 'Class 5A · 24 pupils (demo)'
      : locale === 'zh-Hans'
        ? '12B 班（56 人演示）'
        : 'Class 12B · 56 pupils (demo)';
  return {
    id: newId(),
    title: clampText(title, 100).value,
    pupils,
    skills,
    skillRatings,
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
  };
}
