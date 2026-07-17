import { afterEach, describe, expect, it, vi } from 'vitest';
import { TelegramBotNotifier } from './telegramClient';

describe('TelegramBotNotifier', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('POSTs the message to the Telegram Bot API', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
    vi.stubGlobal('fetch', fetchMock);

    const notifier = new TelegramBotNotifier('token-123', 'chat-456');
    await notifier.sendMessage('Hello');

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.telegram.org/bottoken-123/sendMessage',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ chat_id: 'chat-456', text: 'Hello', parse_mode: 'HTML', disable_web_page_preview: true }),
      }),
    );
  });

  it('throws a clear error when Telegram responds with ok: false', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: false, description: 'chat not found' }) });
    vi.stubGlobal('fetch', fetchMock);

    const notifier = new TelegramBotNotifier('token-123', 'chat-456');
    await expect(notifier.sendMessage('Hello')).rejects.toThrow(/chat not found/);
  });

  it('throws a clear error on a non-OK HTTP response', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, statusText: 'Unauthorized', json: async () => null });
    vi.stubGlobal('fetch', fetchMock);

    const notifier = new TelegramBotNotifier('token-123', 'chat-456');
    await expect(notifier.sendMessage('Hello')).rejects.toThrow(/Unauthorized/);
  });
});
