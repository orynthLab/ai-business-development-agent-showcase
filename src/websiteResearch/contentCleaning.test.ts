import { describe, expect, it } from 'vitest';
import { cleanPageTexts } from './contentCleaning';

describe('cleanPageTexts', () => {
  it('strips cookie-banner and privacy/terms boilerplate wherever it appears', () => {
    const result = cleanPageTexts({
      Home: 'We build warehouse robots. We use cookies to improve your experience. See our Privacy Policy for details.',
    });

    expect(result.Home).toBe('We build warehouse robots.');
  });

  it('strips copyright and "all rights reserved" footer lines', () => {
    const result = cleanPageTexts({ Home: 'Acme builds robots. © 2026 Acme Inc. All rights reserved.' });
    expect(result.Home).toBe('Acme builds robots.');
  });

  it('strips a standalone navigation label as its own segment (defense in depth for nav not wrapped in a <nav> tag)', () => {
    // Real <nav>/<footer> stripping happens at the DOM level in textExtraction.ts;
    // this is a safety net for stray nav-like text that slips through as its own sentence.
    const result = cleanPageTexts({ Home: 'Contact. We build warehouse robots for logistics.' });
    expect(result.Home).toBe('We build warehouse robots for logistics.');
  });

  it('removes content duplicated verbatim across 2+ pages (shared nav/footer), keeping page-specific content', () => {
    const result = cleanPageTexts({
      Home: 'Acme builds warehouse robots. Trusted by logistics leaders worldwide.',
      About: 'Acme was founded in 2019. Trusted by logistics leaders worldwide.',
    });

    expect(result.Home).toBe('Acme builds warehouse robots.');
    expect(result.About).toBe('Acme was founded in 2019.');
  });

  it('does not remove page-specific content when only one page is provided', () => {
    const result = cleanPageTexts({ Home: 'Acme builds warehouse robots. Acme builds warehouse robots.' });
    // No cross-page dedup with a single page — only within-page exact repeats aren't targeted by this rule.
    expect(result.Home).toContain('Acme builds warehouse robots.');
  });

  it('returns an empty string for a page that is entirely boilerplate', () => {
    const result = cleanPageTexts({ Home: 'Cookie Policy. Privacy Policy. Terms of Service.' });
    expect(result.Home).toBe('');
  });
});
