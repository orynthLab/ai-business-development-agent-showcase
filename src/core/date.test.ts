import { describe, expect, it } from 'vitest';
import { addDays, toIsoDate } from './date';

describe('toIsoDate', () => {
  it('formats a date as YYYY-MM-DD', () => {
    expect(toIsoDate(new Date(2026, 0, 5))).toBe('2026-01-05');
  });

  it('pads single-digit months and days', () => {
    expect(toIsoDate(new Date(2026, 8, 9))).toBe('2026-09-09');
  });
});

describe('addDays', () => {
  it('adds days, rolling over month/year boundaries', () => {
    expect(toIsoDate(addDays(new Date(2026, 6, 12), 30))).toBe('2026-08-11');
  });

  it('does not mutate the original date', () => {
    const original = new Date(2026, 6, 12);
    addDays(original, 30);
    expect(toIsoDate(original)).toBe('2026-07-12');
  });

  it('supports negative offsets', () => {
    expect(toIsoDate(addDays(new Date(2026, 6, 12), -1))).toBe('2026-07-11');
  });
});
