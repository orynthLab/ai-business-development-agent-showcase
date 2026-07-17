// Manual Action verification, across every module that can change CRM
// state or lead to a company being contacted — not just Follow-up
// Engine. `Manual Action` is documented (docs/01-business-prd.md;
// docs/09-follow-up-engine.md, Rule 8) as always taking precedence over
// any AI decision.
//
// Phase 11 found that only Follow-up Engine actually enforced this —
// Business Analysis, Decision Maker Discovery, Email Generation, and
// Gmail Integration all ignored `manualAction` entirely. Phase 12 fixed
// this via the shared `isAutomationBlocked` helper (`src/core/manualAction.ts`).
// This file verifies the fix holds across all five modules.
//
// `Manual Action` is a user-protected column — `UpsertFields` deliberately
// has no `manualAction` field (Decision 4), so it can never be set via
// the normal upsert()/updateFields() path any module uses. To seed a
// company with a given Manual Action for this test, we build the full
// `CompanyRecord` directly (as if a human had edited the sheet) and
// insert it into the fake worksheet directly, bypassing the Upsert
// Service — exactly the situation these tests need to simulate.

import { describe, expect, it } from 'vitest';
import type { AiProviderClient } from '../ai/aiProvider';
import type { AppConfig } from '../config/schema';
import { runBusinessAnalysis } from '../businessAnalysis/businessAnalysisEngine';
import type { DecisionMakerSource } from '../decisionMakerDiscovery/types';
import { runDecisionMakerDiscovery } from '../decisionMakerDiscovery/decisionMakerDiscoveryEngine';
import { runEmailGeneration } from '../emailGeneration/emailGenerationEngine';
import type { EmailSender } from '../gmail/emailSender';
import { runGmailIntegration } from '../gmail/gmailIntegrationEngine';
import type { ReplyDetector } from '../gmail/replyDetection';
import { runFollowUpEngine } from '../followUp/followUpEngine';
import { createNewCompanyRecord } from '../googleSheets/newCompanyRecord';
import { toSheetRow } from '../googleSheets/sheetMapping';
import { FakeWorksheet } from '../googleSheets/testUtils';
import { GoogleSheetsUpsertService } from '../googleSheets/upsertService';
import type { CompanyRecord, ManualAction } from '../types/company';

const NOW = new Date(2026, 6, 14);
const OUTREACH_CONFIG: Pick<AppConfig, 'outreach'> = {
  outreach: { dailyEmailLimit: 50, emailSignature: 'The Team', followUpDays: 30, maximumFollowUps: 2, businessServices: ['Workflow Automation'] },
};
const BUSINESS_SUMMARY = '## What They Do\nX\n\n## Who They Serve\nY\n\n## Products & Services\n- Z\n\n## Notable Signals\n- None found';
const BLOCKING_ACTIONS: ManualAction[] = ['Pause', 'Contact Personally', 'Do Not Contact'];

const VALID_EMAIL_RESPONSE = JSON.stringify({
  subject: 'Quick idea for Acme',
  body: 'Hi Jane, a note about Acme and Workflow Automation. Would you be open to a quick call?',
  cta: 'Would you be open to a quick call?',
});
const QUALIFIED_ANALYSIS_RESPONSE = JSON.stringify({
  qualified: true,
  bestMatchingService: 'Workflow Automation',
  primaryContactAngle: 'Workflow Optimization',
  opportunityReason: 'Manual inventory tracking is a clear automation opportunity.',
  confidence: 'High',
  evidence: ['Still uses spreadsheets for inventory tracking', 'No automation currently in place'],
});

function fakeAiProvider(response: string): AiProviderClient {
  return { generate: async () => response };
}

/** Inserts a company with an arbitrary `manualAction`, bypassing the Upsert Service (see file header). */
async function seedCompany(worksheet: FakeWorksheet, overrides: Partial<CompanyRecord>) {
  const base = createNewCompanyRecord({ companyName: 'Acme', website: 'https://acme.com', country: 'USA', rootDomain: 'acme.com' }, NOW);
  const record: CompanyRecord = { ...base, ...overrides };
  await worksheet.addRow(toSheetRow(record));
}

