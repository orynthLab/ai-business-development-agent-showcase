import { describe, expect, it } from 'vitest';
import { FakeWorksheet } from '../googleSheets/testUtils';
import { GoogleSheetsUpsertService } from '../googleSheets/upsertService';
import type { TelegramNotifier } from './telegramClient';
import { runDailySummaryNotification } from './telegramNotificationEngine';

const NOW = new Date('2026-07-14T09:14:32.000Z');

class FakeTelegramNotifier implements TelegramNotifier {
  public sent: string[] = [];
  async sendMessage(text: string): Promise<void> {
    this.sent.push(text);
  }
}

class FailingTelegramNotifier implements TelegramNotifier {
  async sendMessage(): Promise<void> {
    throw new Error('Telegram API unavailable');
  }
}

describe('runDailySummaryNotification', () => {
  it('builds the summary from the current CRM state and sends it', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await upsertService.upsert({ companyName: 'Acme', website: 'https://acme.com', country: 'USA' }, { status: 'Needs Review' });
    const notifier = new FakeTelegramNotifier();

    const result = await runDailySummaryNotification({ telegramNotifier: notifier }, upsertService, {}, NOW);

    expect(result.sent).toBe(true);
    expect(notifier.sent).toHaveLength(1);
    expect(notifier.sent[0]).toContain('Needs Review backlog: 1');
    expect(result.message).toBe(notifier.sent[0]);
  });

  it('reports failure without throwing when Telegram is unavailable', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);

    const result = await runDailySummaryNotification({ telegramNotifier: new FailingTelegramNotifier() }, upsertService, {}, NOW);

    expect(result.sent).toBe(false);
    expect(result.error).toBe('Telegram API unavailable');
  });
});
