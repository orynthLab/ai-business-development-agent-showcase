import { describe, expect, it, vi } from 'vitest';
import type { AiProviderClient } from '../ai/aiProvider';
import type { AppConfig } from '../config/schema';
import type { EmailMessage, EmailSendResult, EmailSender } from '../gmail/emailSender';
import type { ReplyDetector } from '../gmail/replyDetection';
import { FakeWorksheet } from '../googleSheets/testUtils';
import { GoogleSheetsUpsertService } from '../googleSheets/upsertService';
import { runFollowUpEngine } from './followUpEngine';

const NOW = new Date(2026, 6, 13); // 2026-07-13
const CONFIG: Pick<AppConfig, 'outreach'> = {
  outreach: { dailyEmailLimit: 50, emailSignature: 'The Team', followUpDays: 30, maximumFollowUps: 2, businessServices: [] },
};

const VALID_FOLLOW_UP_RESPONSE = JSON.stringify({ subject: 'Following up, Acme', body: 'Hi Jane, just circling back on Acme.' });

class FakeAiProvider implements AiProviderClient {
  constructor(private readonly response: string | (() => string) = VALID_FOLLOW_UP_RESPONSE) {}
  async generate(): Promise<string> {
    return typeof this.response === 'function' ? this.response() : this.response;
  }
}

class ThrowingAiProvider implements AiProviderClient {
  async generate(): Promise<string> {
    throw new Error('AI provider unavailable');
  }
}

class FakeEmailSender implements EmailSender {
  public readonly sent: EmailMessage[] = [];
  constructor(private readonly result: EmailSendResult | (() => EmailSendResult) = { messageId: 'msg-2', threadId: 'thread-1', dryRun: false }) {}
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

class FakeReplyDetector implements ReplyDetector {
  constructor(private readonly reply: boolean | (() => boolean) = false) {}
  async hasReply(): Promise<boolean> {
    return typeof this.reply === 'function' ? this.reply() : this.reply;
  }
}

class FailingReplyDetector implements ReplyDetector {
  async hasReply(): Promise<boolean> {
    throw new Error('Gmail API unavailable');
  }
}

function deps(overrides: Partial<{ aiProvider: AiProviderClient; emailSender: EmailSender; replyDetector: ReplyDetector }> = {}) {
  return {
    aiProvider: new FakeAiProvider(),
    emailSender: new FakeEmailSender(),
    replyDetector: new FakeReplyDetector(false),
    emailSignature: 'The Team',
    ...overrides,
  };
}

async function seedActiveCompany(upsertService: GoogleSheetsUpsertService, overrides: Record<string, unknown> = {}) {
  await upsertService.upsert(
    { companyName: 'Acme', website: 'https://acme.com', country: 'USA' },
    {
      status: 'Waiting Reply',
      emailStatus: 'Sent',
      emailCount: 1,
      bestMatchingService: 'Website Modernization',
      businessEmail: 'jane@acme.com',
      emailSubject: 'Quick idea for Acme',
      emailBody: 'Hi Jane, a fairly long note about Acme and Website Modernization with plenty of detail in it.',
      gmailMessageId: 'msg-1',
      gmailThreadId: 'thread-1',
      firstContactDate: '2026-06-13',
      lastContactDate: '2026-06-13',
      nextFollowUpDate: '2026-07-13', // due today
      ...overrides,
    },
    new Date(2026, 5, 13),
  );
}

describe('runFollowUpEngine', () => {
  it('detects a reply, marks Replied, and stops all future outreach', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedActiveCompany(upsertService);

    const result = await runFollowUpEngine(deps({ replyDetector: new FakeReplyDetector(true) }), upsertService, CONFIG, NOW);

    expect(result.repliedCount).toBe(1);
    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.status).toBe('Replied');
    expect(acme.emailStatus).toBe('Replied');
    expect(acme.nextFollowUpDate).toBeNull();
    expect(acme.aiNotes).toContain('Reply detected');
  });

