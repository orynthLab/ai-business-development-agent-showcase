import type { DiscoveryResult } from '../searchEngine/searchEngine';
import type { WebsiteResearchRunResult } from '../websiteResearch/websiteResearchEngine';
import type { BusinessAnalysisRunResult } from '../businessAnalysis/businessAnalysisEngine';
import type { DecisionMakerDiscoveryRunResult } from '../decisionMakerDiscovery/decisionMakerDiscoveryEngine';
import type { EmailGenerationRunResult } from '../emailGeneration/emailGenerationEngine';
import type { GmailIntegrationRunResult } from '../gmail/gmailIntegrationEngine';
import type { FollowUpRunResult } from '../followUp/followUpEngine';

/**
 * Whatever stages actually ran today. Every field is optional — n8n (the
 * daily scheduler, docs/02-technical-architecture.md) calls each phase's
 * HTTP route in sequence and assembles this from however many of them
 * ran; a stage that didn't run this cycle is simply omitted from the
 * summary rather than reported as zero.
 */
export interface DailyRunResults {
  startedAt?: Date;
  finishedAt?: Date;
  discovery?: DiscoveryResult;
  websiteResearch?: WebsiteResearchRunResult;
  businessAnalysis?: BusinessAnalysisRunResult;
  decisionMakerDiscovery?: DecisionMakerDiscoveryRunResult;
  emailGeneration?: EmailGenerationRunResult;
  gmailIntegration?: GmailIntegrationRunResult;
  followUp?: FollowUpRunResult;
}

export interface CompanyRef {
  companyName: string;
  rootDomain: string;
}

export interface ManualReviewAlert extends CompanyRef {
  reason: string;
}

/**
 * A live read of current CRM state — distinct from `DailyRunResults`,
 * which is this run's deltas. `Needs Review count` and `Manual review
 * alerts` are reported as a standing operational backlog (how much needs
 * attention right now), not just what became Needs Review today.
 */
export interface CrmSnapshot {
  needsReviewCount: number;
  manualReviewAlerts: ManualReviewAlert[];
  /**
   * The most recently qualified companies — NOT a score-based ranking.
   * Lead Scoring is deliberately unimplemented (Decision, Phase 0/5), so
   * there is no `Lead Score`/`Priority` value to rank by; this is an
   * honestly-labeled stand-in rather than an invented score.
   */
  topQualifiedCompanies: CompanyRef[];
}
