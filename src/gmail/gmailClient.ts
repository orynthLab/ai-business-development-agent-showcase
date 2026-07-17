// The real Gmail sender. This is the only file that imports `googleapis`
// or constructs OAuth2 credentials — everything else in the app talks to
// `EmailSender`, never the Gmail API directly.

import { OAuth2Client } from 'google-auth-library';
import { gmail_v1 } from 'googleapis';
import type { AppConfig } from '../config/schema';
import { AppError } from '../core/errors';
import { DryRunEmailSender } from './emailSender';
import type { EmailMessage, EmailSendResult, EmailSender } from './emailSender';
import { buildRawMimeMessage } from './mimeMessage';
import { createReplyDetector, NoOpReplyDetector } from './replyDetection';
import type { ReplyDetector } from './replyDetection';

type GmailMessagesClient = Pick<gmail_v1.Gmail['users']['messages'], 'send'>;

/**
 * Builds an authenticated OAuth2 client from the configured refresh-token
 * credentials, using the same `google-auth-library` package the Sheets
 * client uses (`src/googleSheets/client.ts`) for consistency.
 */
export function createGmailAuth(config: Pick<AppConfig, 'gmail'>): OAuth2Client {
  const client = new OAuth2Client({ clientId: config.gmail.clientId, clientSecret: config.gmail.clientSecret });
  client.setCredentials({ refresh_token: config.gmail.refreshToken });
  return client;
}

export class GmailSender implements EmailSender {
  constructor(
    private readonly messages: GmailMessagesClient,
    private readonly senderEmail: string,
  ) {}

  async send(message: EmailMessage): Promise<EmailSendResult> {
    const raw = buildRawMimeMessage({ from: this.senderEmail, to: message.to, subject: message.subject, body: message.body });
    const response = await this.messages.send({ userId: 'me', requestBody: { raw } });

    const messageId = response.data.id;
    if (!messageId) {
      throw new AppError('Gmail API accepted the send but returned no message id.', 'GMAIL_SEND_NO_MESSAGE_ID');
    }
    const threadId = response.data.threadId;
    if (!threadId) {
      throw new AppError('Gmail API accepted the send but returned no thread id.', 'GMAIL_SEND_NO_THREAD_ID');
    }

    return { messageId, threadId, dryRun: false };
  }
}

/**
 * Builds the raw authenticated `gmail_v1.Gmail` client, shared by both the
 * sender and the reply detector so the auth/cast logic exists in one place.
 */
function buildGmailApiClient(config: Pick<AppConfig, 'gmail'>): gmail_v1.Gmail {
  const auth = createGmailAuth(config);
  // `googleapis` bundles its own nested copy of `google-auth-library`
  // (a different version than this project's top-level dependency, used
  // for Sheets), so TypeScript sees two nominally distinct `OAuth2Client`
  // classes even though they're structurally/functionally identical at
  // runtime. Narrow, well-understood cast at this one API boundary only.
  return new gmail_v1.Gmail({ auth: auth as unknown as ConstructorParameters<typeof gmail_v1.Gmail>[0]['auth'] });
}

/** Builds the real, working Gmail sender from configuration. */
export function createGmailSender(config: Pick<AppConfig, 'gmail'>): EmailSender {
  const gmail = buildGmailApiClient(config);
  return new GmailSender(gmail.users.messages, config.gmail.senderEmail);
}

/**
 * Picks the real sender or the dry-run sender based on `config.gmail.dryRun`
 * (defaults to `true` — sending real email is an explicit opt-in).
 */
export function createEmailSender(config: Pick<AppConfig, 'gmail'>): EmailSender {
  return config.gmail.dryRun ? new DryRunEmailSender() : createGmailSender(config);
}

/** Builds the real, working Gmail reply detector from configuration. */
export function createGmailReplyDetector(config: Pick<AppConfig, 'gmail'>): ReplyDetector {
  const gmail = buildGmailApiClient(config);
  return createReplyDetector(gmail, config.gmail.senderEmail);
}

/**
 * Picks the real reply detector or a no-op based on `config.gmail.dryRun` —
 * a `DRY_RUN` send never creates a real Gmail thread, so there is nothing
 * to check for a reply on.
 */
export function createConfiguredReplyDetector(config: Pick<AppConfig, 'gmail'>): ReplyDetector {
  return config.gmail.dryRun ? new NoOpReplyDetector() : createGmailReplyDetector(config);
}
