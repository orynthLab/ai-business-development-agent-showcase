import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ConfigError } from '../core/errors';
import { loadConfig } from './index';

const REQUIRED_ENV: Record<string, string> = {
  ANTHROPIC_API_KEY: 'test-anthropic-key',
  GOOGLE_SHEET_ID: 'test-sheet-id',
  GOOGLE_SHEETS_CREDENTIALS_PATH: './config/service-account.json',
  GMAIL_CLIENT_ID: 'test-client-id',
  GMAIL_CLIENT_SECRET: 'test-client-secret',
  GMAIL_REFRESH_TOKEN: 'test-refresh-token',
  GMAIL_SENDER_EMAIL: 'me@example.com',
  TELEGRAM_BOT_TOKEN: 'test-bot-token',
  TELEGRAM_CHAT_ID: 'test-chat-id',
  EMAIL_SIGNATURE: 'Test Signature',
  DAILY_EMAIL_LIMIT: '10',
};

function setRequiredEnv() {
  for (const [key, value] of Object.entries(REQUIRED_ENV)) {
    process.env[key] = value;
  }
}

function clearEnv() {
  for (const key of Object.keys(REQUIRED_ENV)) {
    delete process.env[key];
  }
  delete process.env.AI_PROVIDER;
  delete process.env.DAILY_LEAD_LIMIT;
  delete process.env.FOLLOW_UP_DAYS;
  delete process.env.MAXIMUM_FOLLOW_UPS;
  delete process.env.LEAD_SCORE_THRESHOLD;
  delete process.env.WEBSITE_RESEARCH_MAX_PAGES;
  delete process.env.WEBSITE_RESEARCH_MAX_CONTENT_CHARS;
  delete process.env.DRY_RUN;
  delete process.env.ANTHROPIC_MODEL;
  delete process.env.GEMINI_MODEL;
}

describe('loadConfig', () => {
  beforeEach(clearEnv);
  afterEach(clearEnv);

  it('throws a ConfigError naming the specific missing variable', () => {
    setRequiredEnv();
    delete process.env.GOOGLE_SHEET_ID;

    expect(() => loadConfig()).toThrow(ConfigError);
    expect(() => loadConfig()).toThrow(/GOOGLE_SHEET_ID/);
  });

  // Phase 11 (Final Testing): every required env var, not just one example,
  // must fail clearly and by name — this is what "startup fails fast with
  // a specific, actionable error message" (README) actually promises.
  it.each(Object.keys(REQUIRED_ENV))('fails clearly and by name when %s is missing', (missingVar) => {
    setRequiredEnv();
    delete process.env[missingVar];

    expect(() => loadConfig()).toThrow(ConfigError);
    expect(() => loadConfig()).toThrow(new RegExp(missingVar));
  });

  it('rejects an unsupported AI_PROVIDER value', () => {
    setRequiredEnv();
    process.env.AI_PROVIDER = 'llama';

    expect(() => loadConfig()).toThrow(/AI_PROVIDER/);
  });

  it('requires the API key matching the selected AI provider', () => {
    setRequiredEnv();
    process.env.AI_PROVIDER = 'gpt';
    // OPENAI_API_KEY intentionally left unset.

    expect(() => loadConfig()).toThrow(/OPENAI_API_KEY/);
  });

  it('loads successfully with documented defaults when all required vars are set', () => {
    setRequiredEnv();

    const config = loadConfig();

    expect(config.ai.provider).toBe('claude');
    expect(config.discovery.dailyLeadLimit).toBe(20);
    expect(config.discovery.employeeRange).toEqual({ min: 1, max: 30 });
    expect(config.discovery.searchSources).toContain('Google Search');
    expect(config.discovery.searchSources).not.toContain('LinkedIn');
    expect(config.outreach.followUpDays).toBe(30);
    expect(config.outreach.maximumFollowUps).toBe(2);
    expect(config.outreach.dailyEmailLimit).toBe(10);
    expect(config.leadScoring.threshold).toBe(50);
    expect(config.leadScoring.weights).toBeNull();
    expect(config.outreach.businessServices.length).toBeGreaterThan(0);
    expect(config.websiteResearch.maxPages).toBe(8);
    expect(config.websiteResearch.maxContentChars).toBe(60_000);
    expect(config.decisionMaker.sourcePriority).toEqual(['LinkedIn', 'Company Website']);
    expect(config.decisionMaker.rolePriority[0]).toBe('Founder');
    expect(config.decisionMaker.rolePriority).toContain('CEO');
    expect(config.gmail.dryRun).toBe(true); // safe by default
    expect(config.ai.model).toBe('claude-sonnet-5'); // documented default
    expect(config.ai.geminiModel).toBe('gemini-3.5-flash'); // documented default
  });

  it('respects an ANTHROPIC_MODEL override (Phase 12 — routed through AppConfig, not read directly by claudeProvider.ts)', () => {
    setRequiredEnv();
    process.env.ANTHROPIC_MODEL = 'claude-haiku-4-5-20251001';

    expect(loadConfig().ai.model).toBe('claude-haiku-4-5-20251001');
  });

  it('respects a GEMINI_MODEL override', () => {
    setRequiredEnv();
    process.env.GEMINI_MODEL = 'gemini-2.5-flash';

    expect(loadConfig().ai.geminiModel).toBe('gemini-2.5-flash');
  });

  it('requires an explicit "false" to disable dry-run mode', () => {
    setRequiredEnv();
    process.env.DRY_RUN = 'false';

    expect(loadConfig().gmail.dryRun).toBe(false);
  });

  it('rejects an unrecognized DRY_RUN value', () => {
    setRequiredEnv();
    process.env.DRY_RUN = 'maybe';

    expect(() => loadConfig()).toThrow(/DRY_RUN/);
  });

  it('respects overrides for the configurable numeric values', () => {
    setRequiredEnv();
    process.env.DAILY_LEAD_LIMIT = '35';
    process.env.LEAD_SCORE_THRESHOLD = '60';

    const config = loadConfig();

    expect(config.discovery.dailyLeadLimit).toBe(35);
    expect(config.leadScoring.threshold).toBe(60);
  });

  it('respects overrides for the website research limits', () => {
    setRequiredEnv();
    process.env.WEBSITE_RESEARCH_MAX_PAGES = '3';
    process.env.WEBSITE_RESEARCH_MAX_CONTENT_CHARS = '10000';

    const config = loadConfig();

    expect(config.websiteResearch.maxPages).toBe(3);
    expect(config.websiteResearch.maxContentChars).toBe(10_000);
  });
});
