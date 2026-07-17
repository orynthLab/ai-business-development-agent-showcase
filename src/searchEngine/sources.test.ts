import { describe, expect, it } from 'vitest';
import { buildConfiguredSources, SearchSourceNotConnectedError } from './sources';

describe('buildConfiguredSources', () => {
  it('builds one source per configured name, in order', () => {
    const sources = buildConfiguredSources(['Google Search', 'Product Hunt']);
    expect(sources.map((s) => s.name)).toEqual(['Google Search', 'Product Hunt']);
  });

  it('throws a clear error for an unrecognized source name (e.g. a typo, or LinkedIn re-added by mistake)', () => {
    expect(() => buildConfiguredSources(['LinkedIn'])).toThrow(/Unknown search source "LinkedIn"/);
  });

  it('every built-in source throws SearchSourceNotConnectedError until it is wired up', async () => {
    const sources = buildConfiguredSources(['Google Search', 'Clutch', 'Product Hunt', 'Wellfound', 'Y Combinator Directory']);
    for (const source of sources) {
      await expect(source.discover({ region: 'United States', companyType: 'SaaS Company' })).rejects.toThrow(
        SearchSourceNotConnectedError,
      );
    }
  });
});
