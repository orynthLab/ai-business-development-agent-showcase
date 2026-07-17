// Fetches a single page's HTML for Website Research (docs/04-website-research-engine.md).
// A fetcher returns `null` for "couldn't get this page" (non-2xx,
// non-HTML, timeout, network error) rather than throwing — a missing or
// unreachable page is an expected, non-fatal outcome here; the retry/
// Needs-Review decision belongs to the orchestrator, not this layer.

import { AppError } from '../core/errors';
import { logger } from '../core/logger';

export interface HtmlFetcher {
  fetch(url: string): Promise<string | null>;
}

const DEFAULT_TIMEOUT_MS = 10_000;

/** Primary fetch strategy: a plain HTTP GET, no JS execution. Covers the large majority of company sites. */
export class HttpHtmlFetcher implements HtmlFetcher {
  constructor(private readonly timeoutMs: number = DEFAULT_TIMEOUT_MS) {}

  async fetch(url: string): Promise<string | null> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(url, { signal: controller.signal, redirect: 'follow' });
      if (!response.ok) return null;

      const contentType = response.headers.get('content-type') ?? '';
      if (!contentType.includes('text/html')) return null;

      return await response.text();
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }
}

export class HtmlFetcherNotConnectedError extends AppError {
  constructor(integrationNote: string) {
    super(`Browser-automation fetch is not connected yet: ${integrationNote}`, 'HTML_FETCHER_NOT_CONNECTED');
    this.name = 'HtmlFetcherNotConnectedError';
  }
}

/**
 * Fallback strategy for JS-rendered sites where the primary HTTP fetch
 * returns no usable content (docs/02-technical-architecture.md names
 * Playwright for exactly this). Not wired up in this phase — installing
 * and verifying real headless-browser automation without a concrete
 * failing target to test against isn't a risk worth taking silently
 * (the same reasoning applied to the Phase 3 search sources). Composed
 * with `HttpHtmlFetcher` via `CompositeHtmlFetcher` below, so this being
 * unconnected degrades gracefully rather than blocking research for
 * every site that doesn't actually need it.
 */
export class PlaywrightHtmlFetcher implements HtmlFetcher {
  async fetch(): Promise<string | null> {
    throw new HtmlFetcherNotConnectedError(
      'Playwright browser automation has not been installed/wired up yet.',
    );
  }
}

/** Tries `primary` first; only falls back if it returned nothing usable. A failing/unconnected fallback is logged and treated as "page unavailable", not a hard error. */
export class CompositeHtmlFetcher implements HtmlFetcher {
  constructor(
    private readonly primary: HtmlFetcher,
    private readonly fallback: HtmlFetcher,
  ) {}

  async fetch(url: string): Promise<string | null> {
    const primaryResult = await this.primary.fetch(url);
    if (primaryResult && primaryResult.trim() !== '') {
      return primaryResult;
    }

    try {
      return await this.fallback.fetch(url);
    } catch (error) {
      logger.warn('Website Research Fallback Unavailable', {
        url,
        message: error instanceof Error ? error.message : String(error),
      });
      return null;
    }
  }
}
