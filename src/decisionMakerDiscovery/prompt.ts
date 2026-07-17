import { extractJson } from '../core/jsonResponse';
import { isLikelyValidEmailAddress } from '../core/textValidation';
import type { Confidence } from '../types/confidence';
import type { RawDecisionMakerMention } from './types';

/**
 * Builds the extraction prompt for the "Company Website" source
 * (docs/06-decision-maker-discovery.md). Grounded strictly in the
 * provided page text — never invents a name, and never constructs or
 * guesses an email address from a name/domain pattern. Asks for every
 * named individual mentioned (not just "the best one") so role-priority
 * selection can be applied deterministically afterward, rather than
 * trusting the model to correctly rank candidates itself.
 */
export function buildDecisionMakerPrompt(pageTexts: Record<string, string>): string {
  const labels = Object.keys(pageTexts).filter((label) => pageTexts[label].trim() !== '');
  const pages = Object.entries(pageTexts)
    .filter(([, text]) => text.trim() !== '')
    .map(([label, text]) => `--- ${label} page ---\n${text}`)
    .join('\n\n');

  return `You are extracting every named individual (e.g. Founder, CEO, CTO, Director, Business Development contact) mentioned on a company's website, for a B2B outreach tool.

${pages}

Rules:
- Only report a name, role, or email address that is explicitly written in the text above. Never invent, guess, or infer any of them.
- Never construct or guess an email address from a name/domain pattern (e.g. never assume firstname@domain.com). Only report an email address if it is written verbatim in the text above.
- Report every distinct named individual you find, not just one. If nobody is named anywhere, return an empty list.
- "foundOn" must be exactly one of these page labels: ${labels.join(', ')}.

Return ONLY a JSON object with exactly this shape, and no other text before or after it:
{
  "people": [
    { "name": "...", "role": "...", "businessEmail": "... or empty string", "foundOn": "one of: ${labels.join(', ')}" }
  ]
}
Return "people": [] if no individual is named anywhere.`;
}

/**
 * Parses and strictly validates the response. Returns `null` for
 * anything malformed (not a valid response at all) — but an empty
 * `people` array is a valid, meaningful result (genuinely nobody
 * named), not an error.
 */
export function parseDecisionMakerMentions(text: string): RawDecisionMakerMention[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJson(text));
  } catch {
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null) return null;
  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.people)) return null;

  const mentions: RawDecisionMakerMention[] = [];
  for (const entry of obj.people) {
    if (typeof entry !== 'object' || entry === null) return null;
    const person = entry as Record<string, unknown>;

    if (typeof person.name !== 'string' || person.name.trim() === '') return null;
    if (typeof person.role !== 'string') return null;
    if (typeof person.businessEmail !== 'string') return null;
    if (typeof person.foundOn !== 'string' || person.foundOn.trim() === '') return null;

    const businessEmail = person.businessEmail.trim();
    if (businessEmail !== '' && !isLikelyValidEmailAddress(businessEmail)) return null;

    mentions.push({ name: person.name.trim(), role: person.role.trim(), businessEmail, foundOn: person.foundOn.trim() });
  }

  return mentions;
}

/**
 * Deterministic role-priority selection (project-owner refinement,
 * Decision Maker Discovery scope): the first mention whose role matches
 * the highest-ranked entry in `rolePriority` wins. Falls back to the
 * first mention found if none match a known priority role — a real
 * named individual with an unrecognized title is still better than
 * reporting nobody.
 */
export function selectByRolePriority(mentions: RawDecisionMakerMention[], rolePriority: string[]): {
  mention: RawDecisionMakerMention;
  matchedRole: boolean;
} | null {
  if (mentions.length === 0) return null;

  for (const role of rolePriority) {
    const match = mentions.find((mention) => mention.role.toLowerCase().includes(role.toLowerCase()));
    if (match) return { mention: match, matchedRole: true };
  }

  return { mention: mentions[0], matchedRole: false };
}

/**
 * Confidence is computed deterministically, not self-reported by the
 * AI — High requires a role that matched the configured priority list
 * AND a stated email; Medium requires the role match without an email;
 * Low covers everything else (an unranked role, or no role at all).
 */
export function computeConfidence(mention: RawDecisionMakerMention, matchedRole: boolean): Confidence {
  if (matchedRole && mention.businessEmail !== '') return 'High';
  if (matchedRole) return 'Medium';
  return 'Low';
}
