// Builds every real dependency the daily pipeline needs, from config
// alone. This is the one place in the whole app that wires an interface
// (SearchSource, HtmlFetcher, AiProviderClient, EmailSender,
// ReplyDetector, DecisionMakerSource, TelegramNotifier) to its real,
// working implementation — every orchestrator itself only ever depends
// on the interface, never a concrete client.

import { createAiProvider } from '../ai/aiProvider';
import type { AiProviderClient } from '../ai/aiProvider';
import { buildConfiguredDecisionMakerSources } from '../decisionMakerDiscovery/sources';
import type { DecisionMakerSource } from '../decisionMakerDiscovery/types';
import type { AppConfig } from '../config/schema';
import { createConfiguredReplyDetector, createEmailSender } from '../gmail/gmailClient';
import type { EmailSender } from '../gmail/emailSender';
import type { ReplyDetector } from '../gmail/replyDetection';
import { connectToLeadsWorksheet } from '../googleSheets/client';
import { GoogleSheetsUpsertService } from '../googleSheets/upsertService';
import { buildConfiguredSources } from '../searchEngine/sources';
import type { SearchSource } from '../searchEngine/sources';
import { createTelegramNotifier } from '../telegram/telegramClient';
import type { TelegramNotifier } from '../telegram/telegramClient';
import { CompositeHtmlFetcher, HttpHtmlFetcher, PlaywrightHtmlFetcher } from '../websiteResearch/htmlFetcher';
import type { HtmlFetcher } from '../websiteResearch/htmlFetcher';

export interface PipelineDependencies {
  upsertService: GoogleSheetsUpsertService;
  searchSources: SearchSource[];
  fetchHtml: HtmlFetcher;
  aiProvider: AiProviderClient;
  decisionMakerSources: DecisionMakerSource[];
  emailSender: EmailSender;
  replyDetector: ReplyDetector;
  telegramNotifier: TelegramNotifier;
}

/**
 * Wires every real dependency from configuration. Connects to the real
 * Google Sheet, so this is async — call it once at process start (or
 * once per HTTP request, for `POST /run-pipeline`), not per company.
 */
export async function buildPipelineDependencies(config: AppConfig): Promise<PipelineDependencies> {
  const worksheet = await connectToLeadsWorksheet(config);
  const upsertService = new GoogleSheetsUpsertService(worksheet);

  const aiProvider = createAiProvider(config);
  const fetchHtml = new CompositeHtmlFetcher(new HttpHtmlFetcher(), new PlaywrightHtmlFetcher());

  return {
    upsertService,
    searchSources: buildConfiguredSources(config.discovery.searchSources),
    fetchHtml,
    aiProvider,
    decisionMakerSources: buildConfiguredDecisionMakerSources(config.decisionMaker.sourcePriority, {
      fetchHtml,
      aiProvider,
      rolePriority: config.decisionMaker.rolePriority,
    }),
    emailSender: createEmailSender(config),
    replyDetector: createConfiguredReplyDetector(config),
    telegramNotifier: createTelegramNotifier(config),
  };
}
