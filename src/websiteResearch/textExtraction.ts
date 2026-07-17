import { load } from 'cheerio';

// DOM-level structural noise removed before text is ever extracted —
// far more reliable than trying to pattern-match nav/footer text after
// it's already been flattened into a single string (project-owner
// refinement after Phase 4 review: "remove navigation, footers, cookie
// banners"). Residual boilerplate that isn't inside one of these tags
// (e.g. a footer built from plain <div>s) is handled by the text-level
// cleaning pass in `contentCleaning.ts`, which runs after this.
const STRUCTURAL_NOISE_SELECTOR = 'script, style, noscript, svg, template, nav, footer, header, aside';
const COOKIE_CONSENT_SELECTOR = '[id*="cookie" i], [class*="cookie" i], [id*="consent" i], [class*="consent" i], [id*="gdpr" i], [class*="gdpr" i]';

/** Extracts a page's visible text (no script/style/nav/footer/cookie-banner noise, whitespace collapsed). */
export function extractVisibleText(html: string): string {
  const $ = load(html);
  $(STRUCTURAL_NOISE_SELECTOR).remove();
  $(COOKIE_CONSENT_SELECTOR).remove();
  return $('body').text().replace(/\s+/g, ' ').trim();
}
