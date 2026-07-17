// The Business Analysis orchestrator (docs/05-business-analysis-and-service-matching.md):
// for every researched company (`Status = New` with a completed Website
// Research record), decides whether it's a genuine opportunity and,
// if so, which single service to pitch. This is the point at which a
// company can still be disqualified — discovery-time acceptance was
// only provisional. Does not compute a lead score, generate an email,
// or send anything — those are later phases.

import { logger } from '../core/logger';
import { isAutomationBlocked } from '../core/manualAction';
import { runSafely } from '../core/runSafely';
import type { AiProviderClient } from '../ai/aiProvider';
import type { GoogleSheetsUpsertService } from '../googleSheets/upsertService';
import type { CompanyRecord } from '../types/company';
import { buildAnalysisPrompt, parseAnalysisResponse } from './prompt';
import type { BusinessAnalysisResult } from './types';

export interface BusinessAnalysisDependencies {
  aiProvider: AiProviderClient;
  businessServices: string[];
}

/**
 * Analyzes one company. Returns `null` if the AI produced a response
 * but it couldn't be trusted (malformed, missing evidence, too long, or
 * an invalid service/angle pick) — the caller treats that as Needs
 * Review, a data-quality outcome. An AI provider *exception* (rate
 * limit, network, auth) is deliberately not swallowed here — it
 * propagates to the caller, which marks the company Needs Review with
 * the error appended to AI Notes and continues with the rest of the run
 * (project-owner direction after Phase 5 review).
 */
export async function analyzeCompany(
  record: CompanyRecord,
  deps: BusinessAnalysisDependencies,
): Promise<BusinessAnalysisResult | null> {
  const responseText = await deps.aiProvider.generate(buildAnalysisPrompt(record, deps.businessServices));
  return parseAnalysisResponse(responseText, deps.businessServices);
}

export interface BusinessAnalysisRunResult {
  qualifiedCount: number;
  disqualifiedCount: number;
  needsReviewCount: number;
  /** Held for a later run because Manual Action (Pause/Contact Personally/Do Not Contact) currently blocks automation for this company (Phase 12). */
  manualActionSkippedCount: number;
  totalPending: number;
  errors: Array<{ rootDomain: string; message: string }>;
}

/**
 * Analyzes every company that Website Research has completed but that
 * hasn't been analyzed yet: `Status = New` with a non-empty Business
 * Summary. A company still `Status = New` with no summary hasn't been
 * researched yet (pipeline ordering assumption — Website Research runs
 * before Business Analysis each day) and is silently left for a later run,
 * not treated as an error.
 */
export async function runBusinessAnalysis(
  deps: BusinessAnalysisDependencies,
  upsertService: Pick<GoogleSheetsUpsertService, 'listByStatus' | 'updateFields'>,
  now: Date = new Date(),
): Promise<BusinessAnalysisRunResult> {
  const candidates = (await upsertService.listByStatus('New')).filter((record) => record.businessSummary.trim() !== '');
  logger.info('Business Analysis Started', { totalPending: candidates.length });

  let qualifiedCount = 0;
  let disqualifiedCount = 0;
  let needsReviewCount = 0;
  let manualActionSkippedCount = 0;
  const errors: Array<{ rootDomain: string; message: string }> = [];

  for (const record of candidates) {
    // Manual Action always overrides automation (Phase 12) — held untouched for a later run.
    if (isAutomationBlocked(record.manualAction)) {
      manualActionSkippedCount++;
      continue;
    }

    const result = await runSafely(`analyze:${record.rootDomain}`, () => analyzeCompany(record, deps));
    if (!result.ok) {
      const message = result.error?.message ?? 'Unknown error';
      errors.push({ rootDomain: record.rootDomain, message });
      // Project-owner direction: an AI provider exception marks the company
      // Needs Review with the error appended to AI Notes, then the run
      // continues — never halt the workflow over one failed company.
      await upsertService.updateFields(
        record.rootDomain,
        { status: 'Needs Review', aiNotes: `Business Analysis error: ${message}` },
        now,
      );
      needsReviewCount++;
      logger.info('Business Analysis Needs Review', { rootDomain: record.rootDomain, reason: message });
      continue;
    }

    const analysis = result.value;
    if (!analysis) {
      await upsertService.updateFields(
        record.rootDomain,
        { status: 'Needs Review', aiNotes: 'Business Analysis failed: AI response was malformed or ungrounded.' },
        now,
      );
      needsReviewCount++;
      logger.info('Business Analysis Needs Review', { rootDomain: record.rootDomain });
      continue;
    }

    if (analysis.decision === 'Qualified') {
      await upsertService.updateFields(
        record.rootDomain,
        {
          status: 'Qualified',
          bestMatchingService: analysis.bestMatchingService,
          primaryContactAngle: analysis.primaryContactAngle,
          opportunityReason: analysis.opportunityReason,
          aiNotes: `Business Analysis: Qualified — ${analysis.bestMatchingService} / ${analysis.primaryContactAngle} (Confidence: ${analysis.confidence}). Evidence: ${analysis.evidence.join('; ')}.`,
        },
        now,
      );
      qualifiedCount++;
      logger.info('Business Analysis Qualified', {
        rootDomain: record.rootDomain,
        service: analysis.bestMatchingService,
        angle: analysis.primaryContactAngle,
        confidence: analysis.confidence,
      });
    } else {
      await upsertService.updateFields(
        record.rootDomain,
        {
          status: 'Disqualified',
          opportunityReason: analysis.opportunityReason,
          aiNotes: `Business Analysis: Disqualified (Confidence: ${analysis.confidence}). Rejection reason: ${analysis.opportunityReason}. Evidence: ${analysis.evidence.join('; ')}.`,
        },
        now,
      );
      disqualifiedCount++;
      logger.info('Business Analysis Disqualified', { rootDomain: record.rootDomain, confidence: analysis.confidence });
    }
  }

  const runResult: BusinessAnalysisRunResult = {
    qualifiedCount,
    disqualifiedCount,
    needsReviewCount,
    manualActionSkippedCount,
    totalPending: candidates.length,
    errors,
  };
  logger.info('Business Analysis Completed', { ...runResult, errorCount: errors.length });
  return runResult;
}
