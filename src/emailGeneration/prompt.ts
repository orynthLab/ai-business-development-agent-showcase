import { extractJson } from '../core/jsonResponse';
import { parseBusinessSummary } from '../websiteResearch/businessSummaryFormat';
import type { CompanyRecord } from '../types/company';
import type { EmailTemplate } from './templates';
import type { GeneratedEmailContent } from './types';

const PREFERRED_MIN_WORDS = 120;
const PREFERRED_MAX_WORDS = 150;
const HARD_MAX_WORDS = 180;

/**
 * Builds the email generation prompt (docs/07-email-generation-engine.md):
 * fixed 6-part structure (minus the signature, appended separately),
 * exactly one service pitched, exactly one CTA, grounded strictly in
 * the Website Research/Business Analysis output — no other source of
 * "facts" about the company exists here.
 */
export function buildEmailPrompt(record: CompanyRecord, template: EmailTemplate): string {
  const summary = parseBusinessSummary(record.businessSummary);
  const greetingContext = record.decisionMaker
    ? `Decision maker name: ${record.decisionMaker} — greet them by first name.`
    : 'No decision maker name is known — use a friendly, generic greeting (e.g. "Hi there,"), never invent a name.';

  return `You are an experienced Business Development Executive writing ONE personalized cold outreach email. This must never read like a mass/generic marketing email.

Company: ${record.companyName}
Website: ${record.website}
${greetingContext}

What They Do: ${summary.whatTheyDo || '(unknown)'}
Who They Serve: ${summary.whoTheyServe || '(unknown)'}
Notable Signals: ${summary.notableSignals.length > 0 ? summary.notableSignals.join('; ') : '(none found)'}
Detected Problems: ${record.detectedProblems || '(none found)'}

Service to pitch (ONLY this one — never mention any other service): ${record.bestMatchingService}
Opportunity framing: ${record.primaryContactAngle}
Why we are reaching out: ${record.opportunityReason}

Required structure: greeting → short introduction → one specific observation about the company (grounded only in the facts above) → pitch of the one service above → exactly one call to action. Do NOT write a signature or sign-off name — a signature block is appended separately.

Subject line style (for inspiration only, do not copy verbatim): ${template.subjectExamples.join(' / ')}
Call-to-action guidance: ${template.ctaGuidance}

Rules:
- Only use the facts listed above. Never invent or infer anything not directly supported by them.
- Never invent a decision-maker name if none was given.
- Pitch exactly one service. Never suggest or list any other service.
- Exactly one call to action. Never pressure the recipient.
- Tone: professional, friendly, human, confident — never a marketing bot.
- Preferred length ${PREFERRED_MIN_WORDS}-${PREFERRED_MAX_WORDS} words; never exceed ${HARD_MAX_WORDS} words.

Return ONLY a JSON object with exactly these keys, and no other text before or after it:
{
  "subject": "the email subject line",
  "body": "the full email body, greeting through the call to action — no signature",
  "cta": "the exact call-to-action sentence as it appears in the body"
}`;
}

/**
 * Parses and validates the model's response shape. Returns `null` for
 * anything malformed or where the claimed CTA doesn't actually appear
 * in the body — never guesses at a partial result. This is a shape
 * check only; the full pre-send checklist lives in `validation.ts`.
 */
export function parseEmailResponse(text: string): GeneratedEmailContent | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJson(text));
  } catch {
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null) return null;
  const obj = parsed as Record<string, unknown>;

  if (typeof obj.subject !== 'string' || obj.subject.trim() === '') return null;
  if (typeof obj.body !== 'string' || obj.body.trim() === '') return null;
  if (typeof obj.cta !== 'string' || obj.cta.trim() === '') return null;

  const subject = obj.subject.trim();
  const body = obj.body.trim();
  const cta = obj.cta.trim();

  if (!body.includes(cta)) return null; // the claimed CTA must genuinely be part of the body, not just asserted

  return { subject, body, cta };
}
