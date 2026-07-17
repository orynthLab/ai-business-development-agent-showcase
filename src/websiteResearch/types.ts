import type { IsoDateString } from '../types/company';

/**
 * A coarse modern-vs-outdated assessment (docs/04-website-research-engine.md),
 * feeding the "Website Quality" lead-scoring factor in
 * `05-business-analysis-and-service-matching.md`. There is no dedicated
 * CRM column for this (docs/08's schema has no "Website Quality" field —
 * only "Website Quality" as a Lead Scoring *factor*, not a stored
 * column), so it's carried in the in-memory research record and folded
 * into the AI Notes entry the orchestrator appends, rather than invented
 * as a new sheet column without approval.
 */
export type WebsiteQualitySignal = 'Modern' | 'Outdated' | 'Unclear';

/** The structured output of researching one company's website. */
export interface WebsiteResearchRecord {
  businessSummary: string;
  detectedProblems: string;
  websiteQualitySignal: WebsiteQualitySignal;
  pagesVisited: string[];
  researchedAt: IsoDateString;
}
