/** Shared structural checks used by both Email Generation (docs/07) and Follow-up Engine (docs/09) pre-send validation. */

export const PLACEHOLDER_PATTERNS: RegExp[] = [/\{\{.*?\}\}/, /\[company\]/i, /\[name\]/i, /\[your name\]/i, /\[insert/i, /lorem ipsum/i];

export function isLikelyValidEmailAddress(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}
