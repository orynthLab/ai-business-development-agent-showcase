import { describe, expect, it } from 'vitest';
import type { AiProviderClient } from '../ai/aiProvider';
import type { AppConfig } from '../config/schema';
import type { DecisionMakerSource } from '../decisionMakerDiscovery/types';
import type { EmailSender } from '../gmail/emailSender';
import type { ReplyDetector } from '../gmail/replyDetection';
import { FakeWorksheet } from '../googleSheets/testUtils';
import { GoogleSheetsUpsertService } from '../googleSheets/upsertService';
import type { SearchSource } from '../searchEngine/sources';
import type { TelegramNotifier } from '../telegram/telegramClient';
import type { HtmlFetcher } from '../websiteResearch/htmlFetcher';
import { runDailyPipeline } from './dailyPipeline';
import type { PipelineDependencies } from './dependencies';

const NOW = new Date(2026, 6, 14);

const HOMEPAGE_HTML = `<html><body>
  <h1>Acme Robotics</h1>
  <p>We build warehouse robots for mid-size logistics companies, replacing manual inventory tracking with automated systems.</p>
</body></html>`;

function buildFakeAiProvider(): AiProviderClient {
  return {
    async generate(prompt: string): Promise<string> {
      if (prompt.includes("researching a company's website")) {
        return JSON.stringify({
          businessSummary:
            '## What They Do\nBuilds warehouse robots.\n\n## Who They Serve\nLogistics companies.\n\n## Products & Services\n- Warehouse robots\n\n## Notable Signals\n- None found',
          detectedProblems: 'Manual inventory tracking.',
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
          evidence: ['Manual inventory tracking mentioned', 'No automation currently in place'],
        });
      }
      if (prompt.includes('writing ONE personalized cold outreach email')) {
        return JSON.stringify({
          subject: 'Quick idea for Acme Robotics',
          body: 'Hi Jane, I noticed Acme Robotics still tracks inventory manually. Would you be open to a quick call?',
          cta: 'Would you be open to a quick call?',
        });
      }
      throw new Error(`Unexpected prompt in pipeline test: ${prompt.slice(0, 120)}`);
    },
  };
}

function buildConfig(): AppConfig {
  return {
    ai: { provider: 'claude', anthropicApiKey: 'test-key', model: 'claude-sonnet-5', geminiModel: 'gemini-3.5-flash' },
    googleSheets: { sheetId: 'test-sheet', credentialsPath: './config/service-account.json' },
    gmail: { clientId: 'x', clientSecret: 'x', refreshToken: 'x', senderEmail: 'me@example.com', dryRun: true },
    telegram: { botToken: 'x', chatId: 'x' },
    discovery: {
      dailyLeadLimit: 10,
      targetCountries: ['United States'],
      companyTypes: ['SaaS'],
      industries: ['SaaS'],
      employeeRange: { min: 10, max: 200 },
      searchSources: ['Fake'],
      exclusions: [],
    },
    websiteResearch: { maxPages: 8, maxContentChars: 60_000 },
    decisionMaker: { sourcePriority: ['Company Website'], rolePriority: ['CEO'] },
    outreach: { dailyEmailLimit: 50, emailSignature: 'The Team', followUpDays: 30, maximumFollowUps: 2, businessServices: ['Workflow Automation'] },
    leadScoring: { threshold: 50, weights: null },
  };
}

function buildFakeDependencies(upsertService: GoogleSheetsUpsertService): PipelineDependencies {
  const searchSource: SearchSource = {
    name: 'Fake',
    discover: async () => [{ companyName: 'Acme Robotics', website: 'https://acme.com', country: 'United States', industry: 'SaaS', employeeRange: '11-50' }],
  };
  const fetchHtml: HtmlFetcher = { fetch: async () => HOMEPAGE_HTML };
  const dmdSource: DecisionMakerSource = {
    name: 'Company Website',
    find: async () => ({ name: 'Jane Smith', role: 'CEO', businessEmail: 'jane@acme.com', businessEmailSource: 'Team Page', linkedIn: '', confidence: 'High' }),
  };
  const emailSender: EmailSender = { send: async () => ({ messageId: 'msg-1', threadId: 'thread-1', dryRun: false }) };
  const replyDetector: ReplyDetector = { hasReply: async () => false };
  const telegramNotifier: TelegramNotifier = { sendMessage: async () => {} };

  return {
    upsertService,
    searchSources: [searchSource],
    fetchHtml,
    aiProvider: buildFakeAiProvider(),
    decisionMakerSources: [dmdSource],
    emailSender,
    replyDetector,
    telegramNotifier,
  };
}

describe('runDailyPipeline', () => {
  it('runs every stage in order against one company and sends the Telegram summary', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    const deps = buildFakeDependencies(upsertService);
    const config = buildConfig();

    const result = await runDailyPipeline(config, deps, NOW);

    expect(result.telegramSent).toBe(true);
    expect(result.runResults.discovery?.newQualifiedCount).toBe(1);
    expect(result.runResults.websiteResearch?.researchedCount).toBe(1);
    expect(result.runResults.businessAnalysis?.qualifiedCount).toBe(1);
    expect(result.runResults.decisionMakerDiscovery?.foundCount).toBe(1);
    expect(result.runResults.emailGeneration?.generatedCount).toBe(1);
    expect(result.runResults.gmailIntegration?.sentCount).toBe(1);

    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.status).toBe('Waiting Reply');
    expect(acme.emailCount).toBe(1);
  });

  it('reports (not throws) a Telegram failure while the rest of the pipeline still completes', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    const deps = buildFakeDependencies(upsertService);
    deps.telegramNotifier = {
      sendMessage: async () => {
        throw new Error('Telegram API unavailable');
      },
    };
    const config = buildConfig();

    const result = await runDailyPipeline(config, deps, NOW);

    expect(result.telegramSent).toBe(false);
    expect(result.telegramError).toBe('Telegram API unavailable');
    expect(result.runResults.gmailIntegration?.sentCount).toBe(1); // the actual workflow still ran fully
  });
});
