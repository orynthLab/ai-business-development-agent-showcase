import { describe, expect, it, vi } from 'vitest';
import { GmailSender } from './gmailClient';

function fakeMessagesClient(response: { id?: string | null; threadId?: string | null }) {
  return { send: vi.fn().mockResolvedValue({ data: response }) };
}

describe('GmailSender', () => {
  it('sends a raw MIME message and returns the Gmail message and thread ids', async () => {
    const messages = fakeMessagesClient({ id: '18c1a2b3d4e5f678', threadId: '18c1a2b3d4e5f000' });
    const sender = new GmailSender(messages, 'me@acme.com');

    const result = await sender.send({ to: 'jane@acme.com', subject: 'Quick idea', body: 'Hi Jane' });

    expect(result).toEqual({ messageId: '18c1a2b3d4e5f678', threadId: '18c1a2b3d4e5f000', dryRun: false });
    expect(messages.send).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'me', requestBody: expect.objectContaining({ raw: expect.any(String) }) }),
    );
  });

  it('throws a clear error if the Gmail API returns no message id', async () => {
    const messages = fakeMessagesClient({ id: null, threadId: 'thread-1' });
    const sender = new GmailSender(messages, 'me@acme.com');

    await expect(sender.send({ to: 'jane@acme.com', subject: 'x', body: 'y' })).rejects.toThrow(/no message id/);
  });

  it('throws a clear error if the Gmail API returns no thread id', async () => {
    const messages = fakeMessagesClient({ id: 'msg-1', threadId: null });
    const sender = new GmailSender(messages, 'me@acme.com');

    await expect(sender.send({ to: 'jane@acme.com', subject: 'x', body: 'y' })).rejects.toThrow(/no thread id/);
  });
});
