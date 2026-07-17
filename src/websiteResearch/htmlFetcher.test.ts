import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CompositeHtmlFetcher,
  HtmlFetcherNotConnectedError,
  HttpHtmlFetcher,
  PlaywrightHtmlFetcher,
  type HtmlFetcher,
} from './htmlFetcher';

function fakeResponse(options: { ok: boolean; contentType?: string; body?: string }) {
  return {
    ok: options.ok,
    headers: { get: (name: string) => (name === 'content-type' ? options.contentType ?? null : null) },
    text: async () => options.body ?? '',
  } as unknown as Response;
}

describe('HttpHtmlFetcher', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('returns the response body for a successful HTML response', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(fakeResponse({ ok: true, contentType: 'text/html', body: '<html>hi</html>' }));
    const fetcher = new HttpHtmlFetcher();

    expect(await fetcher.fetch('https://acme.com')).toBe('<html>hi</html>');
  });

  it('returns null for a non-2xx response', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(fakeResponse({ ok: false }));
    const fetcher = new HttpHtmlFetcher();

    expect(await fetcher.fetch('https://acme.com/missing')).toBeNull();
  });

  it('returns null for a non-HTML content type', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(fakeResponse({ ok: true, contentType: 'application/pdf' }));
    const fetcher = new HttpHtmlFetcher();

    expect(await fetcher.fetch('https://acme.com/brochure.pdf')).toBeNull();
  });

  it('returns null instead of throwing on a network error', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('ENOTFOUND'));
    const fetcher = new HttpHtmlFetcher();

    expect(await fetcher.fetch('https://this-domain-does-not-resolve.invalid')).toBeNull();
  });
});

describe('PlaywrightHtmlFetcher', () => {
  it('throws HtmlFetcherNotConnectedError until it is wired up', async () => {
    await expect(new PlaywrightHtmlFetcher().fetch()).rejects.toThrow(HtmlFetcherNotConnectedError);
  });
});

describe('CompositeHtmlFetcher', () => {
  class FakeFetcher implements HtmlFetcher {
    constructor(private readonly result: string | null | (() => Promise<string | null>)) {}
    async fetch(): Promise<string | null> {
      return typeof this.result === 'function' ? this.result() : this.result;
    }
  }

  it('returns the primary result without touching the fallback when primary succeeds', async () => {
    let fallbackCalled = false;
    const primary = new FakeFetcher('<html>real content</html>');
    const fallback = new FakeFetcher(async () => {
      fallbackCalled = true;
      return '<html>fallback</html>';
    });

    const result = await new CompositeHtmlFetcher(primary, fallback).fetch('https://acme.com');

    expect(result).toBe('<html>real content</html>');
    expect(fallbackCalled).toBe(false);
  });

  it('falls back when the primary returns nothing usable', async () => {
    const primary = new FakeFetcher(null);
    const fallback = new FakeFetcher('<html>from fallback</html>');

    expect(await new CompositeHtmlFetcher(primary, fallback).fetch('https://acme.com')).toBe('<html>from fallback</html>');
  });

  it('treats an unconnected fallback as "page unavailable" rather than throwing', async () => {
    const primary = new FakeFetcher(null);
    const fallback = new PlaywrightHtmlFetcher();

    await expect(new CompositeHtmlFetcher(primary, fallback).fetch('https://acme.com')).resolves.toBeNull();
  });
});
