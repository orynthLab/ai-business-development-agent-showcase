import { isLikelyValidEmailAddress, PLACEHOLDER_PATTERNS, wordCount } from '../core/textValidation';
import type { CompanyRecord } from '../types/company';
import type { FollowUpEmailContent } from './types';

const HARD_MAX_WORDS = 120;

export interface FollowUpValidationResult {
  valid: boolean;
  reasons: string[];
}

/**
 * The pre-send checklist for a follow-up (docs/09-follow-up-engine.md,
 * Rule 4): references the company, a valid recipient, no placeholders,
 * within the word cap, and — the follow-up-specific checks — genuinely
 * shorter than the previous email and not a verbatim repeat of it.
 */
export function validateFollowUpEmail(record: CompanyRecord, generated: FollowUpEmailContent): FollowUpValidationResult {
  const reasons: string[] = [];
  const combinedText = `${generated.subject}\n${generated.body}`;

  if (!record.companyName.trim()) {
    reasons.push('Company name is missing on the record.');
  } else if (!combinedText.toLowerCase().includes(record.companyName.toLowerCase())) {
    reasons.push('Follow-up email does not reference the company name.');
  }

  if (!isLikelyValidEmailAddress(record.businessEmail)) {
    reasons.push('Recipient email address is missing or does not look valid.');
  }

  if (PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(combinedText))) {
    reasons.push('Follow-up email contains an unresolved placeholder.');
  }

  const words = wordCount(generated.body);
  if (words > HARD_MAX_WORDS) {
    reasons.push(`Follow-up body is ${words} words, exceeding the ${HARD_MAX_WORDS}-word maximum.`);
  }

  const previousWords = wordCount(record.emailBody);
  if (previousWords > 0 && words >= previousWords) {
    reasons.push('Follow-up must be shorter than the previous email.');
  }

  if (generated.body.trim() !== '' && generated.body.trim() === record.emailBody.trim()) {
    reasons.push('Follow-up body is identical to the previous email — must not repeat it verbatim.');
  }

  return { valid: reasons.length === 0, reasons };
}
