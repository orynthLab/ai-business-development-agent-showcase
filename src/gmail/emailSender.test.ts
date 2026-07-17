import { describe, expect, it } from 'vitest';
import { DryRunEmailSender } from './emailSender';

describe('DryRunEmailSender', () => {
  it('never calls a real API and returns an empty message id, flagged as a dry run', async () => {
    const sender = new DryRunEmailSender();
    const result = await sender.send({ to: 'jane@acme.com', subject: 'Quick idea', body: 'Hi Jane' });

    expect(result).toEqual({ messageId: '', threadId: '', dryRun: true });
  });
});
