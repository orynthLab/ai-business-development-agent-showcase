// The shape of fully-loaded, validated application configuration.
// Values come from environment variables (secrets, per-environment
// numbers) and the JSON files in config/ (declarative business data).
// See docs/02-technical-architecture.md, "Configuration" section, for
// the source list this schema implements.

export type AiProvider = 'claude' | 'gpt' | 'gemini';

export interface AiConfig {
  provider: AiProvider;
  anthropicApiKey?: string;
  openAiApiKey?: string;
  geminiApiKey?: string;
  /** The Claude model id to use (Phase 12 — moved out of a direct `process.env.ANTHROPIC_MODEL` read in `claudeProvider.ts` and into the central config system). */
  model: string;
  /** The Gemini model id to use — only relevant when `provider` is `'gemini'`. */
  geminiModel: string;
}

export interface GoogleSheetsConfig {
  sheetId: string;
  credentialsPath: string;
}

export interface GmailConfig {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  senderEmail: string;
  /** When true, generates/validates/updates the CRM as normal but never calls the real Gmail API. Defaults to true — sending real email is an explicit opt-in. */
  dryRun: boolean;
}

export interface TelegramConfig {
  botToken: string;
  chatId: string;
}

export interface EmployeeRange {
  min: number;
  max: number;
}

export interface DiscoveryConfig {
  dailyLeadLimit: number;
  targetCountries: string[];
  companyTypes: string[];
  industries: string[];
  employeeRange: EmployeeRange;
  searchSources: string[];
  exclusions: string[];
}

export interface OutreachConfig {
  dailyEmailLimit: number;
  emailSignature: string;
  followUpDays: number;
  maximumFollowUps: number;
  businessServices: string[];
}

export interface WebsiteResearchConfig {
  /** Hard cap on total pages fetched per company (Home + discovered subpages), default 8. */
  maxPages: number;
  /** Hard cap on total extracted content (across all pages combined, post-cleaning) fed to the AI provider, default 60,000. */
  maxContentChars: number;
}

export interface DecisionMakerConfig {
  /** Configurable priority order of sources to try, e.g. ["LinkedIn", "Company Website"]. */
  sourcePriority: string[];
  /** Configurable role priority — when multiple people are found, the highest-ranked matching role wins. */
  rolePriority: string[];
}

export interface LeadScoringConfig {
  threshold: number;
  // Reconciled per Decision (docs/00-decision-log.md, Decision re: lead
  // scoring): the weighting formula across the 8 scoring factors is not
  // yet defined anywhere in the source documents. Left as an explicit
  // placeholder rather than an invented default — Phase 5 (Business
  // Analysis & Service Matching) reads this and must not assume weights
  // beyond what's configured here.
  weights: Record<string, number> | null;
}

export interface AppConfig {
  ai: AiConfig;
  googleSheets: GoogleSheetsConfig;
  gmail: GmailConfig;
  telegram: TelegramConfig;
  discovery: DiscoveryConfig;
  websiteResearch: WebsiteResearchConfig;
  decisionMaker: DecisionMakerConfig;
  outreach: OutreachConfig;
  leadScoring: LeadScoringConfig;
}
