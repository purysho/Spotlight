import { MAX_SKILLS, MAX_SKILL_NAME } from './constants';
import { newId, nowIso, textLength } from './ids';
import type { ClassRoom, Skill } from './types';

export const SKILL_RATINGS = [1, 2, 3, 4, 5] as const;
export type SkillRating = 0 | 1 | 2 | 3 | 4 | 5;

export function addSkill(cls: ClassRoom, name: string): { class: ClassRoom; error?: 'empty' | 'too-long' | 'duplicate' | 'limit' } {
  const cleaned = name.trim().replace(/\s+/gu, ' ');
  if (!cleaned) return { class: cls, error: 'empty' };
  if (textLength(cleaned) > MAX_SKILL_NAME) return { class: cls, error: 'too-long' };
  if (cls.skills.length >= MAX_SKILLS) return { class: cls, error: 'limit' };
  const key = cleaned.toLocaleLowerCase();
  if (cls.skills.some((skill) => skill.name.toLocaleLowerCase() === key)) return { class: cls, error: 'duplicate' };
  const skill: Skill = { id: newId(), name: cleaned, createdAt: nowIso() };
  return { class: { ...cls, skills: [...cls.skills, skill], updatedAt: nowIso() } };
}

export function renameSkill(cls: ClassRoom, skillId: string, name: string): { class: ClassRoom; error?: 'empty' | 'too-long' | 'duplicate' | 'missing' } {
  const cleaned = name.trim().replace(/\s+/gu, ' ');
  if (!cls.skills.some((skill) => skill.id === skillId)) return { class: cls, error: 'missing' };
  if (!cleaned) return { class: cls, error: 'empty' };
  if (textLength(cleaned) > MAX_SKILL_NAME) return { class: cls, error: 'too-long' };
  const key = cleaned.toLocaleLowerCase();
  if (cls.skills.some((skill) => skill.id !== skillId && skill.name.toLocaleLowerCase() === key)) return { class: cls, error: 'duplicate' };
  return {
    class: {
      ...cls,
      skills: cls.skills.map((skill) => (skill.id === skillId ? { ...skill, name: cleaned } : skill)),
      updatedAt: nowIso(),
    },
  };
}

/** Removing a skill also removes its private ratings. The UI asks for confirmation first. */
export function removeSkill(cls: ClassRoom, skillId: string): ClassRoom {
  const skillRatings: Record<string, Record<string, number>> = {};
  for (const [pupilId, ratings] of Object.entries(cls.skillRatings)) {
    const next: Record<string, number> = {};
    for (const [key, rating] of Object.entries(ratings)) {
      if (key !== skillId) next[key] = rating;
    }
    if (Object.keys(next).length > 0) skillRatings[pupilId] = next;
  }
  return {
    ...cls,
    skills: cls.skills.filter((skill) => skill.id !== skillId),
    skillRatings,
    updatedAt: nowIso(),
  };
}

/** rating 0 clears the observation. 1..5 are teacher-entered, never inferred. */
export function setSkillRating(cls: ClassRoom, pupilId: string, skillId: string, rating: number): ClassRoom {
  if (!Number.isInteger(rating) || rating < 0 || rating > 5) return cls;
  if (!cls.pupils.some((pupil) => pupil.id === pupilId)) return cls;
  if (!cls.skills.some((skill) => skill.id === skillId)) return cls;
  const current = { ...cls.skillRatings[pupilId] };
  if (rating === 0) delete current[skillId];
  else current[skillId] = rating;
  const skillRatings = { ...cls.skillRatings };
  if (Object.keys(current).length === 0) delete skillRatings[pupilId];
  else skillRatings[pupilId] = current;
  return { ...cls, skillRatings, updatedAt: nowIso() };
}

export function skillAverage(cls: ClassRoom, skillId: string): number | null {
  const values: number[] = [];
  for (const ratings of Object.values(cls.skillRatings)) {
    const value = ratings[skillId];
    if (typeof value === 'number' && value >= 1 && value <= 5) values.push(value);
  }
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function pupilSkillAverage(cls: ClassRoom, pupilId: string): number | null {
  const values = Object.values(cls.skillRatings[pupilId] ?? {}).filter((value) => value >= 1 && value <= 5);
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function assessedPupilCount(cls: ClassRoom): number {
  return Object.values(cls.skillRatings).filter((ratings) => Object.keys(ratings).length > 0).length;
}
