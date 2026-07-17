// The Decision Maker Discovery orchestrator (docs/06-decision-maker-discovery.md):
// for every Qualified company with no decision maker on file yet, tries
// each configured source in priority order until one finds a reliable
// contact, and writes the result back via the Upsert Service. Never
// guesses or synthesizes an email address. If no source finds a
// reliable match, the company is marked Needs Review and the run
// continues — one company's failure never halts the workflow.

import { logger } from '../core/logger';
import { isAutomationBlocked } from '../core/manualAction';
import { runSafely } from '../core/runSafely';
import type { GoogleSheetsUpsertService } from '../googleSheets/upsertService';
import type { CompanyRecord } from '../types/company';
import type { DecisionMakerCandidate, DecisionMakerSource } from './types';

export interface DecisionMakerDiscoveryDependencies {
  /** In priority order — the first source to return a candidate wins. */
  sources: DecisionMakerSource[];
}

export interface FindDecisionMakerResult {
  candidate: DecisionMakerCandidate | null;
  sourceErrors: Array<{ source: string; message: string }>;
}

/**
 * Tries each source in priority order. A source that throws is logged
 * and skipped — the next source in the priority order is still tried,
 * exactly like the Phase 3 Search Engine's multi-source fallback.
 */
export async function findDecisionMakerForCompany(
  record: CompanyRecord,
  deps: DecisionMakerDiscoveryDependencies,
): Promise<FindDecisionMakerResult> {
  const sourceErrors: Array<{ source: string; message: string }> = [];

  for (const source of deps.sources) {
    const result = await runSafely(`decision-maker:${source.name}`, () => source.find(record));
    if (!result.ok) {
      sourceErrors.push({ source: source.name, message: result.error?.message ?? 'Unknown error' });
      continue;
    }
    if (result.value) {
      return { candidate: result.value, sourceErrors };
    }
  }

  return { candidate: null, sourceErrors };
}

export interface DecisionMakerDiscoveryRunResult {
  foundCount: number;
  needsReviewCount: number;
  /** Held for a later run because Manual Action (Pause/Contact Personally/Do Not Contact) currently blocks automation for this company (Phase 12). */
  manualActionSkippedCount: number;
  totalPending: number;
  /** Per-source failures encountered along the way — a source outage never stops the run. */
  sourceErrors: Array<{ rootDomain: string; source: string; message: string }>;
}

/**
 * Runs discovery for every Qualified company that doesn't have a
 * decision maker on file yet (`Decision Maker` and `Business Email`
 * both still empty).
 */
export async function runDecisionMakerDiscovery(
  deps: DecisionMakerDiscoveryDependencies,
  upsertService: Pick<GoogleSheetsUpsertService, 'listByStatus' | 'updateFields'>,
  now: Date = new Date(),
): Promise<DecisionMakerDiscoveryRunResult> {
  const candidates = (await upsertService.listByStatus('Qualified')).filter(
    (record) => !record.decisionMaker.trim() && !record.businessEmail.trim(),
  );
  logger.info('Decision Maker Discovery Started', { totalPending: candidates.length });

  let foundCount = 0;
  let needsReviewCount = 0;
  let manualActionSkippedCount = 0;
  const sourceErrors: Array<{ rootDomain: string; source: string; message: string }> = [];

  for (const record of candidates) {
    // Manual Action always overrides automation (Phase 12) — held untouched for a later run.
    if (isAutomationBlocked(record.manualAction)) {
      manualActionSkippedCount++;
      continue;
    }

    const { candidate, sourceErrors: perCompanySourceErrors } = await findDecisionMakerForCompany(record, deps);
    for (const error of perCompanySourceErrors) {
      sourceErrors.push({ rootDomain: record.rootDomain, ...error });
    }

    if (!candidate) {
      await upsertService.updateFields(
        record.rootDomain,
        { status: 'Needs Review', aiNotes: 'Decision Maker Discovery: no reliable decision maker found.' },
        now,
      );
      needsReviewCount++;
      logger.info('Decision Maker Discovery Needs Review', { rootDomain: record.rootDomain });
      continue;
    }

    const emailNote = candidate.businessEmail ? ` Email found via ${candidate.businessEmailSource}.` : ' No public email found.';
    await upsertService.updateFields(
      record.rootDomain,
      {
        decisionMaker: candidate.name,
        role: candidate.role,
        businessEmail: candidate.businessEmail,
        linkedIn: candidate.linkedIn,
        aiNotes: `Decision Maker Discovery: found ${candidate.name}${candidate.role ? ` (${candidate.role})` : ''}. Confidence: ${candidate.confidence}.${emailNote}`,
      },
      now,
    );
    foundCount++;
    logger.info('Decision Maker Found', { rootDomain: record.rootDomain, confidence: candidate.confidence });
  }

  const runResult: DecisionMakerDiscoveryRunResult = { foundCount, needsReviewCount, manualActionSkippedCount, totalPending: candidates.length, sourceErrors };
  logger.info('Decision Maker Discovery Completed', { ...runResult, sourceErrorCount: sourceErrors.length });
  return runResult;
}
