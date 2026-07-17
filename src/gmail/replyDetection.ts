// Reply detection (docs/09-follow-up-engine.md, Rule 7): the only other
// place besides gmailClient.ts that talks to `googleapis` directly.
// Checks a Gmail thread for a genuine reply from the recipient — not our
// own sent message, and not a bounce/auto-reply.

import type { gmail_v1 } from 'googleapis';

export interface ReplyDetector {
  /** Returns `true` if the thread contains a genuine reply from someone other than us. */
  hasReply(threadId: string): Promise<boolean>;
}

type GmailThreadsClient = Pick<gmail_v1.Gmail['users']['threads'], 'get'>;

const AUTO_REPLY_MARKERS = ['auto-replied', 'auto-generated', 'auto-notified'];
const BULK_PRECEDENCE_VALUES = ['bulk', 'auto_reply', 'junk', 'list'];
const BOUNCE_SENDER_PATTERN = /mailer-daemon|postmaster|mail delivery (subsystem|system)/i;

function headerValue(headers: gmail_v1.Schema$MessagePartHeader[] | undefined, name: string): string {
  return headers?.find((header) => header.name?.toLowerCase() === name.toLowerCase())?.value ?? '';
}

/**
 * Never treat an automated bounce/vacation-responder/mailing-list message
 * as a real reply — checked via the same signals mail clients use:
 * `Auto-Submitted`, `Precedence`, and a mailer-daemon-style sender.
 */
function isAutoReplyOrBounce(headers: gmail_v1.Schema$MessagePartHeader[] | undefined): boolean {
  const autoSubmitted = headerValue(headers, 'Auto-Submitted').toLowerCase();
  const precedence = headerValue(headers, 'Precedence').toLowerCase();
  const from = headerValue(headers, 'From');

  if (autoSubmitted !== '' && autoSubmitted !== 'no' && AUTO_REPLY_MARKERS.some((marker) => autoSubmitted.includes(marker))) return true;
  if (BULK_PRECEDENCE_VALUES.includes(precedence)) return true;
  if (BOUNCE_SENDER_PATTERN.test(from)) return true;
  return false;
}

function isFromSender(from: string, senderEmail: string): boolean {
  return from.toLowerCase().includes(senderEmail.toLowerCase());
}

export class GmailReplyDetector implements ReplyDetector {
  constructor(
    private readonly threads: GmailThreadsClient,
    private readonly senderEmail: string,
  ) {}

  async hasReply(threadId: string): Promise<boolean> {
    const response = await this.threads.get({
      userId: 'me',
      id: threadId,
      format: 'metadata',
      metadataHeaders: ['From', 'Auto-Submitted', 'Precedence'],
    });
    const messages = response.data.messages ?? [];

    return messages.some((message) => {
      const headers = message.payload?.headers;
      const from = headerValue(headers, 'From');
      if (isFromSender(from, this.senderEmail)) return false; // our own sent message, not a reply
      return !isAutoReplyOrBounce(headers);
    });
  }
}

/** A dry-run-safe no-op — a `DRY_RUN` send never created a real Gmail thread, so there is nothing to check. */
export class NoOpReplyDetector implements ReplyDetector {
  async hasReply(_threadId: string): Promise<boolean> {
    return false;
  }
}

export function createReplyDetector(gmail: gmail_v1.Gmail, senderEmail: string): ReplyDetector {
  return new GmailReplyDetector(gmail.users.threads, senderEmail);
}
