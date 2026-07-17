// Hard caps on how much of a site gets processed (project-owner
// refinement after Phase 4 review): a configurable maximum page count
// and a configurable maximum combined content size, so a large site
// can't blow up crawl time or AI prompt cost.

/** Caps the number of subpages fetched in addition to the homepage. `maxPages` counts the homepage itself. */
export function limitPageCount<T>(pages: T[], maxPages: number): T[] {
  const maxSubpages = Math.max(0, maxPages - 1); // 1 slot reserved for Home
  return pages.slice(0, maxSubpages);
}

/**
 * Caps the combined size of all page texts to `maxContentChars`,
 * preserving page order and truncating whichever page crosses the
 * budget rather than dropping it entirely.
 */
export function limitContentChars(pageTexts: Record<string, string>, maxContentChars: number): Record<string, string> {
  const result: Record<string, string> = {};
  let remaining = maxContentChars;

  for (const [label, text] of Object.entries(pageTexts)) {
    if (remaining <= 0) break;
    const slice = text.slice(0, remaining);
    if (slice.length > 0) {
      result[label] = slice;
      remaining -= slice.length;
    }
  }

  return result;
}
