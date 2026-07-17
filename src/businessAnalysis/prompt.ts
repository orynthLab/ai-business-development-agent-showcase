import { extractJson } from '../core/jsonResponse';
import { parseBusinessSummary } from '../websiteResearch/businessSummaryFormat';
import type { CompanyRecord } from '../types/company';
import type { BusinessAnalysisResult, Confidence } from './types';

const CONFIDENCE_LEVELS: Confidence[] = ['High', 'Medium', 'Low'];
const MIN_EVIDENCE_POINTS = 2;
const MAX_OPPORTUNITY_REASON_SENTENCES = 2;

function asBulletList(items: string[]): string {
  return items.length > 0 ? items.map((item) => `- ${item}`).join('\n') : '- (none found)';
}

function countSentences(text: string): number {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0).length;
}

/**
 * Builds the Business Analysis prompt from a company's Website Research
 * output (docs/05-business-analysis-and-service-matching.md, the 7
 * qualification questions + service matching). Grounded strictly in
 * `record.businessSummary`/`record.detectedProblems` — no other source
 * of "facts" about the company is available to the model.
 */
export function buildAnalysisPrompt(record: CompanyRecord, businessServices: string[]): string {
  const summary = parseBusinessSummary(record.businessSummary);

  return `You are an experienced Business Development Executive deciding whether a company is a genuine opportunity and, if so, which single service to pitch first.

Company profile:
- Industry: ${record.industry || '(unknown)'}
- Employee range: ${record.employeeRange || '(unknown)'}
- Country: ${record.country}

What They Do: ${summary.whatTheyDo || '(unknown)'}
Who They Serve: ${summary.whoTheyServe || '(unknown)'}
Products & Services:
${asBulletList(summary.productsAndServices)}
Notable Signals:
${asBulletList(summary.notableSignals)}
Detected Problems: ${record.detectedProblems || '(none found)'}

Available services (pick at most one, using the exact text):
${businessServices.map((service) => `- ${service}`).join('\n')}

Rules:
- Only use the facts listed above. Never invent or infer anything not directly supported by them.
- If none of the available services is a genuine fit for a real problem this company visibly has, disqualify the company. Never force a fit just to have something to pitch.
- Every recommendation must cite at least ${MIN_EVIDENCE_POINTS} concrete, distinct pieces of evidence from the facts above — a decision with fewer than that is not acceptable.
- "opportunityReason" must be no more than ${MAX_OPPORTUNITY_REASON_SENTENCES} sentences, whether qualifying or rejecting the company.
- If qualified, "primaryContactAngle" is a short, prospect-facing framing of the opportunity — how you'd describe it to the company itself, e.g. "Website Modernization", "AI Automation", "Workflow Optimization", "Internal Dashboard", "Mobile Experience", "White-label Partnership" (these are examples, not an exhaustive list). Leave it an empty string if not qualified.

Return ONLY a JSON object with exactly these keys, and no other text before or after it:
{
  "qualified": true or false,
  "bestMatchingService": "the exact matching service text from the list above, or an empty string if not qualified",
  "primaryContactAngle": "a short prospect-facing opportunity framing, or an empty string if not qualified",
  "opportunityReason": "why this is (or is not) a real opportunity — at most ${MAX_OPPORTUNITY_REASON_SENTENCES} sentences",
  "confidence": "exactly one of: High, Medium, Low",
  "evidence": ["a specific fact from the profile/summary above", "a second, distinct specific fact"]
}`;
}

/**
 * Parses and strictly validates the model's response. Returns `null` on
 * anything malformed, ungrounded (fewer than 2 evidence points), too
 * long (opportunityReason over 2 sentences), or where the recommended
 * service isn't an exact match from the configured catalog — never
 * guesses at a partial or ambiguous result.
 */
export function parseAnalysisResponse(text: string, businessServices: string[]): BusinessAnalysisResult | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJson(text));
  } catch {
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null) return null;
  const obj = parsed as Record<string, unknown>;

  if (typeof obj.qualified !== 'boolean') return null;

  if (typeof obj.opportunityReason !== 'string' || obj.opportunityReason.trim() === '') return null;
  const opportunityReason = obj.opportunityReason.trim();
  if (countSentences(opportunityReason) > MAX_OPPORTUNITY_REASON_SENTENCES) return null;

  if (typeof obj.confidence !== 'string' || !CONFIDENCE_LEVELS.includes(obj.confidence as Confidence)) return null;
  const confidence = obj.confidence as Confidence;

  if (
    !Array.isArray(obj.evidence) ||
    obj.evidence.length < MIN_EVIDENCE_POINTS ||
    !obj.evidence.every((item) => typeof item === 'string' && item.trim() !== '')
  ) {
    return null;
  }
  const evidence = (obj.evidence as string[]).map((item) => item.trim());

  if (!obj.qualified) {
    return { decision: 'Disqualified', bestMatchingService: '', primaryContactAngle: '', opportunityReason, confidence, evidence };
  }

  if (typeof obj.bestMatchingService !== 'string' || !businessServices.includes(obj.bestMatchingService)) {
    return null; // "qualified" but no valid service selected is a malformed response, not a valid partial result
  }
  if (typeof obj.primaryContactAngle !== 'string' || obj.primaryContactAngle.trim() === '') {
    return null; // "qualified" but no contact angle given is likewise malformed, not partial
  }

  return {
    decision: 'Qualified',
    bestMatchingService: obj.bestMatchingService,
    primaryContactAngle: obj.primaryContactAngle.trim(),
    opportunityReason,
    confidence,
    evidence,
  };
}
