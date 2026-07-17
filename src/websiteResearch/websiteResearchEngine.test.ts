import { describe, expect, it } from 'vitest';
import type { AiProviderClient } from '../ai/aiProvider';
import { FakeWorksheet } from '../googleSheets/testUtils';
import { GoogleSheetsUpsertService } from '../googleSheets/upsertService';
import type { HtmlFetcher } from './htmlFetcher';
import { researchCompany, runWebsiteResearch } from './websiteResearchEngine';

const NOW = new Date(2026, 6, 12); // 2026-07-12

const HOMEPAGE = '<html><body><h1>Acme</h1><p>We build warehouse robots.</p><a href="/contact">Contact</a></body></html>';
const CONTACT_PAGE = '<html><body><p>Reach us at hello@acme.com.</p></body></html>';

const WELL_FORMED_SUMMARY = `## What They Do
Acme builds warehouse robots for logistics companies.

## Who They Serve
Mid-size logistics companies.

## Products & Services
- Autonomous picking robots

## Notable Signals
- Still relies on manual inventory tracking`;

const VALID_AI_RESPONSE = JSON.stringify({
  businessSummary: WELL_FORMED_SUMMARY,
  detectedProblems: 'Still relies on manual inventory tracking.',
  websiteQualitySignal: 'Modern',
});

class MapHtmlFetcher implements HtmlFetcher {
  constructor(private readonly pages: Record<string, string | null>) {}
  async fetch(url: string): Promise<string | null> {
    return this.pages[url] ?? null;
  }
}

class FakeAiProvider implements AiProviderClient {
  public lastPrompt = '';
  constructor(private readonly response: string | (() => Promise<string>)) {}
  async generate(prompt: string): Promise<string> {
    this.lastPrompt = prompt;
    return typeof this.response === 'function' ? this.response() : this.response;
  }
}

describe('researchCompany', () => {
  it('succeeds on the first attempt when the homepage and AI summary both succeed', async () => {
    const fetchHtml = new MapHtmlFetcher({ 'https://acme.com': HOMEPAGE, 'https://acme.com/contact': CONTACT_PAGE });
    const aiProvider = new FakeAiProvider(VALID_AI_RESPONSE);

    const outcome = await researchCompany('https://acme.com', { fetchHtml, aiProvider }, NOW);

    expect(outcome.kind).toBe('researched');
    if (outcome.kind === 'researched') {
      expect(outcome.record.businessSummary).toBe(WELL_FORMED_SUMMARY);
      expect(outcome.record.websiteQualitySignal).toBe('Modern');
      expect(outcome.record.pagesVisited).toEqual(['Home', 'Contact']);
      expect(outcome.record.researchedAt).toBe('2026-07-12');
    }
    expect(aiProvider.lastPrompt).toContain('We build warehouse robots.');
    expect(aiProvider.lastPrompt).toContain('Reach us at hello@acme.com.');
  });

  it('retries once when the homepage cannot be fetched, then succeeds', async () => {
    let homepageCallCount = 0;
    const fetchHtml: HtmlFetcher = {
      async fetch(url) {
        if (url !== 'https://acme.com') return null; // no subpages needed for this test
        homepageCallCount++;
        return homepageCallCount === 1 ? null : HOMEPAGE;
      },
    };
    const aiProvider = new FakeAiProvider(VALID_AI_RESPONSE);

    const outcome = await researchCompany('https://acme.com', { fetchHtml, aiProvider }, NOW);

    expect(outcome.kind).toBe('researched');
    expect(homepageCallCount).toBe(2); // first attempt fails, second (the retry) succeeds
  });

  it('marks Needs Review with a reason after both attempts fail', async () => {
    const fetchHtml = new MapHtmlFetcher({});
    const aiProvider = new FakeAiProvider(VALID_AI_RESPONSE);

    const outcome = await researchCompany('https://acme.com', { fetchHtml, aiProvider }, NOW);

    expect(outcome).toEqual({
      kind: 'needs-review',
      reason: 'Website unreachable or could not be summarized after one retry.',
    });
  });

  it('marks Needs Review when the AI response cannot be parsed, even though the fetch succeeded', async () => {
    const fetchHtml = new MapHtmlFetcher({ 'https://acme.com': HOMEPAGE });
    const aiProvider = new FakeAiProvider('not valid json');

    const outcome = await researchCompany('https://acme.com', { fetchHtml, aiProvider }, NOW);

    expect(outcome.kind).toBe('needs-review');
  });

  it('never invents an observation when no page has usable text', async () => {
    const fetchHtml = new MapHtmlFetcher({ 'https://acme.com': '<html><body></body></html>' });
    const aiProvider = new FakeAiProvider(VALID_AI_RESPONSE);

    const outcome = await researchCompany('https://acme.com', { fetchHtml, aiProvider }, NOW);

    expect(outcome.kind).toBe('needs-review');
  });
});

