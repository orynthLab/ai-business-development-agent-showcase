// Decision maker sources, per docs/06-decision-maker-discovery.md's
// configurable priority list. Each source implements `DecisionMakerSource`
// so a provider can be swapped without touching the orchestrator.

import type { AiProviderClient } from '../ai/aiProvider';
import { AppError } from '../core/errors';
import type { HtmlFetcher } from '../websiteResearch/htmlFetcher';
import { cleanPageTexts } from '../websiteResearch/contentCleaning';
import { findLinksByCategory } from '../websiteResearch/pageSelection';
import { extractVisibleText } from '../websiteResearch/textExtraction';
import type { CompanyRecord } from '../types/company';
import { buildDecisionMakerPrompt, computeConfidence, parseDecisionMakerMentions, selectByRolePriority } from './prompt';
import type { DecisionMakerCandidate, DecisionMakerSource } from './types';

export class DecisionMakerSourceNotConnectedError extends AppError {
  constructor(sourceName: string, integrationNote: string) {
    super(`Decision maker source "${sourceName}" is not connected yet: ${integrationNote}`, 'DECISION_MAKER_SOURCE_NOT_CONNECTED');
    this.name = 'DecisionMakerSourceNotConnectedError';
  }
}

/**
 * LinkedIn is scoped to public company verification and decision-maker
 * discovery only (Decision 6/17) — never automated messaging. It has no
 * public API for this, and building unverified scraping against it
 * carries real ToS risk, so — same honest pattern as the Phase 3 search
 * sources and the Phase 4 Playwright fallback — it's fully wired into
 * the priority order but not connected until a real integration
 * decision is made.
 */
export class LinkedInDecisionMakerSource implements DecisionMakerSource {
  readonly name = 'LinkedIn';

  async find(_record: CompanyRecord): Promise<DecisionMakerCandidate | null> {
    throw new DecisionMakerSourceNotConnectedError(
      this.name,
      'requires LinkedIn API/partner access for compliant, non-scraping company and role lookup — not yet connected. Verification-only scope; never automated messaging.',
    );
  }
}

const TEAM_PAGE_KEYWORDS: Record<string, string[]> = {
  Team: ['team', 'our team'],
  Leadership: ['leadership', 'founders', 'management'],
  About: ['about'],
  Contact: ['contact'],
};

/** Maps the page a candidate was found on to the human-readable "email source" label (project-owner refinement). */
function labelSourcePage(pageLabel: string): string {
  switch (pageLabel) {
    case 'Team':
    case 'Leadership':
      return 'Team Page';
    case 'Contact':
      return 'Contact Page';
    default:
      return 'Company Website';
  }
}

/**
 * A real, working source: looks for a Team/Leadership/About/Contact
 * page on the company's own website and asks the AI to extract every
 * named individual, strictly grounded in that text — never inventing a
 * name and never guessing an email address. The best candidate is then
 * chosen deterministically by configured role priority, not left to the
 * model's own judgment.
 */
export class WebsiteTeamPageSource implements DecisionMakerSource {
  readonly name = 'Company Website';

  constructor(
    private readonly fetchHtml: HtmlFetcher,
    private readonly aiProvider: AiProviderClient,
    private readonly rolePriority: string[],
  ) {}

  async find(record: CompanyRecord): Promise<DecisionMakerCandidate | null> {
    const homepageHtml = await this.fetchHtml.fetch(record.website);
    if (!homepageHtml) return null;

    const pageTexts: Record<string, string> = { Home: extractVisibleText(homepageHtml) };
    for (const page of findLinksByCategory(homepageHtml, record.website, TEAM_PAGE_KEYWORDS)) {
      const html = await this.fetchHtml.fetch(page.url);
      if (html) pageTexts[page.label] = extractVisibleText(html);
    }

    const cleaned = cleanPageTexts(pageTexts);
    const hasUsableContent = Object.values(cleaned).some((text) => text.trim() !== '');
    if (!hasUsableContent) return null;

    const responseText = await this.aiProvider.generate(buildDecisionMakerPrompt(cleaned));
    const mentions = parseDecisionMakerMentions(responseText);
    if (!mentions) return null;

    const selected = selectByRolePriority(mentions, this.rolePriority);
    if (!selected) return null;

    return {
      name: selected.mention.name,
      role: selected.mention.role,
      businessEmail: selected.mention.businessEmail,
      businessEmailSource: selected.mention.businessEmail !== '' ? labelSourcePage(selected.mention.foundOn) : '',
      linkedIn: '', // this source finds contacts from the company website, not LinkedIn
      confidence: computeConfidence(selected.mention, selected.matchedRole),
    };
  }
}

const SOURCE_FACTORIES: Record<
  string,
  (deps: { fetchHtml: HtmlFetcher; aiProvider: AiProviderClient; rolePriority: string[] }) => DecisionMakerSource
> = {
  LinkedIn: () => new LinkedInDecisionMakerSource(),
  'Company Website': (deps) => new WebsiteTeamPageSource(deps.fetchHtml, deps.aiProvider, deps.rolePriority),
};

/** Builds the ordered list of active sources from `config/decision-maker-sources.json`. */
export function buildConfiguredDecisionMakerSources(
  sourcePriority: string[],
  deps: { fetchHtml: HtmlFetcher; aiProvider: AiProviderClient; rolePriority: string[] },
): DecisionMakerSource[] {
  return sourcePriority.map((name) => {
    const factory = SOURCE_FACTORIES[name];
    if (!factory) {
      throw new AppError(
        `Unknown decision maker source "${name}" in config/decision-maker-sources.json. Recognized sources: ${Object.keys(SOURCE_FACTORIES).join(', ')}.`,
        'UNKNOWN_DECISION_MAKER_SOURCE',
      );
    }
    return factory(deps);
  });
}
