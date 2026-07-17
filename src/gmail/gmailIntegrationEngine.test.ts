import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../config/schema';
import { FakeWorksheet } from '../googleSheets/testUtils';
import { GoogleSheetsUpsertService } from '../googleSheets/upsertService';
import type { EmailMessage, EmailSendResult, EmailSender } from './emailSender';
import { runGmailIntegration, sendEmailForCompany } from './gmailIntegrationEngine';

const NOW = new Date(2026, 6, 13);
const CONFIG: Pick<AppConfig, 'outreach'> = {
  outreach: { dailyEmailLimit: 50, emailSignature: 'The Team', followUpDays: 30, maximumFollowUps: 2, businessServices: [] },
};

class FakeEmailSender implements EmailSender {
  public readonly sent: EmailMessage[] = [];
  constructor(private readonly result: EmailSendResult | (() => EmailSendResult) = { messageId: 'msg-1', threadId: 'thread-1', dryRun: false }) {}
  async send(message: EmailMessage): Promise<EmailSendResult> {
    this.sent.push(message);
    return typeof this.result === 'function' ? this.result() : this.result;
  }
}

class FailingEmailSender implements EmailSender {
  async send(): Promise<EmailSendResult> {
    throw new Error('Gmail API unavailable');
  }
}

async function seedGeneratedCompany(upsertService: GoogleSheetsUpsertService, overrides: Record<string, unknown> = {}) {
  await upsertService.upsert(
    { companyName: 'Acme', website: 'https://acme.com', country: 'USA' },
    {
      status: 'Qualified',
      emailStatus: 'Generated',
      bestMatchingService: 'Website Modernization',
      businessEmail: 'jane@acme.com',
      emailSubject: 'Quick idea for Acme',
      emailBody: 'Hi Jane, a note about Acme and Website Modernization.',
      ...overrides,
    },
    NOW,
  );
}

describe('sendEmailForCompany', () => {
  it('sends when validation passes', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedGeneratedCompany(upsertService);
    const record = (await upsertService.findByRootDomain('acme.com'))!.record;

    const outcome = await sendEmailForCompany(record, { emailSender: new FakeEmailSender({ messageId: 'msg-42', threadId: 'thread-42', dryRun: false }) });

    expect(outcome).toEqual({ kind: 'sent', messageId: 'msg-42', threadId: 'thread-42', dryRun: false });
  });

  it('returns needs-review without attempting a send when validation fails', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedGeneratedCompany(upsertService, { businessEmail: 'not-an-email' });
    const record = (await upsertService.findByRootDomain('acme.com'))!.record;
    const sender = new FakeEmailSender();

    const outcome = await sendEmailForCompany(record, { emailSender: sender });

    expect(outcome.kind).toBe('needs-review');
    expect(sender.sent).toHaveLength(0);
  });

  it('returns failed when the email sender throws', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedGeneratedCompany(upsertService);
    const record = (await upsertService.findByRootDomain('acme.com'))!.record;

    const outcome = await sendEmailForCompany(record, { emailSender: new FailingEmailSender() });

    expect(outcome).toEqual({ kind: 'failed', message: 'Gmail API unavailable' });
  });
});

