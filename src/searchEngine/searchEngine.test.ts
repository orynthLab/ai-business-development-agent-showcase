import { describe, expect, it } from 'vitest';
import type { DiscoveryConfig } from '../config/schema';
import { FakeWorksheet } from '../googleSheets/testUtils';
import { GoogleSheetsUpsertService } from '../googleSheets/upsertService';
import { runDiscovery } from './searchEngine';
import type { SearchSource } from './sources';
import type { DiscoveryCriteria, RawCandidate } from './types';

const NOW = new Date(2026, 6, 12); // 2026-07-12

const baseConfig: DiscoveryConfig = {
  dailyLeadLimit: 2,
  targetCountries: ['United States'],
  companyTypes: ['SaaS Company'],
  industries: [],
  employeeRange: { min: 1, max: 30 },
  searchSources: [],
  exclusions: [],
};

class FakeSource implements SearchSource {
  constructor(
    readonly name: string,
    private readonly candidates: RawCandidate[] | (() => Promise<RawCandidate[]>),
  ) {}

  async discover(_criteria: DiscoveryCriteria): Promise<RawCandidate[]> {
    return typeof this.candidates === 'function' ? this.candidates() : this.candidates;
  }
}

class FailingSource implements SearchSource {
  readonly name = 'Broken Source';
  async discover(): Promise<RawCandidate[]> {
    throw new Error('upstream request failed');
  }
}

function qualifiedCandidate(overrides: Partial<RawCandidate> = {}): RawCandidate {
  return {
    companyName: 'Acme',
    website: 'https://acme.com',
    country: 'United States',
    industry: 'SaaS Company',
    employeeRange: '1-10',
    ...overrides,
  };
}

describe('runDiscovery', () => {
  it('inserts qualified candidates via the Upsert Service and counts them toward the target', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    const source = new FakeSource('Test Source', [qualifiedCandidate()]);

    const result = await runDiscovery([source], upsertService, baseConfig, NOW);

    expect(result.newQualifiedCount).toBe(1);
    expect(result.duplicatesSkipped).toBe(0);
    expect(result.rejectedCount).toBe(0);
    expect(worksheet.rows).toHaveLength(1);
  });

  it('rejects a candidate that fails lightweight qualification without inserting it', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    const source = new FakeSource('Test Source', [qualifiedCandidate({ country: 'Germany' })]);

    const result = await runDiscovery([source], upsertService, baseConfig, NOW);

    expect(result.rejectedCount).toBe(1);
    expect(result.newQualifiedCount).toBe(0);
    expect(worksheet.rows).toHaveLength(0);
  });

  it('counts a re-discovered (duplicate) company separately from new finds, and does not stop the run', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    // Same candidate discovered twice in one run (e.g. two sources report the same company).
    const source = new FakeSource('Test Source', [qualifiedCandidate(), qualifiedCandidate()]);

    const result = await runDiscovery([source], upsertService, { ...baseConfig, dailyLeadLimit: 20 }, NOW);

    expect(result.newQualifiedCount).toBe(1);
    expect(result.duplicatesSkipped).toBe(1);
    expect(worksheet.rows).toHaveLength(1);
  });

  it('logs a source failure and continues with the remaining sources rather than halting the run', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    const sources = [new FailingSource(), new FakeSource('Good Source', [qualifiedCandidate()])];

    const result = await runDiscovery(sources, upsertService, baseConfig, NOW);

    expect(result.sourceErrors).toEqual([{ source: 'Broken Source', message: 'upstream request failed' }]);
    expect(result.newQualifiedCount).toBe(1);
  });

  it('stops once the daily lead limit is reached, without querying remaining sources', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    const firstSource = new FakeSource('First', [
      qualifiedCandidate({ website: 'https://a.com' }),
      qualifiedCandidate({ website: 'https://b.com' }),
    ]);
    let secondSourceCalled = false;
    const secondSource = new FakeSource('Second', async () => {
      secondSourceCalled = true;
      return [qualifiedCandidate({ website: 'https://c.com' })];
    });

    const result = await runDiscovery([firstSource, secondSource], upsertService, { ...baseConfig, dailyLeadLimit: 2 }, NOW);

    expect(result.newQualifiedCount).toBe(2);
    expect(result.targetReached).toBe(true);
    expect(secondSourceCalled).toBe(false);
  });

  it('reports the target as not reached (gracefully, not as an error) when sources run out first', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    const source = new FakeSource('Only Source', [qualifiedCandidate()]);

    const result = await runDiscovery([source], upsertService, { ...baseConfig, dailyLeadLimit: 20 }, NOW);

    expect(result.newQualifiedCount).toBe(1);
    expect(result.targetReached).toBe(false);
    expect(result.sourceErrors).toEqual([]);
  });
});
