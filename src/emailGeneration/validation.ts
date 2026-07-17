import { isLikelyValidEmailAddress, PLACEHOLDER_PATTERNS, wordCount } from '../core/textValidation';
import type { CompanyRecord } from '../types/company';
import type { GeneratedEmailContent } from './types';

const HARD_MAX_WORDS = 180;

export interface EmailValidationResult {
  valid: boolean;
  reasons: string[];
}

/**
 * The pre-send validation checklist (docs/07-email-generation-engine.md):
 * company name correct, recipient email exists, no placeholders remain,
 * a service is selected, length within limit, no duplicate outreach.
 * Any failure means "do not send" — `Status = Needs Review`, never a
 * guess at partial correctness.
 */
export function validateGeneratedEmail(record: CompanyRecord, generated: GeneratedEmailContent): EmailValidationResult {
  const reasons: string[] = [];
  const combinedText = `${generated.subject}\n${generated.body}`;

  if (!record.companyName.trim()) {
    reasons.push('Company name is missing on the record.');
  } else if (!combinedText.toLowerCase().includes(record.companyName.toLowerCase())) {
    reasons.push('Generated email does not reference the company name.');
  }

  if (!isLikelyValidEmailAddress(record.businessEmail)) {
    reasons.push('Recipient email address is missing or does not look valid.');
  }

  if (!record.bestMatchingService.trim()) {
    reasons.push('No Best Matching Service is selected.');
  }

  if (PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(combinedText))) {
    reasons.push('Generated email contains an unresolved placeholder.');
  }

  const words = wordCount(generated.body);
  if (words > HARD_MAX_WORDS) {
    reasons.push(`Email body is ${words} words, exceeding the ${HARD_MAX_WORDS}-word maximum.`);
  }

  if (record.emailCount > 0) {
    reasons.push('This company has already been contacted — duplicate outreach prevention.');
  }

  return { valid: reasons.length === 0, reasons };
}
