import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppConfig } from './config/schema';
import { FakeWorksheet } from './googleSheets/testUtils';
import { GoogleSheetsUpsertService } from './googleSheets/upsertService';
import type { PipelineDependencies } from './pipeline/dependencies';
import { createServer } from './server';

// Phase 1 has no real config-dependent behavior yet, so an empty stub is enough.
const fakeConfig = {} as AppConfig;

function buildFakeDependencies(): PipelineDependencies {
  const upsertService = new GoogleSheetsUpsertService(new FakeWorksheet());
  return {
    upsertService,
    searchSources: [],
    fetchHtml: { fetch: async () => null },
    aiProvider: { generate: async () => '' },
    decisionMakerSources: [],
    emailSender: { send: async () => ({ messageId: 'msg-1', threadId: 'thread-1', dryRun: false }) },
    replyDetector: { hasReply: async () => false },
    telegramNotifier: { sendMessage: async () => {} },
  };
}

describe('createServer', () => {
  let server: ReturnType<typeof createServer>;
  let baseUrl: string;

  beforeEach(async () => {
    server = createServer(fakeConfig);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('responds to GET /health with 200 and status ok', async () => {
    const response = await fetch(`${baseUrl}/health`);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({ status: 'ok' });
  });

  it('responds with 404 for unknown routes', async () => {
    const response = await fetch(`${baseUrl}/unknown`);
    expect(response.status).toBe(404);
  });
});

describe('createServer — POST /run-pipeline (Phase 12 composition root)', () => {
  const pipelineConfig: AppConfig = {
    ai: { provider: 'claude', anthropicApiKey: 'test-key', model: 'claude-sonnet-5', geminiModel: 'gemini-3.5-flash' },
    googleSheets: { sheetId: 'test-sheet', credentialsPath: './config/service-account.json' },
    gmail: { clientId: 'x', clientSecret: 'x', refreshToken: 'x', senderEmail: 'me@example.com', dryRun: true },
    telegram: { botToken: 'x', chatId: 'x' },
    discovery: { dailyLeadLimit: 10, targetCountries: ['United States'], companyTypes: ['SaaS'], industries: ['SaaS'], employeeRange: { min: 10, max: 200 }, searchSources: [], exclusions: [] },
    websiteResearch: { maxPages: 8, maxContentChars: 60_000 },
    decisionMaker: { sourcePriority: [], rolePriority: [] },
    outreach: { dailyEmailLimit: 50, emailSignature: 'The Team', followUpDays: 30, maximumFollowUps: 2, businessServices: [] },
    leadScoring: { threshold: 50, weights: null },
  };

  let server: ReturnType<typeof createServer>;
  let baseUrl: string;

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('runs the full pipeline against injected fake dependencies and returns its result as JSON', async () => {
    server = createServer(pipelineConfig, { buildDependencies: async () => buildFakeDependencies() });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as AddressInfo;

    const response = await fetch(`http://127.0.0.1:${port}/run-pipeline`, { method: 'POST' });
    const body = (await response.json()) as { telegramSent: boolean; runResults: { discovery: { newQualifiedCount: number } } };

    expect(response.status).toBe(200);
    expect(body.telegramSent).toBe(true);
    expect(body.runResults.discovery.newQualifiedCount).toBe(0); // no companies — empty FakeWorksheet, no search sources
  });

  it('returns a 500 with a clear message when dependency wiring fails, instead of crashing the process', async () => {
    server = createServer(pipelineConfig, {
      buildDependencies: async () => {
        throw new Error('Could not connect to Google Sheets');
      },
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as AddressInfo;

    const response = await fetch(`http://127.0.0.1:${port}/run-pipeline`, { method: 'POST' });
    const body = (await response.json()) as { message: string };

    expect(response.status).toBe(500);
    expect(body.message).toBe('Could not connect to Google Sheets');
  });
});

describe('createServer — GET /api/stats and GET /api/companies (demo dashboard)', () => {
  const pipelineConfig = {} as AppConfig;
  let server: ReturnType<typeof createServer>;
  let baseUrl: string;

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('GET /api/stats returns total and per-status counts from the CRM', async () => {
    const upsertService = new GoogleSheetsUpsertService(new FakeWorksheet());
    await upsertService.upsert({ companyName: 'Acme', website: 'https://acme.com', country: 'USA' }, {});
    await upsertService.upsert({ companyName: 'Globex', website: 'https://globex.com', country: 'USA' }, { status: 'Qualified' });

    server = createServer(pipelineConfig, { buildDependencies: async () => ({ ...buildFakeDependencies(), upsertService }) });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as AddressInfo;

    const response = await fetch(`http://127.0.0.1:${port}/api/stats`);
    const body = (await response.json()) as { total: number; byStatus: Record<string, number> };

    expect(response.status).toBe(200);
    expect(body.total).toBe(2);
    expect(body.byStatus.New).toBe(1);
    expect(body.byStatus.Qualified).toBe(1);
  });

  it('GET /api/companies returns a simplified list of every company', async () => {
    const upsertService = new GoogleSheetsUpsertService(new FakeWorksheet());
    await upsertService.upsert(
      { companyName: 'Acme', website: 'https://acme.com', country: 'USA', industry: 'SaaS' },
      { status: 'Qualified', bestMatchingService: 'Workflow Automation', decisionMaker: 'Jane Smith', businessEmail: 'jane@acme.com' },
    );

    server = createServer(pipelineConfig, { buildDependencies: async () => ({ ...buildFakeDependencies(), upsertService }) });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as AddressInfo;

    const response = await fetch(`http://127.0.0.1:${port}/api/companies`);
    const body = (await response.json()) as Array<Record<string, unknown>>;

    expect(response.status).toBe(200);
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({
      companyName: 'Acme',
      website: 'https://acme.com',
      status: 'Qualified',
      bestMatchingService: 'Workflow Automation',
      decisionMaker: 'Jane Smith',
      businessEmail: 'jane@acme.com',
    });
  });

  it('GET /dashboard serves the dashboard HTML page', async () => {
    server = createServer(pipelineConfig, { buildDependencies: async () => buildFakeDependencies() });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as AddressInfo;

    const response = await fetch(`http://127.0.0.1:${port}/dashboard`);
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(html).toContain('AI Business Development Agent');
  });
});
