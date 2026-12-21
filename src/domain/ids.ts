/** ID and timestamp helpers. IDs are opaque UUIDs; nothing keys on a name. */
export function newId(): string {
  return globalThis.crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** Codepoint length keeps emoji and CJK characters counted like a teacher would. */
export function textLength(value: string): number {
  return Array.from(value).length;
}

export function clampText(value: string, max: number): { value: string; truncated: boolean } {
  const chars = Array.from(value);
  if (chars.length <= max) return { value, truncated: false };
  return { value: chars.slice(0, max).join(''), truncated: true };
}

export function asText(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : fallback;
}

export function toUint32(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff) {
    return value >>> 0;
  }
  return null;
}