describe('Business Analysis — Manual Action enforcement (Phase 12)', () => {
  it.each(BLOCKING_ACTIONS)('%s holds the company untouched — no analysis performed', async (manualAction) => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedCompany(worksheet, { status: 'New', manualAction, businessSummary: BUSINESS_SUMMARY });

    const result = await runBusinessAnalysis({ aiProvider: fakeAiProvider(QUALIFIED_ANALYSIS_RESPONSE), businessServices: ['Workflow Automation'] }, upsertService, NOW);

    expect(result.manualActionSkippedCount).toBe(1);
    expect(result.qualifiedCount).toBe(0);
    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.status).toBe('New'); // untouched
  });

  it('High Priority does not block analysis', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedCompany(worksheet, { status: 'New', manualAction: 'High Priority', businessSummary: BUSINESS_SUMMARY });

    const result = await runBusinessAnalysis({ aiProvider: fakeAiProvider(QUALIFIED_ANALYSIS_RESPONSE), businessServices: ['Workflow Automation'] }, upsertService, NOW);

    expect(result.qualifiedCount).toBe(1);
    expect(result.manualActionSkippedCount).toBe(0);
  });
});

describe('Decision Maker Discovery — Manual Action enforcement (Phase 12)', () => {
  const source: DecisionMakerSource = {
    name: 'Company Website',
    find: async () => ({ name: 'Jane Smith', role: 'CEO', businessEmail: 'jane@acme.com', businessEmailSource: 'Team Page', linkedIn: '', confidence: 'High' }),
  };

  it.each(BLOCKING_ACTIONS)('%s holds the company untouched — no discovery performed', async (manualAction) => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedCompany(worksheet, { status: 'Qualified', manualAction });

    const result = await runDecisionMakerDiscovery({ sources: [source] }, upsertService, NOW);

    expect(result.manualActionSkippedCount).toBe(1);
    expect(result.foundCount).toBe(0);
    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.businessEmail).toBe(''); // untouched
  });

  it('High Priority does not block discovery', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedCompany(worksheet, { status: 'Qualified', manualAction: 'High Priority' });

    const result = await runDecisionMakerDiscovery({ sources: [source] }, upsertService, NOW);

    expect(result.foundCount).toBe(1);
    expect(result.manualActionSkippedCount).toBe(0);
  });
});

describe('Email Generation — Manual Action enforcement (Phase 12 fix, was a gap in Phase 11)', () => {
  it.each(BLOCKING_ACTIONS)('%s holds the company untouched — no email generated', async (manualAction) => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedCompany(worksheet, {
      status: 'Qualified',
      manualAction,
      businessSummary: BUSINESS_SUMMARY,
      bestMatchingService: 'Workflow Automation',
      opportunityReason: 'Fit.',
      businessEmail: 'jane@acme.com',
    });

    const result = await runEmailGeneration({ aiProvider: fakeAiProvider(VALID_EMAIL_RESPONSE), emailSignature: 'The Team' }, upsertService, NOW);

    expect(result.manualActionSkippedCount).toBe(1);
    expect(result.generatedCount).toBe(0);
    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.emailStatus).toBe('Pending'); // untouched
  });

  it('High Priority does not block generation', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedCompany(worksheet, {
      status: 'Qualified',
      manualAction: 'High Priority',
      businessSummary: BUSINESS_SUMMARY,
      bestMatchingService: 'Workflow Automation',
      opportunityReason: 'Fit.',
      businessEmail: 'jane@acme.com',
    });

    const result = await runEmailGeneration({ aiProvider: fakeAiProvider(VALID_EMAIL_RESPONSE), emailSignature: 'The Team' }, upsertService, NOW);

    expect(result.generatedCount).toBe(1);
    expect(result.manualActionSkippedCount).toBe(0);
  });
});

