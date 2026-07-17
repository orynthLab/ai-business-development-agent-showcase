/**
 * The canonical business model for the whole application.
 *
 * `CompanyRecord` maps one-to-one, in the same order, with the CRM columns
 * defined in docs/08-google-sheet-crm.md ("Schema (Leads sheet)"). Every
 * field below corresponds to exactly one named spreadsheet column — no
 * field exists here that isn't a documented column, and no documented
 * column is missing from here.
 *
 * Every property is required (no `?:`, no `any`). A column whose value
 * genuinely isn't known yet at a given pipeline stage still has a
 * property — populated with an explicit, documented "not yet known"
 * value (`''`, `[]`, `null`, or a lifecycle default) rather than being
 * left off the type. This keeps every module working against the same
 * complete shape, matching the reality of a spreadsheet row: every
 * column always exists, whether or not it has been filled in.
 */
export interface CompanyRecord {
  /** Column: "Company Name". Set at discovery; never empty for a stored row. */
  companyName: string;

  /**
   * Column: "Root Domain". The duplicate-detection identity key (see
   * docs/08-google-sheet-crm.md, Upsert Service). Normalized — no
   * scheme, no "www."/subdomain prefix (e.g. "acme.com", not
   * "https://www.acme.com" or "careers.acme.com"). Set at discovery;
   * never empty for a stored row.
   */
  rootDomain: string;

  /** Column: "Website". The full URL as found during discovery. */
  website: string;

  /** Column: "Country". Set at discovery from the source that found the company. */
  country: string;

  /**
   * Column: "Industry". `''` until the discovery source reports one or
   * Business Analysis infers it (docs/05-business-analysis-and-service-matching.md).
   */
  industry: string;

  /**
   * Column: "Employee Range". A human-readable range as reported by the
   * discovery source (e.g. "11-50"). `''` if the source didn't report one.
   * Distinct from the ICP filter bounds in `config/icp.json`, which
   * constrain what gets discovered, not what gets displayed per company.
   */
  employeeRange: string;

  /**
   * Column: "Business Summary". Populated by Website Research
   * (docs/04-website-research-engine.md). `''` before that module runs.
   */
  businessSummary: string;

  /**
   * Column: "Detected Problems". Populated by Business Analysis
   * (docs/05-business-analysis-and-service-matching.md). `''` before then.
   */
  detectedProblems: string;

  /**
   * Column: "Best Matching Service". One of the values in
   * `config/business-services.json`, chosen by Business Analysis.
   * Not a compile-time enum because the catalog is configurable
   * (docs/01-business-prd.md) — validate against config at runtime.
   * `''` until a service has been matched.
   */
  bestMatchingService: string;

  /**
   * Column: "Primary Contact Angle". A short, prospect-facing framing of
   * the opportunity (e.g. "Website Modernization", "AI Automation",
   * "Workflow Optimization") — distinct from `bestMatchingService`,
   * which names the internal service catalog entry; this is how the
   * opportunity is framed in outreach. Set by Business Analysis. `''`
   * for a disqualified company or before analysis runs.
   */
  primaryContactAngle: string;

  /**
   * Column: "Opportunity Reason". The stated reason a real opportunity
   * exists (or, for a disqualified company, the rejection reason — see
   * `status`). Always non-empty once Business Analysis runs (Decision:
   * a rejection reason is always stored on disqualification), and
   * capped at two sentences. `''` until Business Analysis runs.
   */
  opportunityReason: string;

  /**
   * Column: "Lead Score". `null` until Lead Scoring runs — distinct from
   * `0`, which would be a real (if very low) score. Range 0-100 once set;
   * band interpretation (`priority`) is a separate column.
   */
  leadScore: number | null;

  /**
   * Column: "Priority". The band `leadScore` falls into (80-100 High
   * Priority, 50-79 Good Lead, 0-49 Skip — docs/01-business-prd.md).
   * `null` until `leadScore` is set.
   */
  priority: LeadPriority | null;

  /** Column: "Decision Maker". Name, found via LinkedIn verification (docs/03). `''` if not yet found. */
  decisionMaker: string;

  /** Column: "Role". The decision maker's title. `''` if not yet found. */
  role: string;

  /** Column: "Business Email". The decision maker's email address. `''` if not yet found. */
  businessEmail: string;

  /** Column: "LinkedIn". The decision maker's or company's LinkedIn URL. `''` if not yet found. */
  linkedIn: string;

  /**
   * Column: "Status". The company's current lifecycle state — see
   * `CompanyStatus` for every value and which document defines it.
   * Always set; a newly discovered company starts at `'New'`.
   */
  status: CompanyStatus;

  /**
   * Column: "Manual Action". The user's override, which always takes
   * precedence over any AI decision (docs/01-business-prd.md). Always
   * set; defaults to `'None'`.
   */
  manualAction: ManualAction;

  /**
   * Column: "Email Count". Total automated emails actually sent (initial
   * + follow-ups). Only incremented on a confirmed successful send, never
   * on a failed send (docs/09-follow-up-engine.md, Decision 9). Starts at `0`.
   */
  emailCount: number;

  /**
   * Column: "Email Status". The send-result state for the most recent
   * email attempt — see `EmailStatus` for every value. Defaults to
   * `'Pending'` for a new row (no email attempted yet).
   */
  emailStatus: EmailStatus;

  /**
   * Column: "Gmail Message ID". The Gmail API's message id, stored after
   * every confirmed successful send (Phase 8, project-owner instruction).
   * `''` until a real send succeeds — never populated for a failed send,
   * and never populated (stays `''`) for a `DRY_RUN` simulated send,
   * since no real message was ever created.
   */
  gmailMessageId: string;

