import type { Confidence } from '../types/confidence';

/** docs/05-business-analysis-and-service-matching.md's qualification outcome. */
export type QualificationDecision = 'Qualified' | 'Disqualified';

export type { Confidence };

export interface BusinessAnalysisResult {
  decision: QualificationDecision;
  /** The exact text of one entry from `config/business-services.json`. `''` when `Disqualified`. */
  bestMatchingService: string;
  /**
   * A short, prospect-facing framing of the opportunity (e.g. "Website
   * Modernization", "AI Automation", "Workflow Optimization") — distinct
   * from `bestMatchingService`, which names the internal catalog entry.
   * `''` when `Disqualified`.
   */
  primaryContactAngle: string;
  /** The opportunity reason when Qualified, or the rejection reason when Disqualified. Always non-empty, capped at 2 sentences. */
  opportunityReason: string;
  confidence: Confidence;
  /** Concrete facts cited from the Website Research record supporting this decision. At least 2. */
  evidence: string[];
}
