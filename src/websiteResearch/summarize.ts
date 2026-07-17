import { extractJson } from '../core/jsonResponse';
import { BUSINESS_SUMMARY_FORMAT_INSTRUCTIONS, isWellFormedBusinessSummary } from './businessSummaryFormat';
import type { WebsiteQualitySignal } from './types';

export interface SummaryResult {
  /** Structured Markdown — see `businessSummaryFormat.ts` for the required section headings and `parseBusinessSummary` to read it back out. */
  businessSummary: string;
  detectedProblems: string;
  websiteQualitySignal: WebsiteQualitySignal;
}

const QUALITY_SIGNALS: WebsiteQualitySignal[] = ['Modern', 'Outdated', 'Unclear'];

/**
 * Builds the research prompt from collected (already cleaned and
 * size-limited — see `contentCleaning.ts`/`contentLimits.ts`) page text.
 * Explicitly instructs the model never to invent facts beyond what's
 * provided (docs/04-website-research-engine.md, docs/07-email-generation-engine.md's
 * "never invent information" rule extended upstream to its source).
 */
export function buildResearchPrompt(pageTexts: Record<string, string>): string {
  const pages = Object.entries(pageTexts)
    .filter(([, text]) => text.trim() !== '')
    .map(([label, text]) => `--- ${label} page ---\n${text}`)
    .join('\n\n');

  return `You are researching a company's website for a B2B outreach tool. Only use information present in the page text below. Never invent or infer facts that are not directly supported by this text.

${pages}

Return ONLY a JSON object with exactly these keys, and no other text before or after it:
{
  "businessSummary": "${BUSINESS_SUMMARY_FORMAT_INSTRUCTIONS.replace(/\n/g, ' ')}",
  "detectedProblems": "concrete observations useful for personalization - stated pain points, recent launches or news, apparent tech stack, growth signals. Empty string if none found.",
  "websiteQualitySignal": "exactly one of: Modern, Outdated, Unclear"
}`;
}

/**
 * Parses and validates the model's response. Returns `null` on anything
 * malformed — including a `businessSummary` that doesn't match the
 * required structured-Markdown format — never guesses at a partial
 * result (project-owner refinement: "continue validating AI responses
 * strictly").
 */
export function parseSummaryResponse(text: string): SummaryResult | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJson(text));
  } catch {
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null) return null;
  const obj = parsed as Record<string, unknown>;

  if (typeof obj.businessSummary !== 'string' || !isWellFormedBusinessSummary(obj.businessSummary)) return null;
  if (typeof obj.detectedProblems !== 'string') return null;
  if (typeof obj.websiteQualitySignal !== 'string' || !QUALITY_SIGNALS.includes(obj.websiteQualitySignal as WebsiteQualitySignal)) {
    return null;
  }

  return {
    businessSummary: obj.businessSummary.trim(),
    detectedProblems: obj.detectedProblems.trim(),
    websiteQualitySignal: obj.websiteQualitySignal as WebsiteQualitySignal,
  };
}
