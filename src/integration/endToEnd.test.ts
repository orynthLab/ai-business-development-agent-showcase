// Phase 11 (Final Testing): a true end-to-end integration test chaining
// every orchestrator in pipeline order against one shared CRM (an
// in-memory FakeWorksheet), proving the CompanyRecord evolves correctly
// across module boundaries. Each module already has its own unit tests
// for internal correctness (prompt validation, edge cases, etc.) — this
// test's only job is to verify the *handoffs* between modules.

import { describe, expect, it } from 'vitest';
import type { AiProviderClient } from '../ai/aiProvider';
import type { AppConfig } from '../config/schema';
import type { DiscoveryConfig } from '../config/schema';
import { addDays } from '../core/date';
import { runBusinessAnalysis } from '../businessAnalysis/businessAnalysisEngine';
import type { DecisionMakerSource } from '../decisionMakerDiscovery/types';
import { runDecisionMakerDiscovery } from '../decisionMakerDiscovery/decisionMakerDiscoveryEngine';
import { runEmailGeneration } from '../emailGeneration/emailGenerationEngine';
import type { EmailSender } from '../gmail/emailSender';
import { runGmailIntegration } from '../gmail/gmailIntegrationEngine';
import type { ReplyDetector } from '../gmail/replyDetection';
import { runFollowUpEngine } from '../followUp/followUpEngine';
import { FakeWorksheet } from '../googleSheets/testUtils';
import { GoogleSheetsUpsertService } from '../googleSheets/upsertService';
import type { SearchSource } from '../searchEngine/sources';
import { runDiscovery } from '../searchEngine/searchEngine';
import type { TelegramNotifier } from '../telegram/telegramClient';
import { runDailySummaryNotification } from '../telegram/telegramNotificationEngine';
import { runWebsiteResearch } from '../websiteResearch/websiteResearchEngine';
import type { HtmlFetcher } from '../websiteResearch/htmlFetcher';

const DISCOVERY_DAY = new Date(2026, 6, 14);

const DISCOVERY_CONFIG: DiscoveryConfig = {
  dailyLeadLimit: 10,
  targetCountries: ['United States'],
  companyTypes: ['SaaS'],
  industries: ['SaaS'],
  employeeRange: { min: 10, max: 200 },
  searchSources: ['Fake'],
  exclusions: [],
};

const OUTREACH_CONFIG: Pick<AppConfig, 'outreach'> = {
  outreach: { dailyEmailLimit: 50, emailSignature: 'The Team', followUpDays: 30, maximumFollowUps: 2, businessServices: ['Workflow Automation'] },
};

const HOMEPAGE_HTML = `<html><body>
  <h1>Acme Robotics</h1>
  <p>We build warehouse robots for mid-size logistics companies, replacing manual inventory tracking with automated systems.</p>
</body></html>`;

/** A single fake AI provider whose response depends on which prompt it receives — mirrors how one AiProviderClient serves every module in the real pipeline. */
function buildFakeAiProvider(): AiProviderClient {
  return {
    async generate(prompt: string): Promise<string> {
      if (prompt.includes("researching a company's website")) {
        return JSON.stringify({
          businessSummary:
            '## What They Do\nBuilds warehouse robots for logistics companies.\n\n## Who They Serve\nMid-size logistics companies.\n\n## Products & Services\n- Warehouse robots\n\n## Notable Signals\n- None found',
          detectedProblems: 'Manual inventory tracking, no automation.',
          websiteQualitySignal: 'Modern',
        });
      }
      if (prompt.includes('deciding whether a company is a genuine opportunity')) {
        return JSON.stringify({
          qualified: true,
          bestMatchingService: 'Workflow Automation',
          primaryContactAngle: 'Workflow Optimization',
          opportunityReason: 'Manual inventory tracking is a clear automation opportunity.',
          confidence: 'High',
          evidence: ['Manual inventory tracking mentioned in Detected Problems', 'No automation currently in place'],
        });
      }
      if (prompt.includes('writing ONE personalized cold outreach email')) {
        return JSON.stringify({
          subject: 'Quick idea for Acme Robotics',
          body: 'Hi Jane, I noticed Acme Robotics still tracks inventory manually. We help logistics companies automate exactly that. Would you be open to a quick call?',
          cta: 'Would you be open to a quick call?',
        });
      }
      if (prompt.includes('writing a brief, polite follow-up email')) {
        return JSON.stringify({ subject: 'Following up, Acme Robotics', body: 'Hi Jane, just circling back on Acme Robotics.' });
      }
      throw new Error(`Unexpected prompt in end-to-end test: ${prompt.slice(0, 120)}`);
    },
  };
}

