import { extractJson } from '../core/jsonResponse';
import type { CompanyRecord } from '../types/company';
import type { FollowUpEmailContent } from './types';

const HARD_MAX_WORDS = 120;

/**
 * Builds the follow-up prompt (docs/09-follow-up-engine.md, Rule 4): a
 * brief, polite nudge that references the previous email without
 * repeating it, and is never a second full pitch.
 */
export function buildFollowUpPrompt(record: CompanyRecord, followUpNumber: number): string {
  const greetingContext = record.decisionMaker ? `Recipient: ${record.decisionMaker}${record.role ? ` (${record.role})` : ''} — greet them by first name.` : 'No decision maker name is known — use a friendly, generic greeting (e.g. "Hi there,"), never invent a name.';

  return `You are an experienced Business Development Executive writing a brief, polite follow-up email. This is follow-up #${followUpNumber} — the recipient has not replied to the email below.

Company: ${record.companyName}
${greetingContext}
Service originally pitched: ${record.bestMatchingService}

The previous email already sent (do NOT repeat this word-for-word — reference it politely and briefly instead):
---
Subject: ${record.emailSubject}
${record.emailBody}
---

Rules:
- Reference the previous email politely and briefly. Do not restate its content or re-pitch the service at length.
- Must be noticeably shorter than the previous email above.
- Maximum ${HARD_MAX_WORDS} words.
- Friendly, professional, respectful tone. Never pressure the recipient, never use urgency or guilt.
- Do NOT write a signature or sign-off name — a signature block is appended separately.

Return ONLY a JSON object with exactly these keys, and no other text before or after it:
{
  "subject": "the follow-up subject line",
  "body": "the full follow-up email body — greeting through a brief close, no signature"
}`;
}

/**
 * Parses and validates the model's response shape. Returns `null` for
 * anything malformed — never guesses at a partial result. This is a
 * shape check only; the full pre-send checklist lives in `validation.ts`.
 */
export function parseFollowUpResponse(text: string): FollowUpEmailContent | null {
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

  return { subject: obj.subject.trim(), body: obj.body.trim() };
}
