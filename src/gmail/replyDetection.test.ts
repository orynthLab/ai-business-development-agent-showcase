import { describe, expect, it, vi } from 'vitest';
import { GmailReplyDetector, NoOpReplyDetector } from './replyDetection';

function fakeThreadsClient(messages: Array<{ from: string; autoSubmitted?: string; precedence?: string }>) {
  return {
    get: vi.fn().mockResolvedValue({
      data: {
        messages: messages.map((m) => ({
          payload: {
            headers: [
              { name: 'From', value: m.from },
              ...(m.autoSubmitted ? [{ name: 'Auto-Submitted', value: m.autoSubmitted }] : []),
              ...(m.precedence ? [{ name: 'Precedence', value: m.precedence }] : []),
            ],
          },
        })),
      },
    }),
  };
}

describe('GmailReplyDetector', () => {
  it('returns true when the thread contains a genuine message from someone other than us', async () => {
    const threads = fakeThreadsClient([{ from: 'me@acme.com' }, { from: 'Jane <jane@prospect.com>' }]);
    const detector = new GmailReplyDetector(threads, 'me@acme.com');

    await expect(detector.hasReply('thread-1')).resolves.toBe(true);
    expect(threads.get).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'me', id: 'thread-1', format: 'metadata', metadataHeaders: ['From', 'Auto-Submitted', 'Precedence'] }),
    );
  });

  it('returns false when the thread only contains our own sent message', async () => {
    const threads = fakeThreadsClient([{ from: 'me@acme.com' }]);
    const detector = new GmailReplyDetector(threads, 'me@acme.com');

    await expect(detector.hasReply('thread-1')).resolves.toBe(false);
  });

  it('does not treat an auto-reply as a genuine reply', async () => {
    const threads = fakeThreadsClient([{ from: 'me@acme.com' }, { from: 'jane@prospect.com', autoSubmitted: 'auto-replied' }]);
    const detector = new GmailReplyDetector(threads, 'me@acme.com');

    await expect(detector.hasReply('thread-1')).resolves.toBe(false);
  });

  it('does not treat a bounce/mailer-daemon message as a genuine reply', async () => {
    const threads = fakeThreadsClient([{ from: 'me@acme.com' }, { from: 'Mail Delivery Subsystem <mailer-daemon@prospect.com>' }]);
    const detector = new GmailReplyDetector(threads, 'me@acme.com');

    await expect(detector.hasReply('thread-1')).resolves.toBe(false);
  });

  it('does not treat a bulk/list-precedence message as a genuine reply', async () => {
    const threads = fakeThreadsClient([{ from: 'me@acme.com' }, { from: 'jane@prospect.com', precedence: 'bulk' }]);
    const detector = new GmailReplyDetector(threads, 'me@acme.com');

    await expect(detector.hasReply('thread-1')).resolves.toBe(false);
  });
});

describe('NoOpReplyDetector', () => {
  it('always returns false — a DRY_RUN send never created a real thread to check', async () => {
    const detector = new NoOpReplyDetector();
    await expect(detector.hasReply('anything')).resolves.toBe(false);
  });
});
