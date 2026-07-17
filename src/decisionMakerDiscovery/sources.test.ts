import { describe, expect, it } from 'vitest';
import type { AiProviderClient } from '../ai/aiProvider';
import { createNewCompanyRecord } from '../googleSheets/newCompanyRecord';
import type { HtmlFetcher } from '../websiteResearch/htmlFetcher';
import {
  buildConfiguredDecisionMakerSources,
  DecisionMakerSourceNotConnectedError,
  LinkedInDecisionMakerSource,
  WebsiteTeamPageSource,
} from './sources';

const NOW = new Date(2026, 6, 12);
const ROLE_PRIORITY = ['Founder', 'Co-Founder', 'CEO', 'Owner', 'Managing Director', 'Director', 'CTO', 'COO', 'Head of Operations', 'General Contact'];

function record(overrides: Partial<ReturnType<typeof createNewCompanyRecord>> = {}) {
  return {
    ...createNewCompanyRecord({ companyName: 'Acme', website: 'https://acme.com', country: 'USA', rootDomain: 'acme.com' }, NOW),
    ...overrides,
  };
}

class MapHtmlFetcher implements HtmlFetcher {
  constructor(private readonly pages: Record<string, string | null>) {}
  async fetch(url: string): Promise<string | null> {
    return this.pages[url] ?? null;
  }
}

class FakeAiProvider implements AiProviderClient {
  public lastPrompt = '';
  constructor(private readonly response: string) {}
  async generate(prompt: string): Promise<string> {
    this.lastPrompt = prompt;
    return this.response;
  }
}

describe('LinkedInDecisionMakerSource', () => {
  it('throws DecisionMakerSourceNotConnectedError until it is wired up', async () => {
    await expect(new LinkedInDecisionMakerSource().find(record())).rejects.toThrow(DecisionMakerSourceNotConnectedError);
  });
});

describe('WebsiteTeamPageSource', () => {
  it('finds a decision maker on a linked team page, selected by role priority, with email source labeled', async () => {
    const homepage = '<html><body><p>Acme builds robots.</p><a href="/team">Our Team</a></body></html>';
    const teamPage = '<html><body><p>Founder and CEO Jane Smith leads product. Reach her at jane@acme.com.</p></body></html>';
    const fetchHtml = new MapHtmlFetcher({ 'https://acme.com': homepage, 'https://acme.com/team': teamPage });
    const aiProvider = new FakeAiProvider(
      JSON.stringify({ people: [{ name: 'Jane Smith', role: 'Founder and CEO', businessEmail: 'jane@acme.com', foundOn: 'Team' }] }),
    );

    const source = new WebsiteTeamPageSource(fetchHtml, aiProvider, ROLE_PRIORITY);
    const result = await source.find(record());

    expect(result).toEqual({
      name: 'Jane Smith',
      role: 'Founder and CEO',
      businessEmail: 'jane@acme.com',
      businessEmailSource: 'Team Page',
      linkedIn: '',
      confidence: 'High',
    });
    expect(aiProvider.lastPrompt).toContain('every distinct named individual');
  });

  it('picks the highest role-priority match among several people found', async () => {
    const homepage = '<html><body><p>Acme builds robots.</p></body></html>';
    const fetchHtml = new MapHtmlFetcher({ 'https://acme.com': homepage });
    const aiProvider = new FakeAiProvider(
      JSON.stringify({
        people: [
          { name: 'Bob Jones', role: 'Sales Manager', businessEmail: '', foundOn: 'Home' },
          { name: 'Jane Smith', role: 'Founder', businessEmail: '', foundOn: 'Home' },
        ],
      }),
    );

    const source = new WebsiteTeamPageSource(fetchHtml, aiProvider, ROLE_PRIORITY);
    const result = await source.find(record());

    expect(result?.name).toBe('Jane Smith');
    expect(result?.confidence).toBe('Medium'); // role matched, no email
    expect(result?.businessEmailSource).toBe(''); // no email found -> no source recorded
  });

  it('labels an email found on the Contact page as "Contact Page"', async () => {
    const homepage = '<html><body><p>Acme builds robots.</p></body></html>';
    const fetchHtml = new MapHtmlFetcher({ 'https://acme.com': homepage });
    const aiProvider = new FakeAiProvider(
      JSON.stringify({ people: [{ name: 'Jane Smith', role: 'CEO', businessEmail: 'jane@acme.com', foundOn: 'Contact' }] }),
    );

    const source = new WebsiteTeamPageSource(fetchHtml, aiProvider, ROLE_PRIORITY);
    const result = await source.find(record());

    expect(result?.businessEmailSource).toBe('Contact Page');
  });

  it('returns null when the homepage cannot be fetched', async () => {
    const fetchHtml = new MapHtmlFetcher({});
    const source = new WebsiteTeamPageSource(fetchHtml, new FakeAiProvider('{}'), ROLE_PRIORITY);
    expect(await source.find(record())).toBeNull();
  });

  it('returns null when no page has usable content', async () => {
    const fetchHtml = new MapHtmlFetcher({ 'https://acme.com': '<html><body></body></html>' });
    const source = new WebsiteTeamPageSource(fetchHtml, new FakeAiProvider('{}'), ROLE_PRIORITY);
    expect(await source.find(record())).toBeNull();
  });

  it('returns null when the AI finds no named individual', async () => {
    const homepage = '<html><body><p>Acme builds robots for logistics companies.</p></body></html>';
    const fetchHtml = new MapHtmlFetcher({ 'https://acme.com': homepage });
    const aiProvider = new FakeAiProvider(JSON.stringify({ people: [] }));
    const source = new WebsiteTeamPageSource(fetchHtml, aiProvider, ROLE_PRIORITY);
    expect(await source.find(record())).toBeNull();
  });
});

describe('buildConfiguredDecisionMakerSources', () => {
  it('builds sources in the configured priority order', () => {
    const sources = buildConfiguredDecisionMakerSources(['LinkedIn', 'Company Website'], {
      fetchHtml: new MapHtmlFetcher({}),
      aiProvider: new FakeAiProvider('{}'),
      rolePriority: ROLE_PRIORITY,
    });
    expect(sources.map((s) => s.name)).toEqual(['LinkedIn', 'Company Website']);
  });

  it('throws a clear error for an unrecognized source name', () => {
    expect(() =>
      buildConfiguredDecisionMakerSources(['Crunchbase'], {
        fetchHtml: new MapHtmlFetcher({}),
        aiProvider: new FakeAiProvider('{}'),
        rolePriority: ROLE_PRIORITY,
      }),
    ).toThrow(/Unknown decision maker source "Crunchbase"/);
  });
});
