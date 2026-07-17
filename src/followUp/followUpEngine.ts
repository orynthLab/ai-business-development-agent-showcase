// The Follow-up Engine orchestrator (docs/09-follow-up-engine.md): for
// every company currently awaiting a reply, checks the Gmail thread for
// a genuine reply first (Rule 7 — takes priority over everything else),
// then applies manual-action gating, the 3-email cap, and the due-date
// check before generating and sending one follow-up. Sequential, one
// company at a time — matches the Gmail Integration sending pattern.

import type { AiProviderClient } from '../ai/aiProvider';
import type { AppConfig } from '../config/schema';
import { addDays, toIsoDate } from '../core/date';
import { logger } from '../core/logger';
import { isAutomationBlocked } from '../core/manualAction';
import { runSafely } from '../core/runSafely';
import type { EmailSender } from '../gmail/emailSender';
import type { ReplyDetector } from '../gmail/replyDetection';
import type { GoogleSheetsUpsertService } from '../googleSheets/upsertService';
import type { CompanyRecord } from '../types/company';
import { buildFollowUpPrompt, parseFollowUpResponse } from './prompt';
import type { FollowUpGenerationOutcome } from './types';
import { validateFollowUpEmail } from './validation';

export interface FollowUpDependencies {
  aiProvider: AiProviderClient;
  emailSender: EmailSender;
  replyDetector: ReplyDetector;
  /** The static, configured signature block — never personalized, never AI-generated (same as Email Generation, docs/07). */
  emailSignature: string;
}

function findMissingRequiredFields(record: CompanyRecord): string[] {
  const missing: string[] = [];
  if (!record.companyName.trim()) missing.push('Company Name');
  if (!record.businessEmail.trim()) missing.push('Business Email');
  if (!record.emailSubject.trim()) missing.push('Email Subject (no previous email on file to reference)');
  if (!record.emailBody.trim()) missing.push('Email Body (no previous email on file to reference)');
  return missing;
}

/**
 * Generates and validates one company's follow-up. An AI provider
 * *exception* is deliberately not caught here — it propagates to the
 * caller's `runSafely` wrapper (same pattern as Email Generation,
 * Decision 33), which records it without pulling the company out of the
 * active Waiting Reply / Follow-up Sent cycle.
 */
export async function generateFollowUpForCompany(
  record: CompanyRecord,
  deps: FollowUpDependencies,
  followUpNumber: number,
): Promise<FollowUpGenerationOutcome> {
  const missingFields = findMissingRequiredFields(record);
  if (missingFields.length > 0) {
    return { kind: 'needs-review', reasons: missingFields.map((field) => `Missing required field: ${field}.`) };
  }

  const responseText = await deps.aiProvider.generate(buildFollowUpPrompt(record, followUpNumber));
  const parsed = parseFollowUpResponse(responseText);
  if (!parsed) {
    return { kind: 'needs-review', reasons: ['AI response was malformed.'] };
  }

  const validation = validateFollowUpEmail(record, parsed);
  if (!validation.valid) {
    return { kind: 'needs-review', reasons: validation.reasons };
  }

  return { kind: 'generated', email: { subject: parsed.subject, body: `${parsed.body}\n\n${deps.emailSignature}` } };
}

export interface FollowUpRunResult {
  totalActive: number;
  repliedCount: number;
  followUpSentCount: number;
  closedCount: number;
  skippedCount: number;
  needsReviewCount: number;
  failedCount: number;
  errors: Array<{ rootDomain: string; message: string }>;
}

/**
 * Runs one daily follow-up cycle over every company in `Waiting Reply` or
 * `Follow-up Sent`. Strictly sequential — a plain loop, never `Promise.all`,
 * matching the Gmail Integration sending pattern (Phase 8).
 */
