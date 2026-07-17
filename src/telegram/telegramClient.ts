// The real Telegram sender. This is the only file that talks to the
// Telegram Bot API directly — a plain HTTPS POST via Node's built-in
// `fetch` (Node 18+), no SDK needed for a single "send a message" call.

import type { AppConfig } from '../config/schema';
import { AppError } from '../core/errors';

export interface TelegramNotifier {
  sendMessage(text: string): Promise<void>;
}

interface TelegramApiResponse {
  ok: boolean;
  description?: string;
}

export class TelegramBotNotifier implements TelegramNotifier {
  constructor(
    private readonly botToken: string,
    private readonly chatId: string,
  ) {}

  async sendMessage(text: string): Promise<void> {
    const response = await fetch(`https://api.telegram.org/bot${this.botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: this.chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
    });

    const body = (await response.json().catch(() => null)) as TelegramApiResponse | null;
    if (!response.ok || !body?.ok) {
      throw new AppError(`Telegram API error: ${body?.description ?? response.statusText}`, 'TELEGRAM_SEND_FAILED');
    }
  }
}

export function createTelegramNotifier(config: Pick<AppConfig, 'telegram'>): TelegramNotifier {
  return new TelegramBotNotifier(config.telegram.botToken, config.telegram.chatId);
}
