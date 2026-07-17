import type { GoogleSheetsUpsertService } from '../googleSheets/upsertService';
import type { CrmSnapshot } from './types';

const DEFAULT_TOP_QUALIFIED_LIMIT = 5;

/**
 * Reads the CRM directly for the standing operational metrics that a
 * single run's results can't provide: the current Needs Review backlog
 * (across every module, not just today's), which companies specifically
 * need manual attention, and the most recently qualified companies.
 */
export async function computeCrmSnapshot(
  upsertService: Pick<GoogleSheetsUpsertService, 'listByStatus'>,
  topQualifiedLimit: number = DEFAULT_TOP_QUALIFIED_LIMIT,
): Promise<CrmSnapshot> {
  const [needsReview, qualified, waitingReply, followUpSent] = await Promise.all([
    upsertService.listByStatus('Needs Review'),
    upsertService.listByStatus('Qualified'),
    upsertService.listByStatus('Waiting Reply'),
    upsertService.listByStatus('Follow-up Sent'),
  ]);

  // Follow-up Engine deliberately leaves `Status` unchanged on a
  // generation/delivery failure (Decision 50) — those companies only
  // surface via `Email Status = Needs Review`, not `Status`, so they'd be
  // invisible here without this second check.
  const followUpNeedsReview = [...waitingReply, ...followUpSent].filter((record) => record.emailStatus === 'Needs Review');

  const manualReviewAlerts = [
    ...needsReview.map((record) => ({ companyName: record.companyName, rootDomain: record.rootDomain, reason: 'Status: Needs Review' })),
    ...followUpNeedsReview.map((record) => ({ companyName: record.companyName, rootDomain: record.rootDomain, reason: 'Follow-up needs review' })),
  ];

  const topQualifiedCompanies = [...qualified]
    .sort((a, b) => b.lastSeen.localeCompare(a.lastSeen))
    .slice(0, topQualifiedLimit)
    .map((record) => ({ companyName: record.companyName, rootDomain: record.rootDomain }));

  return { needsReviewCount: needsReview.length, manualReviewAlerts, topQualifiedCompanies };
}
