import type { Confidence } from '../types/confidence';
import type { CompanyRecord } from '../types/company';

/** One named individual as reported by an AI extraction pass — before role-priority selection. */
export interface RawDecisionMakerMention {
  name: string;
  role: string;
  /** '' unless an email was literally written in the source text. */
  businessEmail: string;
  /** Which page label (from the prompt's page set) this mention was found on, e.g. "Team", "Contact", "Home". */
  foundOn: string;
}

/**
 * A found decision maker, after deterministic role-priority selection.
 * `businessEmail` is `''` unless one was literally found in the source
 * text — never guessed, never synthesized from a name/domain pattern
 * (project-owner instruction).
 */
export interface DecisionMakerCandidate {
  name: string;
  role: string;
  businessEmail: string;
  /** Where the business email was found, e.g. "Company Website", "Contact Page", "Team Page", "LinkedIn". `''` if no email was found. */
  businessEmailSource: string;
  linkedIn: string;
  confidence: Confidence;
}

export interface DecisionMakerSource {
  readonly name: string;
  find(record: CompanyRecord): Promise<DecisionMakerCandidate | null>;
}
