import type { DiscoveryCriteria } from './types';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Picks the region/company-type combination for a discovery run,
 * rotating daily rather than repeating the same combination every run
 * (docs/03-search-engine-company-discovery.md, "Search rotation"). The
 * exact weekly schedule shown in that document is explicitly illustrative,
 * not a hard requirement — this implements the underlying rule ("rotate
 * rather than repeat patterns") with a simple, deterministic round-robin
 * over the configured lists, keyed by calendar day so the same day always
 * produces the same pick (useful for predictable manual re-runs).
 */
export function pickDiscoveryCriteria(
  config: { targetCountries: string[]; companyTypes: string[] },
  now: Date,
): DiscoveryCriteria {
  if (config.targetCountries.length === 0) {
    throw new Error('config/icp.json must list at least one target country.');
  }
  if (config.companyTypes.length === 0) {
    throw new Error('config/icp.json must list at least one company type.');
  }

  const dayIndex = Math.floor(now.getTime() / MS_PER_DAY);
  const region = config.targetCountries[dayIndex % config.targetCountries.length];
  const companyType = config.companyTypes[dayIndex % config.companyTypes.length];

  return { region, companyType };
}
