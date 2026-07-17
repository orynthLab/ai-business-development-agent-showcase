/** The AI's raw generated content, before the configured signature is appended. */
export interface GeneratedEmailContent {
  subject: string;
  /** The full body — greeting through the call to action. Never includes a signature (that's appended separately, per docs/07). */
  body: string;
  /** The exact call-to-action sentence used within `body` — kept separately so it can be verified, not just claimed. */
  cta: string;
}

/** What actually gets written to the CRM — `body` includes the appended signature. */
export interface GeneratedEmail {
  subject: string;
  body: string;
  cta: string;
}

export type EmailGenerationOutcome =
  | { kind: 'generated'; email: GeneratedEmail }
  | { kind: 'needs-review'; reasons: string[] }
  /** Missing required data (most commonly Decision Maker Email) — held for a later run, not an error (docs/06). */
  | { kind: 'skipped'; reasons: string[] };