describe('runWebsiteResearch', () => {
  it('researches every New company and writes the summary back via the Upsert Service', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await upsertService.upsert({ companyName: 'Acme', website: 'https://acme.com', country: 'USA' }, {}, NOW);
    await upsertService.upsert(
      { companyName: 'Globex', website: 'https://globex.com', country: 'USA' },
      { status: 'Qualified' }, // not pending research
      NOW,
    );

    const fetchHtml = new MapHtmlFetcher({ 'https://acme.com': HOMEPAGE });
    const aiProvider = new FakeAiProvider(VALID_AI_RESPONSE);

    const result = await runWebsiteResearch({ fetchHtml, aiProvider }, upsertService, NOW);

    expect(result.totalPending).toBe(1);
    expect(result.researchedCount).toBe(1);
    expect(result.needsReviewCount).toBe(0);

    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.businessSummary).toBe(WELL_FORMED_SUMMARY);
    expect(acme.status).toBe('New'); // Website Research does not change Status on success — Business Analysis does
    expect(acme.aiNotes).toContain('Website researched. Site quality: Modern.');
  });

  it('marks a company Needs Review and continues the run when research fails', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await upsertService.upsert({ companyName: 'Acme', website: 'https://acme.com', country: 'USA' }, {}, NOW);
    await upsertService.upsert({ companyName: 'Globex', website: 'https://globex.com', country: 'USA' }, {}, NOW);

    const fetchHtml = new MapHtmlFetcher({ 'https://acme.com': HOMEPAGE }); // globex.com fetch fails (not in map)
    const aiProvider = new FakeAiProvider(VALID_AI_RESPONSE);

    const result = await runWebsiteResearch({ fetchHtml, aiProvider }, upsertService, NOW);

    expect(result.totalPending).toBe(2);
    expect(result.researchedCount).toBe(1);
    expect(result.needsReviewCount).toBe(1);

    const globex = (await upsertService.findByRootDomain('globex.com'))!.record;
    expect(globex.status).toBe('Needs Review');
    expect(globex.aiNotes).toContain('Website research failed:');
  });

  it('isolates an unexpected per-company error and continues with the rest of the run', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await upsertService.upsert({ companyName: 'Acme', website: 'https://acme.com', country: 'USA' }, {}, NOW);
    await upsertService.upsert({ companyName: 'Globex', website: 'https://globex.com', country: 'USA' }, {}, NOW);

    const throwingFetcher: HtmlFetcher = {
      async fetch(url: string) {
        if (url === 'https://acme.com') throw new Error('unexpected crash');
        return '<html><body><p>Globex provides logistics management software.</p></body></html>';
      },
    };
    const aiProvider = new FakeAiProvider(VALID_AI_RESPONSE);

    const result = await runWebsiteResearch({ fetchHtml: throwingFetcher, aiProvider }, upsertService, NOW);

    expect(result.errors).toEqual([{ rootDomain: 'acme.com', message: 'unexpected crash' }]);
    expect(result.researchedCount).toBe(1); // globex still gets researched
  });
});

describe('researchCompany — content cleaning and limits (project-owner refinements)', () => {
  it('strips cookie-banner and footer boilerplate before it ever reaches the AI prompt', async () => {
    const noisyHomepage = `
      <html><body>
        <div id="cookie-banner">We use cookies to improve your experience. Accept</div>
        <h1>Acme</h1>
        <p>We build warehouse robots for logistics companies.</p>
        <footer>© 2026 Acme Inc. All rights reserved.</footer>
      </body></html>
    `;
    const fetchHtml = new MapHtmlFetcher({ 'https://acme.com': noisyHomepage });
    const aiProvider = new FakeAiProvider(VALID_AI_RESPONSE);

    await researchCompany('https://acme.com', { fetchHtml, aiProvider }, NOW);

    expect(aiProvider.lastPrompt).toContain('We build warehouse robots for logistics companies.');
    expect(aiProvider.lastPrompt).not.toMatch(/cookie/i);
    expect(aiProvider.lastPrompt).not.toMatch(/all rights reserved/i);
  });

  it('never fetches more subpages than maxPages allows', async () => {
    const homepageWithManyLinks = `
      <html><body>
        <p>Acme builds warehouse robots.</p>
        <a href="/about">About</a>
        <a href="/services">Services</a>
        <a href="/contact">Contact</a>
      </body></html>
    `;
    const fetchedUrls: string[] = [];
    const fetchHtml: HtmlFetcher = {
      async fetch(url) {
        fetchedUrls.push(url);
        if (url === 'https://acme.com') return homepageWithManyLinks;
        return '<html><body><p>Subpage content.</p></body></html>';
      },
    };
    const aiProvider = new FakeAiProvider(VALID_AI_RESPONSE);

    // maxPages: 2 => Home + at most 1 subpage.
    await researchCompany('https://acme.com', { fetchHtml, aiProvider, maxPages: 2 }, NOW);

    expect(fetchedUrls).toHaveLength(2); // homepage + exactly one subpage, not all three
  });

  it('caps combined content size at maxContentChars before building the prompt', async () => {
    const longHomepage = `<html><body><p>${'Acme builds warehouse robots. '.repeat(50)}</p></body></html>`;
    const fetchHtml = new MapHtmlFetcher({ 'https://acme.com': longHomepage });
    const aiProvider = new FakeAiProvider(VALID_AI_RESPONSE);

    await researchCompany('https://acme.com', { fetchHtml, aiProvider, maxContentChars: 50 }, NOW);

    const homeSection = aiProvider.lastPrompt.split('--- Home page ---\n')[1]?.split('\n\n')[0] ?? '';
    expect(homeSection.length).toBeLessThanOrEqual(50);
  });
});
