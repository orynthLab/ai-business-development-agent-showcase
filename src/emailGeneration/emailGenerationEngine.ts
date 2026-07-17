// The Email Generation orchestrator (docs/07-email-generation-engine.md):
// for every Qualified company not yet emailed, generates one personalized
// subject/body, validates it against the pre-send checklist, and writes
// the result back via the Upsert Service. Does NOT send anything — that
// is Gmail Integration (a later phase).

import { logger } from '../core/logger';
import { isAutomationBlocked } from '../core/manualAction';
import { runSafely } from '../core/runSafely';
import type { AiProviderClient } from '../ai/aiProvider';
import type { GoogleSheetsUpsertService } from '../googleSheets/upsertService';
import type { CompanyRecord } from '../types/company';
import { buildEmailPrompt, parseEmailResponse } from './prompt';
import { selectTemplate } from './templates';
import type { EmailGenerationOutcome } from './types';
import { validateGeneratedEmail } from './validation';

export interface EmailGenerationDependencies {
  aiProvider: AiProviderClient;
  /** The static, configured signature block (docs/07) — never personalized, never AI-generated. */
  emailSignature: string;
}

/** Required per docs/07: "if any required information is missing, the company should be skipped." */
function findMissingRequiredFields(record: CompanyRecord): string[] {
  const missing: string[] = [];
  if (!record.companyName.trim()) missing.push('Company Name');
  if (!record.website.trim()) missing.push('Website');
  if (!record.businessSummary.trim()) missing.push('Business Summary');
  if (!record.bestMatchingService.trim()) missing.push('Best Matching Service');
  if (!record.opportunityReason.trim()) missing.push('Opportunity Reason');
  if (!record.businessEmail.trim()) missing.push('Decision Maker Email');
  return missing;
}

/**
 * Generates and validates one company's email. An AI provider
 * *exception* is deliberately not caught here — it propagates to the
 * caller's `runSafely` wrapper, which marks the company Needs Review
 * with the error appended to AI Notes and continues (same pattern as
 * Business Analysis, Decision 30).
 */
export async function generateEmailForCompany(
  record: CompanyRecord,
  deps: EmailGenerationDependencies,
): Promise<EmailGenerationOutcome> {
  const missingFields = findMissingRequiredFields(record);
  if (missingFields.length > 0) {
    return { kind: 'skipped', reasons: missingFields.map((field) => `Missing required field: ${field}.`) };
  }

  const template = selectTemplate(record.bestMatchingService, record.primaryContactAngle);
  const responseText = await deps.aiProvider.generate(buildEmailPrompt(record, template));
  const parsed = parseEmailResponse(responseText);
  if (!parsed) {
    return { kind: 'needs-review', reasons: ['AI response was malformed or its claimed CTA was not found in the body.'] };
  }

  const validation = validateGeneratedEmail(record, parsed);
  if (!validation.valid) {
    return { kind: 'needs-review', reasons: validation.reasons };
  }

  return {
    kind: 'generated',
    email: { subject: parsed.subject, body: `${parsed.body}\n\n${deps.emailSignature}`, cta: parsed.cta },
  };
}

export interface EmailGenerationRunResult {
  generatedCount: number;
  skippedCount: number;
  needsReviewCount: number;
  /** Held for a later run because Manual Action (Pause/Contact Personally/Do Not Contact) currently blocks automation for this company (Phase 12). */
  manualActionSkippedCount: number;
  totalPending: number;
  errors: Array<{ rootDomain: string; message: string }>;
}

/**
 * Generates emails for every Qualified company that hasn't been emailed
 * yet (`Email Count = 0`). A skip (missing data, most commonly no
 * Decision Maker Email — Decision Maker Discovery is not yet a built
 * phase, so this will be the common case for now) leaves the company
 * untouched for a later run; it is not an error and not Needs Review.
 */
export async function runEmailGeneration(
  deps: EmailGenerationDependencies,
  upsertService: Pick<GoogleSheetsUpsertService, 'listByStatus' | 'updateFields'>,
  now: Date = new Date(),
): Promise<EmailGenerationRunResult> {
  const candidates = (await upsertService.listByStatus('Qualified')).filter((record) => record.emailCount === 0);
  logger.info('Email Generation Started', { totalPending: candidates.length });

  let generatedCount = 0;
  let skippedCount = 0;
  let needsReviewCount = 0;
  let manualActionSkippedCount = 0;
  const errors: Array<{ rootDomain: string; message: string }> = [];

  for (const record of candidates) {
    // Manual Action always overrides automation (Phase 12) — held untouched for a later run.
    if (isAutomationBlocked(record.manualAction)) {
      manualActionSkippedCount++;
      continue;
    }

    const result = await runSafely(`generate-email:${record.rootDomain}`, () => generateEmailForCompany(record, deps));
    if (!result.ok) {
      const message = result.error?.message ?? 'Unknown error';
      errors.push({ rootDomain: record.rootDomain, message });
      await upsertService.updateFields(
        record.rootDomain,
        { status: 'Needs Review', emailStatus: 'Needs Review', aiNotes: `Email generation error: ${message}` },
        now,
      );
      needsReviewCount++;
      logger.info('Email Generation Needs Review', { rootDomain: record.rootDomain, reason: message });
      continue;
    }

    const outcome = result.value;
    if (!outcome) continue;

    if (outcome.kind === 'skipped') {
      skippedCount++;
      logger.info('Email Generation Skipped', { rootDomain: record.rootDomain, reasons: outcome.reasons });
      continue; // held for a later run — no CRM write, not a failure
    }

    if (outcome.kind === 'needs-review') {
      await upsertService.updateFields(
        record.rootDomain,
        { status: 'Needs Review', emailStatus: 'Needs Review', aiNotes: `Email generation failed: ${outcome.reasons.join(' ')}` },
        now,
      );
      needsReviewCount++;
      logger.info('Email Generation Needs Review', { rootDomain: record.rootDomain, reasons: outcome.reasons });
      continue;
    }

    await upsertService.updateFields(
      record.rootDomain,
      {
        emailSubject: outcome.email.subject,
        emailBody: outcome.email.body,
        emailStatus: 'Generated',
        aiNotes: 'Email generated, pending send.',
      },
      now,
    );
    generatedCount++;
    logger.info('Email Generated', { rootDomain: record.rootDomain });
  }

  const runResult: EmailGenerationRunResult = { generatedCount, skippedCount, needsReviewCount, manualActionSkippedCount, totalPending: candidates.length, errors };
  logger.info('Email Generation Completed', { ...runResult, errorCount: errors.length });
  return runResult;
}
