import { describe, expect, it } from 'vitest';
import { limitContentChars, limitPageCount } from './contentLimits';

describe('limitPageCount', () => {
  it('reserves one slot for Home and caps the rest', () => {
    const pages = ['About', 'Services', 'Contact', 'Careers', 'Team', 'Blog', 'Pricing', 'FAQ'];
    expect(limitPageCount(pages, 4)).toEqual(['About', 'Services', 'Contact']);
  });

  it('returns no subpages when maxPages is 1 (Home only)', () => {
    expect(limitPageCount(['About', 'Contact'], 1)).toEqual([]);
  });

  it('returns everything when the list is already within the limit', () => {
    expect(limitPageCount(['About', 'Contact'], 8)).toEqual(['About', 'Contact']);
  });
});

describe('limitContentChars', () => {
  it('keeps everything when total content is within budget', () => {
    const pageTexts = { Home: 'short text', About: 'also short' };
    expect(limitContentChars(pageTexts, 1000)).toEqual(pageTexts);
  });

  it('truncates the page that crosses the budget and drops everything after it', () => {
    const pageTexts = { Home: '12345', About: '1234567890', Contact: 'more text' };
    const result = limitContentChars(pageTexts, 10);

    expect(result).toEqual({ Home: '12345', About: '12345' });
  });

  it('drops a page entirely once the budget is already exhausted', () => {
    const pageTexts = { Home: '1234567890', About: 'anything' };
    expect(limitContentChars(pageTexts, 10)).toEqual({ Home: '1234567890' });
  });
});