  it('skips the reply check when there is no Gmail Thread ID (a prior DRY_RUN send)', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedActiveCompany(upsertService, { gmailThreadId: '' });
    const replyDetector: ReplyDetector = { hasReply: vi.fn().mockResolvedValue(true) };

    await runFollowUpEngine(deps({ replyDetector }), upsertService, CONFIG, NOW);

    expect(replyDetector.hasReply).not.toHaveBeenCalled();
  });

  it('respects Manual Action — Do Not Contact is never sent a follow-up', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedActiveCompany(upsertService, { manualAction: 'Do Not Contact' });
    const sender = new FakeEmailSender();

    const result = await runFollowUpEngine(deps({ emailSender: sender }), upsertService, CONFIG, NOW);

    expect(result.skippedCount).toBe(1);
    expect(sender.sent).toHaveLength(0);
    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.status).toBe('Waiting Reply'); // untouched
  });

  it('skips a company whose Next Follow-up Date is not yet due', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedActiveCompany(upsertService, { nextFollowUpDate: '2026-07-20' });
    const sender = new FakeEmailSender();

    const result = await runFollowUpEngine(deps({ emailSender: sender }), upsertService, CONFIG, NOW);

    expect(result.skippedCount).toBe(1);
    expect(sender.sent).toHaveLength(0);
  });

  it('defensively closes a company already at or over the 3-email cap', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedActiveCompany(upsertService, { emailCount: 3 });
    const sender = new FakeEmailSender();

    const result = await runFollowUpEngine(deps({ emailSender: sender }), upsertService, CONFIG, NOW);

    expect(result.closedCount).toBe(1);
    expect(sender.sent).toHaveLength(0);
    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.status).toBe('Closed');
  });

  it('generates, validates, and sends a due follow-up — Follow-up Sent, Email Count incremented', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedActiveCompany(upsertService);

    const result = await runFollowUpEngine(deps(), upsertService, CONFIG, NOW);

    expect(result.followUpSentCount).toBe(1);
    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.status).toBe('Follow-up Sent');
    expect(acme.emailStatus).toBe('Sent');
    expect(acme.emailCount).toBe(2);
    expect(acme.emailSubject).toBe('Following up, Acme');
    expect(acme.gmailMessageId).toBe('msg-2');
    expect(acme.lastContactDate).toBe('2026-07-13');
    expect(acme.nextFollowUpDate).toBe('2026-08-12');
    expect(acme.aiNotes).toContain('Follow-up #1 sent');
  });

  it('closes the company when the successful follow-up send reaches the 3-email cap', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedActiveCompany(upsertService, { emailCount: 2, status: 'Follow-up Sent' });

    const result = await runFollowUpEngine(deps(), upsertService, CONFIG, NOW);

    expect(result.closedCount).toBe(1);
    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.status).toBe('Closed');
    expect(acme.emailCount).toBe(3);
    expect(acme.nextFollowUpDate).toBeNull();
    expect(acme.aiNotes).toContain('Maximum of 3 emails reached');
  });

  it('marks Needs Review on a malformed AI response, without changing Status (must stay reply-checkable)', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedActiveCompany(upsertService);

    const result = await runFollowUpEngine(deps({ aiProvider: new FakeAiProvider('not json') }), upsertService, CONFIG, NOW);

    expect(result.needsReviewCount).toBe(1);
    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.status).toBe('Waiting Reply'); // unchanged, unlike Business Analysis/Email Generation
    expect(acme.emailStatus).toBe('Needs Review');
    expect(acme.emailCount).toBe(1);
  });

  it('marks Needs Review, without changing Status, when the AI provider throws', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedActiveCompany(upsertService);

    const result = await runFollowUpEngine(deps({ aiProvider: new ThrowingAiProvider() }), upsertService, CONFIG, NOW);

    expect(result.needsReviewCount).toBe(1);
    expect(result.errors).toEqual([{ rootDomain: 'acme.com', message: 'AI provider unavailable' }]);
    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.status).toBe('Waiting Reply');
  });

  it('marks Failed and leaves the company retry-eligible when the send throws (Decision 9)', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedActiveCompany(upsertService);

    const result = await runFollowUpEngine(deps({ emailSender: new FailingEmailSender() }), upsertService, CONFIG, NOW);

    expect(result.failedCount).toBe(1);
    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.emailStatus).toBe('Failed');
    expect(acme.emailCount).toBe(1); // never incremented on failure
    expect(acme.status).toBe('Waiting Reply'); // unchanged — stays retry-eligible
  });

  it('logs a reply-check failure and skips the company for this run without changing the CRM', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedActiveCompany(upsertService);
    const sender = new FakeEmailSender();

    const result = await runFollowUpEngine(deps({ replyDetector: new FailingReplyDetector(), emailSender: sender }), upsertService, CONFIG, NOW);

    expect(result.errors).toEqual([{ rootDomain: 'acme.com', message: 'Gmail API unavailable' }]);
    expect(sender.sent).toHaveLength(0);
    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.status).toBe('Waiting Reply');
  });

  it('processes companies sequentially, one at a time, in order', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedActiveCompany(upsertService);
    await upsertService.upsert(
      { companyName: 'Globex', website: 'https://globex.com', country: 'USA' },
      {
        status: 'Waiting Reply',
        emailStatus: 'Sent',
        emailCount: 1,
        bestMatchingService: 'AI Automation',
        businessEmail: 'sam@globex.com',
        emailSubject: 'Quick idea for Globex',
        emailBody: 'Hi Sam, a fairly long note about Globex and AI Automation with plenty of detail in it.',
        gmailThreadId: 'thread-2',
        nextFollowUpDate: '2026-07-13',
      },
      new Date(2026, 5, 13),
    );

    const sendOrder: string[] = [];
    const sender: EmailSender = {
      send: vi.fn(async (message) => {
        sendOrder.push(message.to);
        return { messageId: `msg-${sendOrder.length}`, threadId: `thread-${sendOrder.length}`, dryRun: false };
      }),
    };
    const aiProvider: AiProviderClient = {
      generate: vi.fn(async (prompt: string) => {
        const companyName = /Company: (.+)/.exec(prompt)?.[1] ?? '';
        return JSON.stringify({ subject: `Following up, ${companyName}`, body: `Just circling back on ${companyName}.` });
      }),
    };

    const result = await runFollowUpEngine(deps({ emailSender: sender, aiProvider }), upsertService, CONFIG, NOW);

    expect(result.followUpSentCount).toBe(2);
    expect(sendOrder).toEqual(['jane@acme.com', 'sam@globex.com']);
  });

  it('stops at dailyEmailLimit, leaving remaining companies untouched for the next run (Phase 12)', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await seedActiveCompany(upsertService);
    await upsertService.upsert(
      { companyName: 'Globex', website: 'https://globex.com', country: 'USA' },
      {
        status: 'Waiting Reply',
        emailStatus: 'Sent',
        emailCount: 1,
        bestMatchingService: 'AI Automation',
        businessEmail: 'sam@globex.com',
        emailSubject: 'Quick idea for Globex',
        emailBody: 'Hi Sam, a fairly long note about Globex and AI Automation with plenty of detail in it.',
        gmailThreadId: 'thread-2',
        nextFollowUpDate: '2026-07-13',
      },
      new Date(2026, 5, 13),
    );
    const limitedConfig: Pick<AppConfig, 'outreach'> = { outreach: { ...CONFIG.outreach, dailyEmailLimit: 1 } };

    const result = await runFollowUpEngine(deps(), upsertService, limitedConfig, NOW);

    expect(result.followUpSentCount).toBe(1);
    const globex = (await upsertService.findByRootDomain('globex.com'))!.record;
    expect(globex.emailCount).toBe(1); // untouched — left for the next run
  });
});