describe('Gmail Integration — Manual Action enforcement (Phase 12 fix, was a gap in Phase 11)', () => {
  it.each(BLOCKING_ACTIONS)('%s holds the company untouched — first email is never sent', async (manualAction) => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedCompany(worksheet, {
      status: 'Qualified',
      manualAction,
      emailStatus: 'Generated',
      bestMatchingService: 'Workflow Automation',
      businessEmail: 'jane@acme.com',
      emailSubject: 'Quick idea for Acme',
      emailBody: 'Hi Jane, a note about Acme and Workflow Automation.',
    });
    const sender: EmailSender = { send: async () => ({ messageId: 'msg-1', threadId: 'thread-1', dryRun: false }) };

    const result = await runGmailIntegration({ emailSender: sender }, upsertService, OUTREACH_CONFIG, NOW);

    expect(result.manualActionSkippedCount).toBe(1);
    expect(result.sentCount).toBe(0);
    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.emailStatus).toBe('Generated'); // untouched — never sent
    expect(acme.gmailMessageId).toBe('');
  });

  it('High Priority does not block sending', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedCompany(worksheet, {
      status: 'Qualified',
      manualAction: 'High Priority',
      emailStatus: 'Generated',
      bestMatchingService: 'Workflow Automation',
      businessEmail: 'jane@acme.com',
      emailSubject: 'Quick idea for Acme',
      emailBody: 'Hi Jane, a note about Acme and Workflow Automation.',
    });
    const sender: EmailSender = { send: async () => ({ messageId: 'msg-1', threadId: 'thread-1', dryRun: false }) };

    const result = await runGmailIntegration({ emailSender: sender }, upsertService, OUTREACH_CONFIG, NOW);

    expect(result.sentCount).toBe(1);
    expect(result.manualActionSkippedCount).toBe(0);
  });
});

describe('Follow-up Engine — Manual Action enforcement (Rule 8, correct since Phase 9)', () => {
  it.each(BLOCKING_ACTIONS)('%s blocks a due follow-up from being sent', async (manualAction) => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedCompany(worksheet, {
      status: 'Waiting Reply',
      manualAction,
      emailStatus: 'Sent',
      emailCount: 1,
      businessEmail: 'jane@acme.com',
      emailSubject: 'Quick idea for Acme',
      emailBody: 'Hi Jane, a fairly long note about Acme with plenty of detail in it.',
      nextFollowUpDate: '2026-07-14',
    });
    const sender: EmailSender = { send: async () => ({ messageId: 'x', threadId: 'y', dryRun: false }) };
    const replyDetector: ReplyDetector = { hasReply: async () => false };

    const result = await runFollowUpEngine(
      { aiProvider: fakeAiProvider(VALID_EMAIL_RESPONSE), emailSender: sender, replyDetector, emailSignature: 'The Team' },
      upsertService,
      OUTREACH_CONFIG,
      NOW,
    );

    expect(result.skippedCount).toBe(1);
    expect(result.followUpSentCount).toBe(0);
  });

  it('High Priority does not block or alter follow-up timing — only affects prioritization, per Rule 8', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedCompany(worksheet, {
      status: 'Waiting Reply',
      manualAction: 'High Priority',
      emailStatus: 'Sent',
      emailCount: 1,
      businessEmail: 'jane@acme.com',
      emailSubject: 'Quick idea for Acme',
      emailBody: 'Hi Jane, a fairly long note about Acme with plenty of detail in it.',
      nextFollowUpDate: '2026-07-14',
    });
    const sender: EmailSender = { send: async () => ({ messageId: 'x', threadId: 'y', dryRun: false }) };
    const replyDetector: ReplyDetector = { hasReply: async () => false };

    const result = await runFollowUpEngine(
      { aiProvider: fakeAiProvider(JSON.stringify({ subject: 'Following up, Acme', body: 'Hi Jane, just circling back on Acme.' })), emailSender: sender, replyDetector, emailSignature: 'The Team' },
      upsertService,
      OUTREACH_CONFIG,
      NOW,
    );

    expect(result.followUpSentCount).toBe(1);
  });
});
