import { describe, expect, it } from 'vitest';
import { buildRawMimeMessage } from './mimeMessage';

function decodeBase64Url(raw: string): string {
  const padded = raw.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(padded, 'base64').toString('utf-8');
}

describe('buildRawMimeMessage', () => {
  it('includes From/To/Subject headers and the body, base64url-encoded', () => {
    const raw = buildRawMimeMessage({ from: 'me@acme.com', to: 'jane@example.com', subject: 'Quick idea', body: 'Hello Jane,\n\nBest,\nMe' });
    const decoded = decodeBase64Url(raw);

    expect(decoded).toContain('From: me@acme.com');
    expect(decoded).toContain('To: jane@example.com');
    expect(decoded).toContain('Subject: Quick idea');
    expect(decoded).toContain('Hello Jane,\n\nBest,\nMe');
  });

  it('produces URL-safe base64 with no +, /, or = padding', () => {
    const raw = buildRawMimeMessage({ from: 'me@acme.com', to: 'jane@example.com', subject: 'x'.repeat(50), body: 'y'.repeat(50) });
    expect(raw).not.toMatch(/[+/=]/);
  });

  it('RFC 2047-encodes a non-ASCII subject rather than leaving raw UTF-8 in the header', () => {
    const raw = buildRawMimeMessage({ from: 'me@acme.com', to: 'jane@example.com', subject: 'Idée pour Acme', body: 'Bonjour' });
    const decoded = decodeBase64Url(raw);
    expect(decoded).toMatch(/Subject: =\?UTF-8\?B\?/);
  });

  it('leaves a plain ASCII subject untouched', () => {
    const raw = buildRawMimeMessage({ from: 'me@acme.com', to: 'jane@example.com', subject: 'Quick idea for Acme', body: 'Hi' });
    const decoded = decodeBase64Url(raw);
    expect(decoded).toContain('Subject: Quick idea for Acme');
  });
});
