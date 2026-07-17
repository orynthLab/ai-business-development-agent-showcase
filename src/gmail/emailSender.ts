import { logger } from '../core/logger';

export interface EmailMessage {
  to: string;
  subject: string;
  body: string;
}

export interface EmailSendResult {
  /** The Gmail API message id — `''` for a dry-run send, since no real message was ever created. */
  messageId: string;
  /** The Gmail API thread id — what Follow-up Engine's reply detection checks (docs/09, Rule 7). `''` for a dry-run send. */
  threadId: string;
  dryRun: boolean;
}

export interface EmailSender {
  send(message: EmailMessage): Promise<EmailSendResult>;
}

/**
 * The `DRY_RUN` mode (project-owner instruction, default `true`):
 * generation, validation, and the CRM update all still happen normally —
 * only the real Gmail API call is replaced with this no-op, which never
 * fabricates a message id.
 */
export class DryRunEmailSender implements EmailSender {
  async send(message: EmailMessage): Promise<EmailSendResult> {
    logger.info('Dry Run Email Send', { to: message.to, subject: message.subject });
    return { messageId: '', threadId: '', dryRun: true };
  }
}
