// The Search Engine orchestrator (docs/03-search-engine-company-discovery.md):
// pulls candidates from configured sources in priority order, applies
// lightweight qualification, and hands qualified candidates to the
// Google Sheets Upsert Service for duplicate-safe insertion. Does not
// perform website research, business analysis, email generation, or any
// outreach — those are later phases.

import { logger } from '../core/logger';
import { runSafely } from '../core/runSafely';
import type { DiscoveryConfig } from '../config/schema';
import type { GoogleSheetsUpsertService } from '../googleSheets/upsertService';
import { pickDiscoveryCriteria } from './discoveryCriteria';
import { qualifies } from './qualification';
import type { SearchSource } from './sources';

export interface DiscoveryResult {
  /** Brand-new companies inserted this run — this is what counts toward `dailyLeadLimit`. */
  newQualifiedCount: number;
  /** Already-known companies re-found this run (Last Seen/Times Found updated, not counted toward the target). */
  duplicatesSkipped: number;
  /** Candidates that failed lightweight qualification. */
  rejectedCount: number;
  /** Whether `dailyLeadLimit` was reached before sources ran out (docs/03, exit condition, Decision 10). */
  targetReached: boolean;
  /** One entry per source that failed/threw — the run continues regardless (docs/03, error handling). */
  sourceErrors: Array<{ source: string; message: string }>;
}

/**
 * Runs one discovery pass: rotates to today's region/company-type
 * criteria, queries each configured source in order until the daily
 * target is reached or sources are exhausted, and upserts every
 * qualified candidate. A source that throws is logged and skipped —
 * the run always continues with the remaining sources.
 */
export async function runDiscovery(
  sources: SearchSource[],
  upsertService: Pick<GoogleSheetsUpsertService, 'upsert'>,
  discoveryConfig: DiscoveryConfig,
  now: Date = new Date(),
): Promise<DiscoveryResult> {
  const criteria = pickDiscoveryCriteria(discoveryConfig, now);
  logger.info('Discovery Started', {
    region: criteria.region,
    companyType: criteria.companyType,
    dailyLeadLimit: discoveryConfig.dailyLeadLimit,
    sources: sources.map((s) => s.name),
  });

  let newQualifiedCount = 0;
  let duplicatesSkipped = 0;
  let rejectedCount = 0;
  const sourceErrors: Array<{ source: string; message: string }> = [];

  for (const source of sources) {
    if (newQualifiedCount >= discoveryConfig.dailyLeadLimit) break;

    const sourceResult = await runSafely(`discover:${source.name}`, () => source.discover(criteria));
    if (!sourceResult.ok) {
      sourceErrors.push({ source: source.name, message: sourceResult.error?.message ?? 'Unknown error' });
      continue;
    }

    for (const candidate of sourceResult.value ?? []) {
      if (newQualifiedCount >= discoveryConfig.dailyLeadLimit) break;

      const qualification = qualifies(candidate, discoveryConfig);
      if (!qualification.qualifies) {
        rejectedCount++;
        logger.info('Company Rejected', { website: candidate.website, source: source.name, reasons: qualification.reasons });
        continue;
      }

      const { created } = await upsertService.upsert(
        {
          companyName: candidate.companyName,
          website: candidate.website,
          country: candidate.country ?? '',
          industry: candidate.industry,
          employeeRange: candidate.employeeRange,
        },
        {},
        now,
      );

      if (created) {
        newQualifiedCount++;
        logger.info('Company Found', { website: candidate.website, source: source.name });
      } else {
        duplicatesSkipped++;
        logger.info('Duplicate Skipped', { website: candidate.website, source: source.name });
      }
    }
  }

  const targetReached = newQualifiedCount >= discoveryConfig.dailyLeadLimit;
  const result: DiscoveryResult = { newQualifiedCount, duplicatesSkipped, rejectedCount, targetReached, sourceErrors };

  // Per docs/03's exit condition (Decision 10): running out of sources
  // before reaching the target is a normal, graceful outcome, not an error.
  logger.info('Discovery Completed', { ...result, sourceErrorCount: sourceErrors.length });

  return result;
}
