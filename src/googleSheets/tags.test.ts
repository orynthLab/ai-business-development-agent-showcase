import { describe, expect, it } from 'vitest';
import { mergeTags, parseTags, serializeTags } from './tags';

describe('parseTags', () => {
  it('splits a comma-separated cell and trims whitespace', () => {
    expect(parseTags('Startup, SaaS, AI')).toEqual(['Startup', 'SaaS', 'AI']);
  });

  it('drops empty entries', () => {
    expect(parseTags('Startup, , AI,')).toEqual(['Startup', 'AI']);
  });

  it('returns an empty array for an empty cell', () => {
    expect(parseTags('')).toEqual([]);
  });
});

describe('serializeTags', () => {
  it('joins tags back into a comma-separated cell', () => {
    expect(serializeTags(['Startup', 'SaaS', 'AI'])).toBe('Startup, SaaS, AI');
  });
});

describe('mergeTags', () => {
  it('appends a genuinely new tag', () => {
    expect(mergeTags(['Startup'], ['SaaS'])).toEqual(['Startup', 'SaaS']);
  });

  it('never removes an existing tag', () => {
    expect(mergeTags(['Startup', 'Hot Lead'], [])).toEqual(['Startup', 'Hot Lead']);
  });

  it('treats tags as case-insensitive and keeps the first-seen casing (Decision 12)', () => {
    expect(mergeTags(['AI'], ['ai'])).toEqual(['AI']);
    expect(mergeTags(['ai'], ['AI', 'SaaS'])).toEqual(['ai', 'SaaS']);
  });

  it('deduplicates within the incoming list too', () => {
    expect(mergeTags([], ['AI', 'ai', 'Ai'])).toEqual(['AI']);
  });
});
