// The production composition root (Phase 12): the single entrypoint that
// runs the entire daily workflow in order — Discovery -> Website Research
// -> Business Analysis -> Decision Maker Discovery -> Email Generation ->
// Gmail Integration -> Follow-up -> Telegram Summary — against one
// connected Google Sheet. Every stage already tolerates "nothing to do"
// gracefully, so this always runs all seven stages unconditionally.
//
// Designed to support both scheduled execution and n8n integration
// (docs/02-technical-architecture.md, "Why an HTTP server as the
// integration seam"): `runDailyPipeline` itself has no HTTP/CLI
// dependency, so it can be called from a `POST /run-pipeline` route
// (`src/server.ts`) that either an OS-level scheduler (cron/Task
// Scheduler) or an n8n HTTP Request node can trigger.

import { runBusinessAnalysis } from '../businessAnalysis/businessAnalysisEngine';
import type { AppConfig } from '../config/schema';
import { logger } from '../core/logger';
import { runDecisionMakerDiscovery } from '../decisionMakerDiscovery/decisionMakerDiscoveryEngine';
import { runEmailGeneration } from '../emailGeneration/emailGenerationEngine';
import { runFollowUpEngine } from '../followUp/followUpEngine';
import { runGmailIntegration } from '../gmail/gmailIntegrationEngine';
import { runDiscovery } from '../searchEngine/searchEngine';
import { runDailySummaryNotification } from '../telegram/telegramNotificationEngine';
import type { DailyRunResults } from '../telegram/types';
import { runWebsiteResearch } from '../websiteResearch/websiteResearchEngine';
import type { PipelineDependencies } from './dependencies';

export interface DailyPipelineResult {
  runResults: DailyRunResults;
  telegramSent: boolean;
  telegramError?: string;
}

/**
 * Runs one full daily cycle. `now` fixes the business date used by every
 * stage (matches the pattern every individual orchestrator already
 * uses); wall-clock start/finish timestamps for the Telegram summary's
 * "Runtime" section are captured separately via real `Date` reads, since
 * they describe how long this actually took to run, not a business date.
 */
export async function runDailyPipeline(
  config: AppConfig,
  deps: PipelineDependencies,
  now: Date = new Date(),
): Promise<DailyPipelineResult> {
  const startedAt = new Date();
  logger.info('Daily Pipeline Started');

  const discovery = await runDiscovery(deps.searchSources, deps.upsertService, config.discovery, now);

  const websiteResearch = await runWebsiteResearch(
    { fetchHtml: deps.fetchHtml, aiProvider: deps.aiProvider, maxPages: config.websiteResearch.maxPages, maxContentChars: config.websiteResearch.maxContentChars },
    deps.upsertService,
    now,
  );

  const businessAnalysis = await runBusinessAnalysis({ aiProvider: deps.aiProvider, businessServices: config.outreach.businessServices }, deps.upsertService, now);

  const decisionMakerDiscovery = await runDecisionMakerDiscovery({ sources: deps.decisionMakerSources }, deps.upsertService, now);

  const emailGeneration = await runEmailGeneration({ aiProvider: deps.aiProvider, emailSignature: config.outreach.emailSignature }, deps.upsertService, now);

  const gmailIntegration = await runGmailIntegration({ emailSender: deps.emailSender }, deps.upsertService, config, now);

  const followUp = await runFollowUpEngine(
    { aiProvider: deps.aiProvider, emailSender: deps.emailSender, replyDetector: deps.replyDetector, emailSignature: config.outreach.emailSignature },
    deps.upsertService,
    config,
    now,
  );

  const finishedAt = new Date();
  const runResults: DailyRunResults = {
    startedAt,
    finishedAt,
    discovery,
    websiteResearch,
    businessAnalysis,
    decisionMakerDiscovery,
    emailGeneration,
    gmailIntegration,
    followUp,
  };

  const telegramResult = await runDailySummaryNotification({ telegramNotifier: deps.telegramNotifier }, deps.upsertService, runResults, now);

  logger.info('Daily Pipeline Completed', { telegramSent: telegramResult.sent });
  return { runResults, telegramSent: telegramResult.sent, telegramError: telegramResult.error };
}
