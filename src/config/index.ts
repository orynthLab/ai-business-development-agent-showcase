import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import 'dotenv/config';
import { ConfigError } from '../core/errors';
import type { AiProvider, AppConfig, EmployeeRange } from './schema';

const CONFIG_DIR = join(__dirname, '..', '..', 'config');

function readJsonConfigFile<T>(filename: string): T {
  const path = join(CONFIG_DIR, filename);
  let raw: string;
  try {
    raw = readFileSync(path, 'utf-8');
  } catch (error) {
    throw new ConfigError(`Could not read config file "${filename}" at ${path}: ${(error as Error).message}`);
  }
  try {
    return JSON.parse(raw) as T;
  } catch (error) {
    throw new ConfigError(`Config file "${filename}" is not valid JSON: ${(error as Error).message}`);
  }
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new ConfigError(
      `Missing required environment variable "${name}". Set it in your .env file — see .env.example.`,
    );
  }
  return value;
}

function optionalEnv(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

function requireIntEnv(name: string): number {
  const raw = requireEnv(name);
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed)) {
    throw new ConfigError(`Environment variable "${name}" must be a whole number, got "${raw}".`);
  }
  return parsed;
}

function optionalIntEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed)) {
    throw new ConfigError(`Environment variable "${name}" must be a whole number, got "${raw}".`);
  }
  return parsed;
}

function optionalBoolEnv(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  throw new ConfigError(`Environment variable "${name}" must be true/false (or 1/0), got "${raw}".`);
}

const AI_PROVIDERS: AiProvider[] = ['claude', 'gpt', 'gemini'];
const AI_PROVIDER_ENV_VAR: Record<AiProvider, string> = {
  claude: 'ANTHROPIC_API_KEY',
  gpt: 'OPENAI_API_KEY',
  gemini: 'GEMINI_API_KEY',
};

interface IcpConfigFile {
  companyTypes: string[];
  industries: string[];
  employeeRange: EmployeeRange;
  targetCountries: string[];
  exclusions: string[];
}

export function loadConfig(): AppConfig {
  // AI provider — defaults to Claude, per docs/02-technical-architecture.md
  // ("AI Models: multi-provider; Primary = Claude"). Whichever provider is
  // active must have its own API key set; the others stay optional so
  // switching providers is a config-only change.
  const provider = optionalEnv('AI_PROVIDER', 'claude') as AiProvider;
  if (!AI_PROVIDERS.includes(provider)) {
    throw new ConfigError(
      `AI_PROVIDER must be one of ${AI_PROVIDERS.join(', ')} — got "${provider}".`,
    );
  }
  const anthropicApiKey = process.env.ANTHROPIC_API_KEY;
  const openAiApiKey = process.env.OPENAI_API_KEY;
  const geminiApiKey = process.env.GEMINI_API_KEY;
  const activeProviderKey = { claude: anthropicApiKey, gpt: openAiApiKey, gemini: geminiApiKey }[provider];
  if (!activeProviderKey) {
    throw new ConfigError(
      `AI_PROVIDER is set to "${provider}" but ${AI_PROVIDER_ENV_VAR[provider]} is not set.`,
    );
  }

  const icp = readJsonConfigFile<IcpConfigFile>('icp.json');
  const searchSources = readJsonConfigFile<string[]>('search-sources.json');
  const businessServices = readJsonConfigFile<string[]>('business-services.json');
  const decisionMakerSourcePriority = readJsonConfigFile<string[]>('decision-maker-sources.json');
  const decisionMakerRolePriority = readJsonConfigFile<string[]>('decision-maker-roles.json');

  return {
    ai: {
      provider,
      anthropicApiKey,
      openAiApiKey,
      geminiApiKey,
      model: optionalEnv('ANTHROPIC_MODEL', 'claude-sonnet-5'),
      geminiModel: optionalEnv('GEMINI_MODEL', 'gemini-3.5-flash'),
    },
    googleSheets: {
      sheetId: requireEnv('GOOGLE_SHEET_ID'),
      credentialsPath: requireEnv('GOOGLE_SHEETS_CREDENTIALS_PATH'),
    },
    gmail: {
      clientId: requireEnv('GMAIL_CLIENT_ID'),
      clientSecret: requireEnv('GMAIL_CLIENT_SECRET'),
      refreshToken: requireEnv('GMAIL_REFRESH_TOKEN'),
      senderEmail: requireEnv('GMAIL_SENDER_EMAIL'),
      // Defaults to true — sending real email is an explicit opt-in, not a silent default.
      dryRun: optionalBoolEnv('DRY_RUN', true),
    },
    telegram: {
      botToken: requireEnv('TELEGRAM_BOT_TOKEN'),
      chatId: requireEnv('TELEGRAM_CHAT_ID'),
    },
    discovery: {
      // Default 20, per docs/03-search-engine-company-discovery.md's explicit daily target.
      dailyLeadLimit: optionalIntEnv('DAILY_LEAD_LIMIT', 20),
      targetCountries: icp.targetCountries,
      companyTypes: icp.companyTypes,
      industries: icp.industries,
      employeeRange: icp.employeeRange,
      searchSources,
      exclusions: icp.exclusions,
    },
    websiteResearch: {
      // Defaults per project-owner direction (Phase 4 refinement 2).
      maxPages: optionalIntEnv('WEBSITE_RESEARCH_MAX_PAGES', 8),
      maxContentChars: optionalIntEnv('WEBSITE_RESEARCH_MAX_CONTENT_CHARS', 60_000),
    },
    decisionMaker: {
      sourcePriority: decisionMakerSourcePriority,
      rolePriority: decisionMakerRolePriority,
    },
    outreach: {
      // No default exists anywhere in the source documents for this — required, not invented.
      dailyEmailLimit: requireIntEnv('DAILY_EMAIL_LIMIT'),
      emailSignature: requireEnv('EMAIL_SIGNATURE'),
      // Fixed cadence per docs/09-follow-up-engine.md.
      followUpDays: optionalIntEnv('FOLLOW_UP_DAYS', 30),
      // 3 total emails (initial + 2 follow-ups) per docs/09-follow-up-engine.md.
      maximumFollowUps: optionalIntEnv('MAXIMUM_FOLLOW_UPS', 2),
      businessServices,
    },
    leadScoring: {
      // 50 is the documented boundary between "Good Lead" and "Skip" in
      // docs/01-business-prd.md's fixed scoring bands — not an invented number.
      threshold: optionalIntEnv('LEAD_SCORE_THRESHOLD', 50),
      weights: null,
    },
  };
}