describe('runGmailIntegration', () => {
  it('sends sequentially and updates the CRM on success, storing the Gmail Message ID', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedGeneratedCompany(upsertService);
    const sender = new FakeEmailSender({ messageId: 'msg-99', threadId: 'thread-99', dryRun: false });

    const result = await runGmailIntegration({ emailSender: sender }, upsertService, CONFIG, NOW);

    expect(result).toEqual({ sentCount: 1, needsReviewCount: 0, failedCount: 0, manualActionSkippedCount: 0, totalPending: 1, errors: [] });
    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.status).toBe('Waiting Reply');
    expect(acme.emailStatus).toBe('Sent');
    expect(acme.emailCount).toBe(1);
    expect(acme.gmailMessageId).toBe('msg-99');
    expect(acme.gmailThreadId).toBe('thread-99');
    expect(acme.firstContactDate).toBe('2026-07-13');
    expect(acme.lastContactDate).toBe('2026-07-13');
    expect(acme.nextFollowUpDate).toBe('2026-08-12');
    expect(acme.aiNotes).toContain('Email sent');
    expect(acme.aiNotes).toContain('msg-99');
    expect(acme.aiNotes).toContain('thread-99');
  });

  it('does not send in parallel — sends one company at a time in order', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedGeneratedCompany(upsertService);
    await upsertService.upsert(
      { companyName: 'Globex', website: 'https://globex.com', country: 'USA' },
      {
        status: 'Qualified',
        emailStatus: 'Generated',
        bestMatchingService: 'AI Automation',
        businessEmail: 'sam@globex.com',
        emailSubject: 'Quick idea for Globex',
        emailBody: 'Hi Sam, a note about Globex and AI Automation.',
      },
      NOW,
    );

    const sendOrder: string[] = [];
    const sender: EmailSender = {
      send: vi.fn(async (message) => {
        sendOrder.push(message.to);
        return { messageId: `msg-${sendOrder.length}`, threadId: `thread-${sendOrder.length}`, dryRun: false };
      }),
    };

    const result = await runGmailIntegration({ emailSender: sender }, upsertService, CONFIG, NOW);

    expect(result.sentCount).toBe(2);
    expect(sendOrder).toEqual(['jane@acme.com', 'sam@globex.com']);
  });

  it('stops at dailyEmailLimit, leaving remaining candidates untouched for the next run (Phase 12)', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedGeneratedCompany(upsertService);
    await upsertService.upsert(
      { companyName: 'Globex', website: 'https://globex.com', country: 'USA' },
      {
        status: 'Qualified',
        emailStatus: 'Generated',
        bestMatchingService: 'AI Automation',
        businessEmail: 'sam@globex.com',
        emailSubject: 'Quick idea for Globex',
        emailBody: 'Hi Sam, a note about Globex and AI Automation.',
      },
      NOW,
    );
    const limitedConfig: Pick<AppConfig, 'outreach'> = { outreach: { ...CONFIG.outreach, dailyEmailLimit: 1 } };
    const sender = new FakeEmailSender({ messageId: 'msg-1', threadId: 'thread-1', dryRun: false });

    const result = await runGmailIntegration({ emailSender: sender }, upsertService, limitedConfig, NOW);

    expect(result.sentCount).toBe(1);
    const globex = (await upsertService.findByRootDomain('globex.com'))!.record;
    expect(globex.emailStatus).toBe('Generated'); // never attempted — left for the next run
    expect(globex.gmailMessageId).toBe('');
  });

  it('marks the company Needs Review on validation failure, without touching Email Count', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedGeneratedCompany(upsertService, { businessEmail: 'not-an-email' });
    const sender = new FakeEmailSender();

    const result = await runGmailIntegration({ emailSender: sender }, upsertService, CONFIG, NOW);

    expect(result.needsReviewCount).toBe(1);
    expect(sender.sent).toHaveLength(0);
    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.status).toBe('Needs Review');
    expect(acme.emailStatus).toBe('Needs Review');
    expect(acme.emailCount).toBe(0);
  });

  it('marks the company Failed and leaves it retry-eligible when the send throws (Decision 9)', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedGeneratedCompany(upsertService);

    const result = await runGmailIntegration({ emailSender: new FailingEmailSender() }, upsertService, CONFIG, NOW);

    expect(result.failedCount).toBe(1);
    expect(result.errors).toEqual([{ rootDomain: 'acme.com', message: 'Gmail API unavailable' }]);
    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.emailStatus).toBe('Failed');
    expect(acme.emailCount).toBe(0); // never incremented on failure
    expect(acme.status).toBe('Qualified'); // unchanged — stays retry-eligible
    expect(acme.gmailMessageId).toBe('');
  });

  it('retries a previously Failed company on the next run', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedGeneratedCompany(upsertService, { emailStatus: 'Failed' });

    const result = await runGmailIntegration(
      { emailSender: new FakeEmailSender({ messageId: 'msg-1', threadId: 'thread-1', dryRun: false }) },
      upsertService,
      CONFIG,
      NOW,
    );

    expect(result.totalPending).toBe(1);
    expect(result.sentCount).toBe(1);
  });

  it('does not resend a company that already has Email Count > 0', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedGeneratedCompany(upsertService, { emailCount: 1, emailStatus: 'Sent' });
    const sender = new FakeEmailSender();

    const result = await runGmailIntegration({ emailSender: sender }, upsertService, CONFIG, NOW);

    expect(result.totalPending).toBe(0);
    expect(sender.sent).toHaveLength(0);
  });

  it('substitutes a dry-run sender transparently — CRM still updates but no message id is fabricated', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedGeneratedCompany(upsertService);

    const result = await runGmailIntegration(
      { emailSender: new FakeEmailSender({ messageId: '', threadId: '', dryRun: true }) },
      upsertService,
      CONFIG,
      NOW,
    );

    expect(result.sentCount).toBe(1);
    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.emailStatus).toBe('Sent');
    expect(acme.gmailMessageId).toBe('');
    expect(acme.gmailThreadId).toBe('');
    expect(acme.aiNotes).toContain('[DRY RUN]');
    expect(acme.aiNotes).toContain('No email was actually sent');
  });
});
