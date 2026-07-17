// Search sources, per docs/03-search-engine-company-discovery.md's
// configurable priority list. Each source is a small adapter behind one
// interface — which sources run, and in what order, is entirely driven
// by `config/search-sources.json`, never hardcoded here.
//
// IMPORTANT — flagged honestly rather than silently invented: none of the
// source documents specify *how* Google Search, Clutch, Product Hunt,
// Wellfound, or the Y Combinator Directory are actually meant to be
// queried (official API vs. scraping vs. a third-party SERP provider),
// and several of them (Clutch, Wellfound) have no public API at all.
// Building unverified scraping code against live third-party sites this
// session — with no credentials, no way to test against their real
// markup, and real ToS considerations for at least one of them — isn't a
// risk worth taking silently. Each adapter below is fully wired into the
// discovery pipeline and documents exactly what it needs; until that's
// configured, it throws a `SearchSourceNotConnectedError`, which the
// discovery engine treats exactly like any other source outage: log it,
// skip that source, continue with the rest (docs/03, error handling).

import { AppError } from '../core/errors';
import type { DiscoveryCriteria, RawCandidate } from './types';

export class SearchSourceNotConnectedError extends AppError {
  constructor(sourceName: string, integrationNote: string) {
    super(
      `Search source "${sourceName}" is not connected yet: ${integrationNote}`,
      'SEARCH_SOURCE_NOT_CONNECTED',
    );
    this.name = 'SearchSourceNotConnectedError';
  }
}

export interface SearchSource {
  readonly name: string;
  discover(criteria: DiscoveryCriteria): Promise<RawCandidate[]>;
}

class NotConnectedSource implements SearchSource {
  constructor(
    readonly name: string,
    private readonly integrationNote: string,
  ) {}

  async discover(): Promise<RawCandidate[]> {
    throw new SearchSourceNotConnectedError(this.name, this.integrationNote);
  }
}

export function createGoogleSearchSource(): SearchSource {
  return new NotConnectedSource(
    'Google Search',
    'requires a Google Programmable Search Engine (Custom Search JSON API key + Search Engine ID) or a third-party SERP API — no source document names which.',
  );
}

export function createClutchSource(): SearchSource {
  return new NotConnectedSource(
    'Clutch',
    'Clutch has no public API; listing data would need to come from a scraping strategy that respects Clutch\'s terms of service, which hasn\'t been decided yet.',
  );
}

export function createProductHuntSource(): SearchSource {
  return new NotConnectedSource(
    'Product Hunt',
    'requires a Product Hunt API v2 developer token (GraphQL API at api.producthunt.com/v2/api/graphql).',
  );
}

export function createWellfoundSource(): SearchSource {
  return new NotConnectedSource(
    'Wellfound',
    'Wellfound (AngelList Talent) has no public discovery API; a scraping strategy would need to be decided and would need to respect its terms of service.',
  );
}

export function createYCombinatorSource(): SearchSource {
  return new NotConnectedSource(
    'Y Combinator Directory',
    'the public company directory has no documented API; a scraping strategy would need to be decided.',
  );
}

const SOURCE_FACTORIES: Record<string, () => SearchSource> = {
  'Google Search': createGoogleSearchSource,
  Clutch: createClutchSource,
  'Product Hunt': createProductHuntSource,
  Wellfound: createWellfoundSource,
  'Y Combinator Directory': createYCombinatorSource,
};

/**
 * Builds the ordered list of active sources from `config/search-sources.json`
 * (docs/03-search-engine-company-discovery.md's priority list). Throws
 * immediately for a name that isn't a recognized source — a typo in the
 * config file should fail loudly, not silently skip a source forever.
 */
export function buildConfiguredSources(searchSourceNames: string[]): SearchSource[] {
  return searchSourceNames.map((name) => {
    const factory = SOURCE_FACTORIES[name];
    if (!factory) {
      throw new AppError(
        `Unknown search source "${name}" in config/search-sources.json. Recognized sources: ${Object.keys(SOURCE_FACTORIES).join(', ')}.`,
        'UNKNOWN_SEARCH_SOURCE',
      );
    }
    return factory();
  });
}
