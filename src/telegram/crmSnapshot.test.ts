import { describe, expect, it } from 'vitest';
import { FakeWorksheet } from '../googleSheets/testUtils';
import { GoogleSheetsUpsertService } from '../googleSheets/upsertService';
import { computeCrmSnapshot } from './crmSnapshot';

describe('computeCrmSnapshot', () => {
  it('reports the current Needs Review backlog and lists each company by name', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await upsertService.upsert({ companyName: 'Acme', website: 'https://acme.com', country: 'USA' }, { status: 'Needs Review' });
    await upsertService.upsert({ companyName: 'Globex', website: 'https://globex.com', country: 'USA' }, { status: 'Qualified' });

    const snapshot = await computeCrmSnapshot(upsertService);

    expect(snapshot.needsReviewCount).toBe(1);
    expect(snapshot.manualReviewAlerts).toEqual([{ companyName: 'Acme', rootDomain: 'acme.com', reason: 'Status: Needs Review' }]);
  });

  it('surfaces a Waiting Reply/Follow-up Sent company whose Email Status is Needs Review, even though Status is unchanged', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await upsertService.upsert(
      { companyName: 'Acme', website: 'https://acme.com', country: 'USA' },
      { status: 'Waiting Reply', emailStatus: 'Needs Review' },
    );

    const snapshot = await computeCrmSnapshot(upsertService);

    expect(snapshot.manualReviewAlerts).toEqual([{ companyName: 'Acme', rootDomain: 'acme.com', reason: 'Follow-up needs review' }]);
  });

  it('lists the most recently qualified companies first, capped to the given limit', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await upsertService.upsert({ companyName: 'Oldest', website: 'https://oldest.com', country: 'USA' }, { status: 'Qualified' }, new Date(2026, 6, 1));
    await upsertService.upsert({ companyName: 'Middle', website: 'https://middle.com', country: 'USA' }, { status: 'Qualified' }, new Date(2026, 6, 5));
    await upsertService.upsert({ companyName: 'Newest', website: 'https://newest.com', country: 'USA' }, { status: 'Qualified' }, new Date(2026, 6, 10));

    const snapshot = await computeCrmSnapshot(upsertService, 2);

    expect(snapshot.topQualifiedCompanies).toEqual([
      { companyName: 'Newest', rootDomain: 'newest.com' },
      { companyName: 'Middle', rootDomain: 'middle.com' },
    ]);
  });

  it('returns an empty snapshot when nothing needs attention', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);

    const snapshot = await computeCrmSnapshot(upsertService);

    expect(snapshot).toEqual({ needsReviewCount: 0, manualReviewAlerts: [], topQualifiedCompanies: [] });
  });
});
