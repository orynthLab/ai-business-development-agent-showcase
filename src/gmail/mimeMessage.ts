/** True if `value` contains only ASCII characters. */
function isAscii(value: string): boolean {
  return /^[\x00-\x7F]*$/.test(value);
}

/** RFC 2047-encodes a header value only if it actually needs it — plain ASCII is left untouched. */
function encodeHeaderValue(value: string): string {
  if (isAscii(value)) return value;
  return `=?UTF-8?B?${Buffer.from(value, 'utf-8').toString('base64')}?=`;
}

/** Base64url — Gmail's `raw` field requires URL-safe base64 with no padding. */
function toBase64Url(value: string): string {
  return Buffer.from(value, 'utf-8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export interface MimeMessageInput {
  from: string;
  to: string;
  subject: string;
  body: string;
}

/** Builds a minimal RFC 2822 plain-text email, base64url-encoded for the Gmail API's `users.messages.send` `raw` field. */
export function buildRawMimeMessage(message: MimeMessageInput): string {
  const headers = [
    `From: ${message.from}`,
    `To: ${message.to}`,
    `Subject: ${encodeHeaderValue(message.subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
  ].join('\r\n');

  return toBase64Url(`${headers}\r\n\r\n${message.body}`);
}
