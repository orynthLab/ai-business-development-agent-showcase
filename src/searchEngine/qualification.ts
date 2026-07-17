import type { DiscoveryConfig } from '../config/schema';
import type { RawCandidate } from './types';

export interface QualificationResult {
  qualifies: boolean;
  /** Populated when `qualifies` is false — which check(s) failed, for logging. */
  reasons: string[];
}

interface NumericRange {
  min: number;
  max: number;
}

/**
 * Parses a source-reported employee range like "11-50", "200+", or a
 * bare "10" into a numeric range. Returns `null` if the text doesn't
 * match any recognized shape — treated as "unverifiable" by `qualifies`,
 * not as "matches everything".
 */
export function parseEmployeeRange(text: string): NumericRange | null {
  const trimmed = text.trim();

  const rangeMatch = trimmed.match(/^(\d+)\s*-\s*(\d+)$/);
  if (rangeMatch) {
    return { min: Number.parseInt(rangeMatch[1], 10), max: Number.parseInt(rangeMatch[2], 10) };
  }

  const plusMatch = trimmed.match(/^(\d+)\s*\+$/);
  if (plusMatch) {
    return { min: Number.parseInt(plusMatch[1], 10), max: Number.POSITIVE_INFINITY };
  }

  const singleMatch = trimmed.match(/^(\d+)$/);
  if (singleMatch) {
    const n = Number.parseInt(singleMatch[1], 10);
    return { min: n, max: n };
  }

  return null;
}

function rangesOverlap(a: NumericRange, b: NumericRange): boolean {
  return a.min <= b.max && a.max >= b.min;
}

/** Case-insensitive: exact match, or either string contains the other. */
function matchesAny(value: string, allowed: string[]): boolean {
  const needle = value.trim().toLowerCase();
  if (needle === '') return false;
  return allowed.some((candidate) => {
    const haystack = candidate.toLowerCase();
    return haystack === needle || haystack.includes(needle) || needle.includes(haystack);
  });
}

/**
 * Lightweight, discovery-time qualification only (docs/03-search-engine-company-discovery.md,
 * Reconciled per Decision 3): ICP company-type/industry match, employee
 * size within the configured range, and target-country match. Full
 * qualification (the 6/7 business questions, service matching, lead
 * scoring) happens later, in Business Analysis, once website research
 * exists to answer them.
 *
 * A candidate missing the data needed to check a rule (no country, no
 * industry, no employee range) fails that rule rather than passing it —
 * "unverifiable" is not the same as "matches", consistent with this
 * system's quality-over-quantity philosophy.
 *
 * Not enforced here (and not silently invented): the named exclusions in
 * `config/icp.json` (Fortune 500, government, university, non-profit,
 * closed/blacklisted companies) — no discovery source reports a signal
 * that identifies these, so there is nothing concrete to check against.
 * In practice, the employee-range and company-type filters already
 * exclude the overwhelming majority of these (e.g. a Fortune 500 company
 * will not report a 1-30 employee range) — see the Phase 3 report for
 * this as an explicit, flagged assumption rather than a silent gap.
 */
export function qualifies(candidate: RawCandidate, config: DiscoveryConfig): QualificationResult {
  const reasons: string[] = [];

  if (!candidate.country || !matchesAny(candidate.country, config.targetCountries)) {
    reasons.push(`Country "${candidate.country ?? '(none reported)'}" is not in the configured target countries.`);
  }

  const allowedTypes = [...config.companyTypes, ...config.industries];
  if (!candidate.industry || !matchesAny(candidate.industry, allowedTypes)) {
    reasons.push(`Industry/company type "${candidate.industry ?? '(none reported)'}" does not match the configured ICP.`);
  }

  if (!candidate.employeeRange) {
    reasons.push('No employee range reported — cannot verify against the configured employee size filter.');
  } else {
    const parsed = parseEmployeeRange(candidate.employeeRange);
    if (!parsed) {
      reasons.push(`Employee range "${candidate.employeeRange}" could not be parsed.`);
    } else if (!rangesOverlap(parsed, config.employeeRange)) {
      reasons.push(
        `Employee range "${candidate.employeeRange}" does not overlap the configured ${config.employeeRange.min}-${config.employeeRange.max}.`,
      );
    }
  }

  return { qualifies: reasons.length === 0, reasons };
}
