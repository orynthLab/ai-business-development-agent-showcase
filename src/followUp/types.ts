/** The AI's raw generated follow-up content (docs/09-follow-up-engine.md, Rule 4). No CTA/signature — a follow-up is a brief, polite nudge, not a second pitch. */
export interface FollowUpEmailContent {
  subject: string;
  body: string;
}

export type FollowUpGenerationOutcome =
  | { kind: 'generated'; email: FollowUpEmailContent }
  | { kind: 'needs-review'; reasons: string[] };