export async function runFollowUpEngine(
  deps: FollowUpDependencies,
  upsertService: Pick<GoogleSheetsUpsertService, 'listByStatus' | 'updateFields'>,
  config: Pick<AppConfig, 'outreach'>,
  now: Date = new Date(),
): Promise<FollowUpRunResult> {
  const active = [...(await upsertService.listByStatus('Waiting Reply')), ...(await upsertService.listByStatus('Follow-up Sent'))];
  logger.info('Follow-up Engine Started', { totalActive: active.length });

  const cap = 1 + config.outreach.maximumFollowUps;
  const today = toIsoDate(now);

  let repliedCount = 0;
  let followUpSentCount = 0;
  let closedCount = 0;
  let skippedCount = 0;
  let needsReviewCount = 0;
  let failedCount = 0;
  const errors: Array<{ rootDomain: string; message: string }> = [];

  for (const record of active) {
    // Rule 7: reply check runs first, independent of and ahead of every other check.
    if (record.gmailThreadId) {
      const replyCheck = await runSafely(`reply-check:${record.rootDomain}`, () => deps.replyDetector.hasReply(record.gmailThreadId));
      if (!replyCheck.ok) {
        const message = replyCheck.error?.message ?? 'Unknown error';
        errors.push({ rootDomain: record.rootDomain, message });
        logger.info('Follow-up Engine Reply Check Failed', { rootDomain: record.rootDomain, message });
        continue; // transient failure — retried automatically on the next run, no CRM change
      }
      if (replyCheck.value) {
        await upsertService.updateFields(
          record.rootDomain,
          { status: 'Replied', emailStatus: 'Replied', nextFollowUpDate: null, aiNotes: 'Reply detected — all future automated outreach stopped.' },
          now,
        );
        repliedCount++;
        logger.info('Reply Detected', { rootDomain: record.rootDomain });
        continue;
      }
    }

    // Rule 8: manual overrides always take precedence.
    if (isAutomationBlocked(record.manualAction)) {
      skippedCount++;
      continue;
    }

    // Phase 12: dailyEmailLimit caps total sends (first + follow-up count
    // separately, per module) — once reached, remaining companies are left
    // untouched for the next run rather than partially processed.
    if (followUpSentCount + closedCount >= config.outreach.dailyEmailLimit) {
      logger.info('Follow-up Engine Daily Email Limit Reached', { dailyEmailLimit: config.outreach.dailyEmailLimit });
      break;
    }

    // Rule 6: hard cap of `cap` total emails (defensive — catches a company already at/over cap).
    if (record.emailCount >= cap) {
      await upsertService.updateFields(
        record.rootDomain,
        { status: 'Closed', aiNotes: `Maximum of ${cap} emails already sent with no reply — Status set to Closed (Reason: No Response).` },
        now,
      );
      closedCount++;
      continue;
    }

    // Rule 2: due-date eligibility.
    if (!record.nextFollowUpDate || record.nextFollowUpDate > today) {
      skippedCount++;
      continue;
    }

    const followUpNumber = record.emailCount; // emailCount hasn't been incremented for this attempt yet
    const genResult = await runSafely(`generate-followup:${record.rootDomain}`, () => generateFollowUpForCompany(record, deps, followUpNumber));

    if (!genResult.ok) {
      const message = genResult.error?.message ?? 'Unknown error';
      errors.push({ rootDomain: record.rootDomain, message });
      // Deliberately leaves `Status` untouched (unlike Business Analysis/Email
      // Generation's Needs Review pattern) — the company must stay in Waiting
      // Reply/Follow-up Sent so reply detection keeps running for it.
      await upsertService.updateFields(
        record.rootDomain,
        { emailStatus: 'Needs Review', aiNotes: `Follow-up #${followUpNumber} generation error: ${message}` },
        now,
      );
      needsReviewCount++;
      logger.info('Follow-up Needs Review', { rootDomain: record.rootDomain, reason: message });
      continue;
    }

    const outcome = genResult.value;
    if (!outcome) continue;

    if (outcome.kind === 'needs-review') {
      await upsertService.updateFields(
        record.rootDomain,
        { emailStatus: 'Needs Review', aiNotes: `Follow-up #${followUpNumber} generation failed: ${outcome.reasons.join(' ')}` },
        now,
      );
      needsReviewCount++;
      logger.info('Follow-up Needs Review', { rootDomain: record.rootDomain, reasons: outcome.reasons });
      continue;
    }

    const sendResult = await runSafely(`send-followup:${record.rootDomain}`, () =>
      deps.emailSender.send({ to: record.businessEmail, subject: outcome.email.subject, body: outcome.email.body }),
    );

    if (!sendResult.ok) {
      const message = sendResult.error?.message ?? 'Unknown error';
      errors.push({ rootDomain: record.rootDomain, message });
      // Decision 9: never increment Email Count or advance Status/dates on a failed send — stays retry-eligible.
      await upsertService.updateFields(
        record.rootDomain,
        { emailStatus: 'Failed', aiNotes: `Follow-up #${followUpNumber} send failed: ${message}` },
        now,
      );
      failedCount++;
      logger.info('Follow-up Send Failed', { rootDomain: record.rootDomain, message });
      continue;
    }

    const sendValue = sendResult.value!;
    const newEmailCount = record.emailCount + 1;
    const reachedCap = newEmailCount >= cap;
    const sendNote = sendValue.dryRun
      ? `[DRY RUN] Follow-up #${followUpNumber} — no email was actually sent. DRY_RUN mode is enabled; generation, validation, and this CRM update all ran normally.`
      : `Follow-up #${followUpNumber} sent. Gmail Message ID: ${sendValue.messageId}. Gmail Thread ID: ${sendValue.threadId}.`;

    await upsertService.updateFields(
      record.rootDomain,
      {
        status: reachedCap ? 'Closed' : 'Follow-up Sent',
        emailStatus: 'Sent',
        emailCount: newEmailCount,
        emailSubject: outcome.email.subject,
        emailBody: outcome.email.body,
        gmailMessageId: sendValue.messageId,
        gmailThreadId: sendValue.threadId,
        lastContactDate: today,
        nextFollowUpDate: reachedCap ? null : toIsoDate(addDays(now, config.outreach.followUpDays)),
        aiNotes: reachedCap ? `${sendNote} Maximum of ${cap} emails reached with no reply — Status set to Closed (Reason: No Response).` : sendNote,
      },
      now,
    );

    if (reachedCap) {
      closedCount++;
    } else {
      followUpSentCount++;
    }
    logger.info('Follow-up Sent', { rootDomain: record.rootDomain, dryRun: sendValue.dryRun, closed: reachedCap });
  }

  const runResult: FollowUpRunResult = {
    totalActive: active.length,
    repliedCount,
    followUpSentCount,
    closedCount,
    skippedCount,
    needsReviewCount,
    failedCount,
    errors,
  };
  logger.info('Follow-up Engine Completed', { ...runResult, errorCount: errors.length });
  return runResult;
}
