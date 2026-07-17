import { describe, expect, it } from 'vitest';
import { extractVisibleText } from './textExtraction';

describe('extractVisibleText', () => {
  it('extracts visible text and collapses whitespace', () => {
    const html = '<html><body>  <h1>Acme</h1>\n\n<p>We build robots.</p>  </body></html>';
    expect(extractVisibleText(html)).toBe('Acme We build robots.');
  });

  it('strips script and style content entirely', () => {
    const html = '<body><script>trackUser();</script><style>.x{color:red}</style><p>Real content.</p></body>';
    expect(extractVisibleText(html)).toBe('Real content.');
  });

  it('returns an empty string for a page with no visible text', () => {
    expect(extractVisibleText('<body><script>onlyScript()</script></body>')).toBe('');
  });

  it('strips <nav>, <footer>, and <header> content entirely', () => {
    const html = `
      <body>
        <header><a href="/">Logo</a></header>
        <nav><a href="/about">About</a><a href="/services">Services</a></nav>
        <p>We build warehouse robots for logistics companies.</p>
        <footer>© 2026 Acme Inc. All rights reserved.</footer>
      </body>
    `;
    expect(extractVisibleText(html)).toBe('We build warehouse robots for logistics companies.');
  });

  it('strips cookie-consent banners identified by id or class', () => {
    const html = `
      <body>
        <div id="cookie-banner">We use cookies. <button>Accept</button></div>
        <div class="gdpr-consent-notice">By using this site you agree to our terms.</div>
        <p>Real business content.</p>
      </body>
    `;
    expect(extractVisibleText(html)).toBe('Real business content.');
  });
});
