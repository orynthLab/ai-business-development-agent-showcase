// The Website Research orchestrator (docs/04-website-research-engine.md):
// for every company with `Status = New`, fetches the homepage and its
// linked About/Services/Contact pages, cleans and size-limits the
// content, asks the AI provider to summarize what it found, and writes
// the result back via the Upsert Service. Retries once on failure
// before giving up (Decision 11). Does not qualify, match a service, or
// score the lead — that's Business Analysis.

import { toIsoDate } from '../core/date';
import { logger } from '../core/logger';
import { runSafely } from '../core/runSafely';
import type { AiProviderClient } from '../ai/aiProvider';
import type { GoogleSheetsUpsertService } from '../googleSheets/upsertService';
import { cleanPageTexts } from './contentCleaning';
import { limitContentChars, limitPageCount } from './contentLimits';
import type { HtmlFetcher } from './htmlFetcher';
import { selectImportantPages } from './pageSelection';
import { buildResearchPrompt, parseSummaryResponse } from './summarize';
import { extractVisibleText } from './textExtraction';
import type { WebsiteResearchRecord } from './types';

/** Matches the documented defaults (docs/04) — used when a caller doesn't wire config-driven values through. */
const DEFAULT_MAX_PAGES = 8;
const DEFAULT_MAX_CONTENT_CHARS = 60_000;

export interface WebsiteResearchDependencies {
  fetchHtml: HtmlFetcher;
  aiProvider: AiProviderClient;
  /** Hard cap on pages fetched per company (Home + subpages). Defaults to 8. */
  maxPages?: number;
  /** Hard cap on combined content size fed to the AI provider. Defaults to 60,000. */
  maxContentChars?: number;
}

export type ResearchOutcome =
  | { kind: 'researched'; record: WebsiteResearchRecord }
  | { kind: 'needs-review'; reason: string };

async function attemptResearch(
  website: string,
  deps: WebsiteResearchDependencies,
  now: Date,
): Promise<WebsiteResearchRecord | null> {
  const maxPages = deps.maxPages ?? DEFAULT_MAX_PAGES;
  const maxContentChars = deps.maxContentChars ?? DEFAULT_MAX_CONTENT_CHARS;

  const homepageHtml = await deps.fetchHtml.fetch(website);
  if (!homepageHtml) return null;

  const importantPages = limitPageCount(selectImportantPages(homepageHtml, website), maxPages);

  const rawPageTexts: Record<string, string> = { Home: extractVisibleText(homepageHtml) };
  for (const page of importantPages) {
    const html = await deps.fetchHtml.fetch(page.url);
    if (html) rawPageTexts[page.label] = extractVisibleText(html);
  }

  const cleanedPageTexts = cleanPageTexts(rawPageTexts);
  const hasUsableContent = Object.values(cleanedPageTexts).some((text) => text.trim() !== '');
  if (!hasUsableContent) return null;

  const limitedPageTexts = limitContentChars(cleanedPageTexts, maxContentChars);

  let responseText: string;
  try {
    responseText = await deps.aiProvider.generate(buildResearchPrompt(limitedPageTexts));
  } catch {
    return null;
  }

  const parsed = parseSummaryResponse(responseText);
  if (!parsed) return null;

  return { ...parsed, pagesVisited: Object.keys(limitedPageTexts), researchedAt: toIsoDate(now) };
}

/**
 * Researches one company's website, retrying once before giving up
 * (Decision 11 — "retry website research once before marking the
 * company as Needs Review").
 */
export async function researchCompany(
  website: string,
  deps: WebsiteResearchDependencies,
  now: Date = new Date(),
): Promise<ResearchOutcome> {
  const firstAttempt = await attemptResearch(website, deps, now);
  if (firstAttempt) return { kind: 'researched', record: firstAttempt };

  const secondAttempt = await attemptResearch(website, deps, now);
  if (secondAttempt) return { kind: 'researched', record: secondAttempt };

  return { kind: 'needs-review', reason: 'Website unreachable or could not be summarized after one retry.' };
}

export interface WebsiteResearchRunResult {
  researchedCount: number;
  needsReviewCount: number;
  totalPending: number;
  errors: Array<{ rootDomain: string; message: string }>;
}

/**
 * Researches every company currently `Status = New`. A company that
 * fails twice is marked `Needs Review` with a reason, not disqualified —
 * research failure is never treated as workflow-halting (docs/10).
 */
export async function runWebsiteResearch(
  deps: WebsiteResearchDependencies,
  upsertService: Pick<GoogleSheetsUpsertService, 'listByStatus' | 'updateFields'>,
  now: Date = new Date(),
): Promise<WebsiteResearchRunResult> {
  const pending = await upsertService.listByStatus('New');
  logger.info('Website Research Started', { totalPending: pending.length });

  let researchedCount = 0;
  let needsReviewCount = 0;
  const errors: Array<{ rootDomain: string; message: string }> = [];

  for (const company of pending) {
    const result = await runSafely(`research:${company.rootDomain}`, () => researchCompany(company.website, deps, now));
    if (!result.ok) {
      errors.push({ rootDomain: company.rootDomain, message: result.error?.message ?? 'Unknown error' });
      continue;
    }

    const outcome = result.value;
    if (!outcome) continue;

    if (outcome.kind === 'researched') {
      await upsertService.updateFields(
        company.rootDomain,
        {
          businessSummary: outcome.record.businessSummary,
          detectedProblems: outcome.record.detectedProblems,
          aiNotes: `Website researched. Site quality: ${outcome.record.websiteQualitySignal}.`,
        },
        now,
      );
      researchedCount++;
      logger.info('Website Researched', { rootDomain: company.rootDomain });
    } else {
      await upsertService.updateFields(
        company.rootDomain,
        { status: 'Needs Review', aiNotes: `Website research failed: ${outcome.reason}` },
        now,
      );
      needsReviewCount++;
      logger.info('Website Research Needs Review', { rootDomain: company.rootDomain, reason: outcome.reason });
    }
  }

  const runResult: WebsiteResearchRunResult = { researchedCount, needsReviewCount, totalPending: pending.length, errors };
  logger.info('Website Research Completed', { ...runResult, errorCount: errors.length });
  return runResult;
}
