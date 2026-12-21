import { isPublicPayload } from './domain/engine';
import type { PublicStagePayload } from './domain/types';

export const PUBLIC_STAGE_KEY = 'spotlight-public-stage-v1';
export const STAGE_CHANNEL = 'spotlight-stage-v1';

export type StageMessage = { type: 'payload'; payload: PublicStagePayload } | { type: 'clear' };

export function readStagePayload(): PublicStagePayload | null {
  try {
    const raw = localStorage.getItem(PUBLIC_STAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (isPublicPayload(parsed)) return parsed;
    return null;
  } catch {
    return null;
  }
}

export function writeStagePayload(payload: PublicStagePayload | null): void {
  try {
    if (payload) localStorage.setItem(PUBLIC_STAGE_KEY, JSON.stringify(payload));
    else localStorage.removeItem(PUBLIC_STAGE_KEY);
  } catch {
    // Storage may be unavailable; the BroadcastChannel path still works in this tab.
  }
}

/** Absolute monotonic epoch comparable across same-origin windows. */
export function nowMono(): number {
  return performance.timeOrigin + performance.now();
}

export function guessLocale(): 'en-GB' | 'zh-Hans' {
  return typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('zh') ? 'zh-Hans' : 'en-GB';
}

export function openProjectorWindow(): { supported: boolean; opened: boolean } {
  const desktop = window.spotlightDesktop;
  if (desktop?.openProjector) {
    desktop.openProjector();
    return { supported: true, opened: true };
  }
  if (typeof window.open !== 'function') return { supported: false, opened: false };
  try {
    const url = `${window.location.pathname}#/projector`;
    const popup = window.open(url, 'spotlight-projector', 'popup=yes,width=1280,height=720');
    if (!popup) return { supported: true, opened: false };
    popup.focus();
    return { supported: true, opened: true };
  } catch {
    return { supported: true, opened: false };
  }
}
