import { enGb, type TranslationKey } from './en-GB';
import { zhHans } from './zh-Hans';
import type { Locale } from '../domain/types';

export type { TranslationKey };
export type Translate = (key: TranslationKey, vars?: Record<string, string | number>) => string;

const dictionaries: Record<Locale, Record<TranslationKey, string>> = {
  'en-GB': enGb,
  'zh-Hans': zhHans,
};

export function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
}

/**
 * Translate a key. Values may contain "singular|plural"; the singular is
 * chosen only when vars.count === 1. Chinese strings simply repeat the same
 * text on both sides where needed.
 */
export function createTranslator(locale: Locale): Translate {
  const dict = dictionaries[locale] ?? enGb;
  return (key, vars) => {
    const raw = dict[key] ?? enGb[key] ?? key;
    let chosen = raw;
    if (raw.includes('|')) {
      const [one, other] = raw.split('|');
      chosen = vars && Number(vars.count) === 1 ? (one as string) : (other ?? one ?? raw);
    }
    return interpolate(chosen, vars);
  };
}

export function dateFormatter(locale: Locale): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(locale === 'zh-Hans' ? 'zh-CN' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function numberFormatter(locale: Locale, maximumFractionDigits = 1): Intl.NumberFormat {
  return new Intl.NumberFormat(locale === 'zh-Hans' ? 'zh-CN' : 'en-GB', { maximumFractionDigits });
}

export const localeTag = (locale: Locale): string => (locale === 'zh-Hans' ? 'zh-CN' : 'en-GB');
export const translationKeys = Object.keys(enGb) as TranslationKey[];
export { enGb, zhHans };
