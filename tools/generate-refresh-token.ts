// One-off setup utility — NOT part of the application. Run this once to
// obtain a Gmail OAuth2 refresh token for GMAIL_REFRESH_TOKEN in .env.
// Performs the standard "installed app" OAuth flow via a loopback
// redirect: opens your browser, you sign in and grant consent, Google
// redirects back to a local server this script starts temporarily, and
// the refresh token is printed to stdout.
//
// Uses only packages already in package.json (googleapis, google-auth-library,
// dotenv) — no new dependency, no existing project file modified.

import 'dotenv/config';
import { exec } from 'node:child_process';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { OAuth2Client } from 'google-auth-library';

const REDIRECT_PORT = 8991;
const REDIRECT_URI = `http://localhost:${REDIRECT_PORT}/oauth2callback`;

// Send + read (the two scopes this app's Gmail Integration and Follow-up
// Engine's reply detection actually use — see src/gmail/gmailClient.ts,
// src/gmail/replyDetection.ts).
const SCOPES = ['https://www.googleapis.com/auth/gmail.send', 'https://www.googleapis.com/auth/gmail.readonly'];

function openInBrowser(url: string): void {
  const command = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(command, (error) => {
    if (error) {
      console.error(`Could not open a browser automatically. Open this URL manually:\n${url}`);
    }
  });
}

function sendHtml(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(body);
}

async function main(): Promise<void> {
  const clientId = process.env.GMAIL_CLIENT_ID;
  const clientSecret = process.env.GMAIL_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    console.error('Missing GMAIL_CLIENT_ID or GMAIL_CLIENT_SECRET — set both in .env before running this script.');
    process.exit(1);
  }

  const oAuth2Client = new OAuth2Client({ clientId, clientSecret, redirectUri: REDIRECT_URI });

  const authUrl = oAuth2Client.generateAuthUrl({
    access_type: 'offline', // required to receive a refresh token, not just an access token
    prompt: 'consent', // forces Google to issue a refresh token even if you've authorized this app before
    scope: SCOPES,
  });

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    void handleRequest(req, res);
  });

  async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', REDIRECT_URI);
    if (url.pathname !== '/oauth2callback') {
      sendHtml(res, 404, 'Not found.');
      return;
    }

    const error = url.searchParams.get('error');
    const code = url.searchParams.get('code');

    if (error) {
      sendHtml(res, 400, `<p>Authorization failed: ${error}. You can close this tab.</p>`);
      console.error(`Authorization failed: ${error}`);
      server.close(() => process.exit(1));
      return;
    }

    if (!code) {
      sendHtml(res, 400, '<p>No authorization code received. You can close this tab.</p>');
      return;
    }

    try {
      const { tokens } = await oAuth2Client.getToken(code);
      sendHtml(res, 200, '<p>Authorization complete. You can close this tab and return to the terminal.</p>');
      server.close();

      if (!tokens.refresh_token) {
        console.error(
          'Google did not return a refresh token. This usually means this app already has ' +
            'a stored authorization for your account. Revoke it at ' +
            'https://myaccount.google.com/permissions and run this script again.',
        );
        process.exit(1);
      }

      // Only the refresh token goes to stdout — everything else above went to stderr.
      console.log(tokens.refresh_token);
      process.exit(0);
    } catch (err) {
      sendHtml(res, 500, '<p>Token exchange failed. Check the terminal for details.</p>');
      console.error('Token exchange failed:', err instanceof Error ? err.message : err);
      server.close(() => process.exit(1));
    }
  }

  server.listen(REDIRECT_PORT, () => {
    console.error(`Listening on ${REDIRECT_URI}`);
    console.error(`Opening your browser — if nothing opens, copy/paste this URL manually:\n${authUrl}\n`);
    openInBrowser(authUrl);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