  /**
   * Column: "Gmail Thread ID". The Gmail API's thread id, stored
   * alongside `gmailMessageId` after every confirmed successful send
   * (Phase 9 refinement — project-owner instruction). This is what
   * Follow-up Engine's reply detection (docs/09, Rule 7) checks for new
   * messages. `''` until a real send succeeds; never populated for a
   * failed or `DRY_RUN` simulated send, since no real thread exists.
   */
  gmailThreadId: string;

  /** Column: "First Contact Date". ISO date (`YYYY-MM-DD`). `null` until the first email is sent. */
  firstContactDate: IsoDateString | null;

  /** Column: "Last Contact Date". ISO date (`YYYY-MM-DD`). `null` until the first email is sent. */
  lastContactDate: IsoDateString | null;

  /**
   * Column: "Next Follow-up Date". ISO date (`YYYY-MM-DD`). `null`
   * before the first email is sent, and cleared back to `null`
   * immediately on a detected reply (docs/09-follow-up-engine.md, Rule 7).
   */
  nextFollowUpDate: IsoDateString | null;

  /** Column: "First Found". ISO date (`YYYY-MM-DD`) the row was first inserted. Always set. */
  firstFound: IsoDateString;

  /** Column: "Last Seen". ISO date (`YYYY-MM-DD`), updated every time discovery re-finds this company. Always set. */
  lastSeen: IsoDateString;

  /** Column: "Times Found". How many discovery runs have matched this root domain. Starts at `1`. */
  timesFound: number;

  /** Column: "Email Subject". The most recently generated subject line. `''` until Email Generation runs. */
  emailSubject: string;

  /** Column: "Email Body". The most recently generated body. `''` until Email Generation runs. */
  emailBody: string;

  /**
   * Column: "LinkedIn Message". A drafted message for the user to review
   * and send manually — LinkedIn sending is never automated in Phase 1
   * (docs/01-business-prd.md, Decision 6). `''` until drafted.
   */
  linkedInMessage: string;

  /**
   * Column: "Tags". Comma-separated in the sheet cell, represented here
   * as an array. Deduplicated case-insensitively; the AI must never
   * remove an existing tag (docs/08-google-sheet-crm.md). `[]` for a new row.
   */
  tags: string[];

  /**
   * Column: "User Notes". User-authored only. The AI may read this but
   * must never write or overwrite it (docs/08-google-sheet-crm.md).
   * `''` for a new row.
   */
  userNotes: string;

  /**
   * Column: "AI Notes". A workflow-maintained, append-only history log —
   * each entry is timestamped and prior entries are never dropped (see
   * `appendAiNote` in `src/googleSheets/aiNotes.ts`). The AI owns this
   * column entirely; `''` for a new row.
   */
  aiNotes: string;

  /**
   * Column: "Activity Log". A running, workflow-appended record of
   * events for this company (e.g. discovery, research, sends). Modeled
   * as a single text field, matching a single sheet cell. `''` for a new row.
   */
  activityLog: string;
}

/**
 * A calendar date with no time component, formatted `YYYY-MM-DD`. Every
 * date column in the CRM is day-granularity — the business rules that
 * consume them (e.g. "30 days later") never reason about time-of-day.
 */
export type IsoDateString = string;

/**
 * Column: "Manual Action" values. Always takes precedence over any AI
 * decision (docs/01-business-prd.md, docs/09-follow-up-engine.md Rule 8).
 */
export type ManualAction = 'None' | 'Pause' | 'High Priority' | 'Contact Personally' | 'Do Not Contact';

/**
 * Column: "Status" values, and which document introduces each:
 * - `'New'` — just discovered (docs/03-search-engine-company-discovery.md)
 * - `'Needs Review'` — website research failed twice, or email validation
 *   failed (docs/04-website-research-engine.md Decision 11, docs/07-email-generation-engine.md)
 * - `'Qualified'` / `'Disqualified'` — Business Analysis outcome (docs/05)
 * - `'Waiting Reply'` — first email sent, awaiting the follow-up window (docs/09)
 * - `'Follow-up Sent'` — a follow-up email was sent (docs/09)
 * - `'Replied'` — a valid reply was detected; all outreach stops (docs/09 Rule 7)
 * - `'Closed'` — 3 emails sent with no reply (docs/09 Rule 6)
 */
export type CompanyStatus =
  | 'New'
  | 'Needs Review'
  | 'Qualified'
  | 'Disqualified'
  | 'Waiting Reply'
  | 'Follow-up Sent'
  | 'Replied'
  | 'Closed';

/**
 * Column: "Priority" band, derived from `leadScore`
 * (docs/01-business-prd.md): 80-100 = High Priority, 50-79 = Good Lead,
 * 0-49 = Skip.
 */
export type LeadPriority = 'High Priority' | 'Good Lead' | 'Skip';

/**
 * Column: "Email Status" values — the send-result state of the most
 * recent email attempt for a company:
 * - `'Pending'` — no email attempted yet (the default for a new row)
 * - `'Generated'` — Email Generation produced a draft, not yet sent
 * - `'Sent'` — confirmed successful send
 * - `'Failed'` — the send attempt failed (docs/09-follow-up-engine.md, Decision 9 — never increments Email Count)
 * - `'Needs Review'` — pre-send validation failed (docs/07-email-generation-engine.md)
 * - `'Replied'` — the recipient replied (docs/09-follow-up-engine.md, Rule 7)
 */
export type EmailStatus = 'Pending' | 'Generated' | 'Sent' | 'Failed' | 'Needs Review' | 'Replied';
