import { describe, expect, it } from 'vitest';
import { FakeWorksheet } from '../googleSheets/testUtils';
import { GoogleSheetsUpsertService } from '../googleSheets/upsertService';
import type { CompanyRecord } from '../types/company';
import type { DecisionMakerCandidate, DecisionMakerSource } from './types';
import { findDecisionMakerForCompany, runDecisionMakerDiscovery } from './decisionMakerDiscoveryEngine';

const NOW = new Date(2026, 6, 12);

class FakeSource implements DecisionMakerSource {
  constructor(
    readonly name: string,
    private readonly result: DecisionMakerCandidate | null | (() => Promise<DecisionMakerCandidate | null>),
  ) {}
  async find(_record: CompanyRecord): Promise<DecisionMakerCandidate | null> {
    return typeof this.result === 'function' ? this.result() : this.result;
  }
}

class FailingSource implements DecisionMakerSource {
  readonly name = 'Broken Source';
  async find(): Promise<DecisionMakerCandidate | null> {
    throw new Error('source unavailable');
  }
}

const CANDIDATE: DecisionMakerCandidate = {
  name: 'Jane Smith',
  role: 'CEO',
  businessEmail: 'jane@acme.com',
  businessEmailSource: 'Team Page',
  linkedIn: '',
  confidence: 'High',
};

describe('findDecisionMakerForCompany', () => {
  it('returns the first source that finds a candidate', async () => {
    const sources = [new FakeSource('First', null), new FakeSource('Second', CANDIDATE)];
    const result = await findDecisionMakerForCompany({} as CompanyRecord, { sources });
    expect(result.candidate).toEqual(CANDIDATE);
    expect(result.sourceErrors).toEqual([]);
  });

  it('logs a failing source and tries the next one in priority order', async () => {
    const sources = [new FailingSource(), new FakeSource('Second', CANDIDATE)];
    const result = await findDecisionMakerForCompany({} as CompanyRecord, { sources });
    expect(result.candidate).toEqual(CANDIDATE);
    expect(result.sourceErrors).toEqual([{ source: 'Broken Source', message: 'source unavailable' }]);
  });

  it('returns null when every source is exhausted without a candidate', async () => {
    const sources = [new FakeSource('First', null), new FakeSource('Second', null)];
    const result = await findDecisionMakerForCompany({} as CompanyRecord, { sources });
    expect(result.candidate).toBeNull();
  });
});

describe('runDecisionMakerDiscovery', () => {
  it('updates the CRM for a company where a decision maker is found', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await upsertService.upsert({ companyName: 'Acme', website: 'https://acme.com', country: 'USA' }, { status: 'Qualified' }, NOW);

    const result = await runDecisionMakerDiscovery({ sources: [new FakeSource('Company Website', CANDIDATE)] }, upsertService, NOW);

    expect(result.totalPending).toBe(1);
    expect(result.foundCount).toBe(1);
    expect(result.needsReviewCount).toBe(0);

    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.decisionMaker).toBe('Jane Smith');
    expect(acme.role).toBe('CEO');
    expect(acme.businessEmail).toBe('jane@acme.com');
    expect(acme.status).toBe('Qualified'); // Decision Maker Discovery doesn't change Status on success
    expect(acme.aiNotes).toContain('found Jane Smith (CEO)');
    expect(acme.aiNotes).toContain('Confidence: High');
    expect(acme.aiNotes).toContain('Email found via Team Page');
  });

  it('marks the company Needs Review and continues when no source finds a reliable decision maker', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await upsertService.upsert({ companyName: 'Acme', website: 'https://acme.com', country: 'USA' }, { status: 'Qualified' }, NOW);
    await upsertService.upsert({ companyName: 'Globex', website: 'https://globex.com', country: 'USA' }, { status: 'Qualified' }, NOW);

    const result = await runDecisionMakerDiscovery(
      { sources: [new FakeSource('Company Website', null)] },
      upsertService,
      NOW,
    );

    expect(result.totalPending).toBe(2);
    expect(result.needsReviewCount).toBe(2);
    expect(result.foundCount).toBe(0);

    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.status).toBe('Needs Review');
    expect(acme.aiNotes).toContain('no reliable decision maker found');
  });

  it('only processes Qualified companies with no decision maker/business email on file yet', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await upsertService.upsert({ companyName: 'Acme', website: 'https://acme.com', country: 'USA' }, { status: 'Qualified' }, NOW);
    await upsertService.upsert(
      { companyName: 'Globex', website: 'https://globex.com', country: 'USA' },
      { status: 'Qualified', businessEmail: 'contact@globex.com' }, // already has one
      NOW,
    );
    await upsertService.upsert({ companyName: 'Initech', website: 'https://initech.com', country: 'USA' }, { status: 'New' }, NOW); // not qualified yet

    const result = await runDecisionMakerDiscovery({ sources: [new FakeSource('Company Website', CANDIDATE)] }, upsertService, NOW);

    expect(result.totalPending).toBe(1); // only Acme
  });

  it('continues processing remaining companies when a source throws for one of them', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await upsertService.upsert({ companyName: 'Acme', website: 'https://acme.com', country: 'USA' }, { status: 'Qualified' }, NOW);
    await upsertService.upsert({ companyName: 'Globex', website: 'https://globex.com', country: 'USA' }, { status: 'Qualified' }, NOW);

    const result = await runDecisionMakerDiscovery({ sources: [new FailingSource()] }, upsertService, NOW);

    expect(result.totalPending).toBe(2);
    expect(result.needsReviewCount).toBe(2); // both fail to find anyone (source always throws) -> Needs Review
    expect(result.sourceErrors).toHaveLength(2);
    expect(result.sourceErrors.every((e) => e.source === 'Broken Source' && e.message === 'source unavailable')).toBe(true);
  });
});
