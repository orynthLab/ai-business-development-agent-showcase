// Sits between text extraction and AI summarization (project-owner
// refinement after Phase 4 review): strips navigation labels, footers,
// cookie/consent banners, and legal boilerplate, and removes content
// duplicated across multiple pages (nav/footer text extracted verbatim
// on every page) — so the AI prompt is built only from genuine
// business content, not site chrome.

const BOILERPLATE_PATTERNS: RegExp[] = [
  /cookie/i,
  /we (use|value) your privacy/i,
  /privacy policy/i,
  /terms (of|and) (service|use|conditions)/i,
  /all rights reserved/i,
  /copyright\s*(©|\(c\))?\s*\d{4}/i,
  /^©/,
  /subscribe to (our )?newsletter/i,
  /follow us on/i,
  /^(home|about|about us|services|solutions|products|contact|contact us|blog|careers|login|sign up|sign in|get started)[.!?]?$/i,
];

function isBoilerplateSegment(segment: string): boolean {
  return BOILERPLATE_PATTERNS.some((pattern) => pattern.test(segment));
}

/** Splits already-whitespace-collapsed page text into sentence-ish segments. */
function splitIntoSegments(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);
}

/**
 * Cleans a map of page label -> raw extracted text. Segments matching a
 * known boilerplate pattern are dropped everywhere. When more than one
 * page was fetched, a segment repeated verbatim across 2+ pages is also
 * dropped — genuine business content is normally page-specific, while
 * nav/footer/cookie-banner text repeats identically on every page.
 */
export function cleanPageTexts(pageTexts: Record<string, string>): Record<string, string> {
  const segmentsByPage = new Map<string, string[]>();
  for (const [label, text] of Object.entries(pageTexts)) {
    segmentsByPage.set(
      label,
      splitIntoSegments(text).filter((segment) => !isBoilerplateSegment(segment)),
    );
  }

  const pageCount = segmentsByPage.size;
  const segmentPageCounts = new Map<string, number>();
  for (const segments of segmentsByPage.values()) {
    for (const segment of new Set(segments)) {
      segmentPageCounts.set(segment, (segmentPageCounts.get(segment) ?? 0) + 1);
    }
  }

  const cleaned: Record<string, string> = {};
  for (const [label, segments] of segmentsByPage.entries()) {
    const kept = segments.filter((segment) => pageCount < 2 || (segmentPageCounts.get(segment) ?? 0) < 2);
    cleaned[label] = kept.join(' ').trim();
  }

  return cleaned;
}
