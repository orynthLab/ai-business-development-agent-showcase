// Business Summary structured-Markdown contract (project-owner
// refinement after Phase 4 review: "store Business Summary in a
// structured Markdown format so it can be reused by later phases").
// Business Analysis (docs/05-business-analysis-and-service-matching.md)
// and Email Generation both need to cite concrete evidence from the
// website — `parseBusinessSummary` gives them that as structured data
// instead of every module re-parsing prose independently.

export interface ParsedBusinessSummary {
  whatTheyDo: string;
  whoTheyServe: string;
  productsAndServices: string[];
  notableSignals: string[];
}

const HEADINGS = ['What They Do', 'Who They Serve', 'Products & Services', 'Notable Signals'] as const;

/** Dropped into the AI prompt so the model produces the exact structure this module expects. */
export const BUSINESS_SUMMARY_FORMAT_INSTRUCTIONS = `Format "businessSummary" as Markdown with exactly these four "##" headings, in this exact order: "What They Do", "Who They Serve", "Products & Services", "Notable Signals".
- Under "What They Do" and "Who They Serve": 1-2 plain sentences each.
- Under "Products & Services" and "Notable Signals": a Markdown bullet list ("- item" per line). If "Notable Signals" has nothing to report, write a single bullet "- None found".`;

/** Checks that all four required headings are present, in order — a malformed summary is rejected, not guessed at. */
export function isWellFormedBusinessSummary(markdown: string): boolean {
  const positions = HEADINGS.map((heading) => markdown.indexOf(`## ${heading}`));
  if (positions.some((position) => position === -1)) return false;
  return positions.every((position, index) => index === 0 || position > positions[index - 1]);
}

/** Parses a well-formed Business Summary back into structured data. */
export function parseBusinessSummary(markdown: string): ParsedBusinessSummary {
  const sections = splitSections(markdown);
  return {
    whatTheyDo: (sections.get('What They Do') ?? '').trim(),
    whoTheyServe: (sections.get('Who They Serve') ?? '').trim(),
    productsAndServices: parseBulletList(sections.get('Products & Services') ?? ''),
    notableSignals: parseBulletList(sections.get('Notable Signals') ?? ''),
  };
}

function splitSections(markdown: string): Map<string, string> {
  const sections = new Map<string, string>();
  const headingPattern = /^##\s+(.+?)\s*$/gm;
  const matches = [...markdown.matchAll(headingPattern)];

  for (let i = 0; i < matches.length; i++) {
    const heading = matches[i][1].trim();
    const contentStart = matches[i].index! + matches[i][0].length;
    const contentEnd = i + 1 < matches.length ? matches[i + 1].index! : markdown.length;
    sections.set(heading, markdown.slice(contentStart, contentEnd).trim());
  }

  return sections;
}

function parseBulletList(sectionText: string): string[] {
  return sectionText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('-'))
    .map((line) => line.replace(/^-+\s*/, '').trim())
    .filter((line) => line.length > 0 && line.toLowerCase() !== 'none found');
}
