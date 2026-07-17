// The Telegram Notification orchestrator (Phase 10, docs/02's "Send
// Telegram Summary" step / docs/09 Rule 9): builds the daily operational
// summary — this run's pipeline results plus a live CRM snapshot — and
// sends it. A failure to notify is logged and reported, never thrown —
// a Telegram outage must never be treated as a workflow failure.

import { logger } from '../core/logger';
import { runSafely } from '../core/runSafely';
import type { GoogleSheetsUpsertService } from '../googleSheets/upsertService';
import { computeCrmSnapshot } from './crmSnapshot';
import { buildDailySummaryMessage } from './dailySummary';
import type { TelegramNotifier } from './telegramClient';
import type { DailyRunResults } from './types';

export interface TelegramNotificationDependencies {
  telegramNotifier: TelegramNotifier;
}

export interface TelegramNotificationResult {
  sent: boolean;
  message: string;
  error?: string;
}

export async function runDailySummaryNotification(
  deps: TelegramNotificationDependencies,
  upsertService: Pick<GoogleSheetsUpsertService, 'listByStatus'>,
  runResults: DailyRunResults,
  now: Date = new Date(),
): Promise<TelegramNotificationResult> {
  const snapshot = await computeCrmSnapshot(upsertService);
  const message = buildDailySummaryMessage(runResults, snapshot, now);

  const result = await runSafely('telegram-daily-summary', () => deps.telegramNotifier.sendMessage(message));
  if (!result.ok) {
    const errorMessage = result.error?.message ?? 'Unknown error';
    logger.error('Telegram Daily Summary Failed', { message: errorMessage });
    return { sent: false, message, error: errorMessage };
  }

  logger.info('Telegram Daily Summary Sent');
  return { sent: true, message };
}