describe('end-to-end pipeline: Discovery -> Website Research -> Business Analysis -> Decision Maker Discovery -> Email Generation -> Gmail Integration -> Follow-up -> Telegram Summary', () => {
  it('carries one company through every stage, updating the CRM correctly at each handoff', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    const aiProvider = buildFakeAiProvider();

    // 1. Discovery
    const searchSource: SearchSource = {
      name: 'Fake',
      discover: async () => [{ companyName: 'Acme Robotics', website: 'https://acme.com', country: 'United States', industry: 'SaaS', employeeRange: '11-50' }],
    };
    const discoveryResult = await runDiscovery([searchSource], upsertService, DISCOVERY_CONFIG, DISCOVERY_DAY);
    expect(discoveryResult.newQualifiedCount).toBe(1);
    expect((await upsertService.findByRootDomain('acme.com'))!.record.status).toBe('New');

    // 2. Website Research
    const fetchHtml: HtmlFetcher = { fetch: async () => HOMEPAGE_HTML };
    const websiteResult = await runWebsiteResearch({ fetchHtml, aiProvider }, upsertService, DISCOVERY_DAY);
    expect(websiteResult.researchedCount).toBe(1);
    let record = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(record.businessSummary).toContain('## What They Do');
    expect(record.status).toBe('New'); // Website Research never changes Status

    // 3. Business Analysis
    const businessAnalysisResult = await runBusinessAnalysis({ aiProvider, businessServices: ['Workflow Automation'] }, upsertService, DISCOVERY_DAY);
    expect(businessAnalysisResult.qualifiedCount).toBe(1);
    record = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(record.status).toBe('Qualified');
    expect(record.bestMatchingService).toBe('Workflow Automation');

    // 4. Decision Maker Discovery
    const dmdSource: DecisionMakerSource = {
      name: 'Company Website',
      find: async () => ({ name: 'Jane Smith', role: 'CEO', businessEmail: 'jane@acme.com', businessEmailSource: 'Team Page', linkedIn: '', confidence: 'High' }),
    };
    const dmdResult = await runDecisionMakerDiscovery({ sources: [dmdSource] }, upsertService, DISCOVERY_DAY);
    expect(dmdResult.foundCount).toBe(1);
    record = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(record.businessEmail).toBe('jane@acme.com');
    expect(record.decisionMaker).toBe('Jane Smith');

    // 5. Email Generation
    const emailGenResult = await runEmailGeneration({ aiProvider, emailSignature: 'The Team' }, upsertService, DISCOVERY_DAY);
    expect(emailGenResult.generatedCount).toBe(1);
    record = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(record.emailStatus).toBe('Generated');
    expect(record.emailSubject).toBe('Quick idea for Acme Robotics');

    // 6. Gmail Integration
    const emailSender: EmailSender = { send: async () => ({ messageId: 'msg-1', threadId: 'thread-1', dryRun: false }) };
    const gmailResult = await runGmailIntegration({ emailSender }, upsertService, OUTREACH_CONFIG, DISCOVERY_DAY);
    expect(gmailResult.sentCount).toBe(1);
    record = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(record.status).toBe('Waiting Reply');
    expect(record.emailCount).toBe(1);
    expect(record.gmailMessageId).toBe('msg-1');
    expect(record.gmailThreadId).toBe('thread-1');

    // 7. Follow-up Engine, one cycle past the due date, no reply
    const followUpDay = addDays(DISCOVERY_DAY, 31);
    const replyDetector: ReplyDetector = { hasReply: async () => false };
    const followUpResult = await runFollowUpEngine({ aiProvider, emailSender, replyDetector, emailSignature: 'The Team' }, upsertService, OUTREACH_CONFIG, followUpDay);
    expect(followUpResult.followUpSentCount).toBe(1);
    record = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(record.status).toBe('Follow-up Sent');
    expect(record.emailCount).toBe(2);

    // 8. Telegram Summary — combining this run's results with a live CRM snapshot
    const telegramNotifier: TelegramNotifier = { sendMessage: async () => {} };
    const summaryResult = await runDailySummaryNotification(
      { telegramNotifier },
      upsertService,
      {
        discovery: discoveryResult,
        websiteResearch: websiteResult,
        businessAnalysis: businessAnalysisResult,
        decisionMakerDiscovery: dmdResult,
        emailGeneration: emailGenResult,
        gmailIntegration: gmailResult,
        followUp: followUpResult,
      },
      followUpDay,
    );
    expect(summaryResult.sent).toBe(true);
    expect(summaryResult.message).toContain('Business analysis: 1 qualified');
    expect(summaryResult.message).toContain('Emails sent: 1');
    expect(summaryResult.message).toContain('Follow-ups sent: 1');
  });

  it('never fabricates data: a company missing a business email is correctly skipped by Email Generation, not sent to', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    const aiProvider = buildFakeAiProvider();

    await upsertService.upsert(
      { companyName: 'Globex', website: 'https://globex.com', country: 'United States' },
      { status: 'Qualified', businessSummary: '## What They Do\nX\n\n## Who They Serve\nY\n\n## Products & Services\n- Z\n\n## Notable Signals\n- None found', bestMatchingService: 'Workflow Automation', opportunityReason: 'Fit.' },
      DISCOVERY_DAY,
    );
    // No Decision Maker Discovery run for this company — businessEmail stays '' on purpose.

    const emailGenResult = await runEmailGeneration({ aiProvider, emailSignature: 'The Team' }, upsertService, DISCOVERY_DAY);
    expect(emailGenResult.skippedCount).toBe(1);
    expect(emailGenResult.generatedCount).toBe(0);

    const record = (await upsertService.findByRootDomain('globex.com'))!.record;
    expect(record.emailStatus).toBe('Pending'); // untouched — held for a later run, not an error
    expect(record.businessEmail).toBe('');
  });
});
