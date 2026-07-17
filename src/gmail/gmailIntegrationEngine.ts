// The Gmail Integration orchestrator (Phase 8, project-owner instructions):
// for every Qualified company with a generated (or previously failed)
// email and no prior send, re-validates the stored content one last
// time, then sends it — sequentially, one company at a time, no
// parallel sending. Does not implement Follow-up or Telegram.

import type { AppConfig } from '../config/schema';
import { addDays, toIsoDate } from '../core/date';
import { logger } from '../core/logger';
import { isAutomationBlocked } from '../core/manualAction';
import { runSafely } from '../core/runSafely';
import { validateGeneratedEmail } from '../emailGeneration/validation';
import type { GoogleSheetsUpsertService } from '../googleSheets/upsertService';
import type { CompanyRecord } from '../types/company';
import type { EmailSender } from './emailSender';

export interface GmailIntegrationDependencies {
  emailSender: EmailSender;
}

export type GmailSendOutcome =
  | { kind: 'sent'; messageId: string; threadId: string; dryRun: boolean }
  | { kind: 'needs-review'; reasons: string[] }
  | { kind: 'failed'; message: string };

/**
 * Sends one company's email. A validation failure is a content problem
 * (docs/07's pre-send gate) — `Needs Review`, not retried automatically.
 * A Gmail API failure is treated per Decision 9: never increments Email
 * Count, and stays eligible for a retry on the next run.
 */
export async function sendEmailForCompany(
  record: CompanyRecord,
  deps: GmailIntegrationDependencies,
): Promise<GmailSendOutcome> {
  const validation = validateGeneratedEmail(record, { subject: record.emailSubject, body: record.emailBody, cta: '' });
  if (!validation.valid) {
    return { kind: 'needs-review', reasons: validation.reasons };
  }

  const result = await runSafely(`gmail-send:${record.rootDomain}`, () =>
    deps.emailSender.send({ to: record.businessEmail, subject: record.emailSubject, body: record.emailBody }),
  );

  if (!result.ok) {
    return { kind: 'failed', message: result.error?.message ?? 'Unknown error' };
  }
  // runSafely resolves to `undefined` only when the callback itself returned
  // undefined, which EmailSender.send() never does — this satisfies the type checker.
  const sendResult = result.value!;

  return { kind: 'sent', messageId: sendResult.messageId, threadId: sendResult.threadId, dryRun: sendResult.dryRun };
}

export interface GmailIntegrationRunResult {
  sentCount: number;
  needsReviewCount: number;
  failedCount: number;
  /** Held for a later run because Manual Action (Pause/Contact Personally/Do Not Contact) currently blocks automation for this company (Phase 12). */
  manualActionSkippedCount: number;
  totalPending: number;
  errors: Array<{ rootDomain: string; message: string }>;
}

/**
 * Sends every Qualified company's generated email that hasn't been sent
 * yet (`Email Count = 0`), including ones stuck at `Email Status =
 * Failed` from a prior run (Decision 9 — failed sends remain eligible
 * for retry). Processed strictly sequentially — no parallel sending.
 */
export async function runGmailIntegration(
  deps: GmailIntegrationDependencies,
  upsertService: Pick<GoogleSheetsUpsertService, 'listByStatus' | 'updateFields'>,
  config: Pick<AppConfig, 'outreach'>,
  now: Date = new Date(),
): Promise<GmailIntegrationRunResult> {
  const candidates = (await upsertService.listByStatus('Qualified')).filter(
    (record) => record.emailCount === 0 && (record.emailStatus === 'Generated' || record.emailStatus === 'Failed'),
  );
  logger.info('Gmail Integration Started', { totalPending: candidates.length });

  let sentCount = 0;
  let needsReviewCount = 0;
  let failedCount = 0;
  let manualActionSkippedCount = 0;
  const errors: Array<{ rootDomain: string; message: string }> = [];

  // Sequential by design (project-owner instruction) — never Promise.all here.
  for (const record of candidates) {
    // Manual Action always overrides automation (Phase 12) — held untouched for a later run.
    if (isAutomationBlocked(record.manualAction)) {
      manualActionSkippedCount++;
      continue;
    }

    // dailyEmailLimit caps total sends per run (Phase 12) — remaining
    // candidates are left untouched for the next run, not partially sent.
    if (sentCount >= config.outreach.dailyEmailLimit) {
      logger.info('Gmail Integration Daily Email Limit Reached', { dailyEmailLimit: config.outreach.dailyEmailLimit });
      break;
    }

    const outcome = await sendEmailForCompany(record, deps);

    if (outcome.kind === 'needs-review') {
      await upsertService.updateFields(
        record.rootDomain,
        { status: 'Needs Review', emailStatus: 'Needs Review', aiNotes: `Gmail Integration: send blocked by validation. ${outcome.reasons.join(' ')}` },
        now,
      );
      needsReviewCount++;
      logger.info('Gmail Integration Needs Review', { rootDomain: record.rootDomain, reasons: outcome.reasons });
      continue;
    }

    if (outcome.kind === 'failed') {
      // Decision 9: never increment Email Count or advance Status/dates on a failed send — stays retry-eligible.
      await upsertService.updateFields(
        record.rootDomain,
        { emailStatus: 'Failed', aiNotes: `Gmail Integration: send failed: ${outcome.message}` },
        now,
      );
      errors.push({ rootDomain: record.rootDomain, message: outcome.message });
      failedCount++;
      logger.info('Email Send Failed', { rootDomain: record.rootDomain, message: outcome.message });
      continue;
    }

    const today = toIsoDate(now);
    const sendNote = outcome.dryRun
      ? '[DRY RUN] No email was actually sent — DRY_RUN mode is enabled. Generation, validation, and this CRM update all ran normally.'
      : `Email sent. Gmail Message ID: ${outcome.messageId}. Gmail Thread ID: ${outcome.threadId}.`;
    await upsertService.updateFields(
      record.rootDomain,
      {
        status: 'Waiting Reply',
        emailStatus: 'Sent',
        emailCount: 1,
        gmailMessageId: outcome.messageId,
        gmailThreadId: outcome.threadId,
        firstContactDate: today,
        lastContactDate: today,
        nextFollowUpDate: toIsoDate(addDays(now, config.outreach.followUpDays)),
        aiNotes: sendNote,
      },
      now,
    );
    sentCount++;
    logger.info('Email Sent', { rootDomain: record.rootDomain, dryRun: outcome.dryRun, messageId: outcome.messageId });
  }

  const runResult: GmailIntegrationRunResult = { sentCount, needsReviewCount, failedCount, manualActionSkippedCount, totalPending: candidates.length, errors };
  logger.info('Gmail Integration Completed', { ...runResult, errorCount: errors.length });
  return runResult;
}
