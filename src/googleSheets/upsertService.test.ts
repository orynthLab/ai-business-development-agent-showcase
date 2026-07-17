import { describe, expect, it } from 'vitest';
import { toSheetRow } from './sheetMapping';
import { FakeWorksheet } from './testUtils';
import { GoogleSheetsUpsertService } from './upsertService';

const NOW = new Date(2026, 6, 12); // 2026-07-12

describe('GoogleSheetsUpsertService', () => {
  describe('findByRootDomain', () => {
    it('returns null when no row matches', async () => {
      const service = new GoogleSheetsUpsertService(new FakeWorksheet());
      expect(await service.findByRootDomain('acme.com')).toBeNull();
    });

    it('finds a row regardless of scheme/subdomain in the lookup input', async () => {
      const worksheet = new FakeWorksheet();
      const service = new GoogleSheetsUpsertService(worksheet);
      await service.upsert({ companyName: 'Acme', website: 'https://www.acme.com', country: 'USA' }, {}, NOW);

      const found = await service.findByRootDomain('https://careers.acme.com/jobs');
      expect(found?.record.companyName).toBe('Acme');
    });
  });

  describe('upsert — new company', () => {
    it('inserts a new row with documented lifecycle defaults', async () => {
      const worksheet = new FakeWorksheet();
      const service = new GoogleSheetsUpsertService(worksheet);

      const { record, created } = await service.upsert(
        { companyName: 'Acme Robotics', website: 'https://acme.com', country: 'United States', industry: 'Logistics' },
        {},
        NOW,
      );

      expect(created).toBe(true);
      expect(record.rootDomain).toBe('acme.com');
      expect(record.status).toBe('New');
      expect(record.manualAction).toBe('None');
      expect(record.firstFound).toBe('2026-07-12');
      expect(record.lastSeen).toBe('2026-07-12');
      expect(record.timesFound).toBe(1);
      expect(worksheet.rows).toHaveLength(1);
    });

    it('applies provided fields (e.g. from Business Analysis) on insert', async () => {
      const worksheet = new FakeWorksheet();
      const service = new GoogleSheetsUpsertService(worksheet);

      const { record } = await service.upsert(
        { companyName: 'Acme Robotics', website: 'https://acme.com', country: 'United States' },
        { bestMatchingService: 'Workflow Automation', leadScore: 72, priority: 'Good Lead', tags: ['Startup'] },
        NOW,
      );

      expect(record.bestMatchingService).toBe('Workflow Automation');
      expect(record.leadScore).toBe(72);
      expect(record.priority).toBe('Good Lead');
      expect(record.tags).toEqual(['Startup']);
    });
  });

  describe('upsert — duplicate detection', () => {
    it('updates Last Seen and increments Times Found instead of inserting a second row', async () => {
      const worksheet = new FakeWorksheet();
      const service = new GoogleSheetsUpsertService(worksheet);

      await service.upsert({ companyName: 'Acme Robotics', website: 'https://acme.com', country: 'United States' }, {}, NOW);

      const secondRunDate = new Date(2026, 6, 20); // 2026-07-20, a later discovery run
      const { record, created } = await service.upsert(
        { companyName: 'Acme Robotics', website: 'https://www.acme.com', country: 'United States' },
        {},
        secondRunDate,
      );

      expect(created).toBe(false);
      expect(worksheet.rows).toHaveLength(1);
      expect(record.timesFound).toBe(2);
      expect(record.lastSeen).toBe('2026-07-20');
      expect(record.firstFound).toBe('2026-07-12');
    });

    it('never sends a duplicate first email: Email Count is preserved across re-discovery', async () => {
      const worksheet = new FakeWorksheet();
      const service = new GoogleSheetsUpsertService(worksheet);

      await service.upsert(
        { companyName: 'Acme Robotics', website: 'https://acme.com', country: 'United States' },
        { status: 'Waiting Reply', emailCount: 1 },
        NOW,
      );

      const { record } = await service.upsert(
        { companyName: 'Acme Robotics', website: 'https://acme.com', country: 'United States' },
        {},
        new Date(2026, 6, 20),
      );

      expect(record.emailCount).toBe(1);
      expect(record.status).toBe('Waiting Reply');
    });
  });

  describe('upsert — protected columns', () => {
    it('cannot overwrite Manual Action or User Notes (not exposed on UpsertFields at all)', async () => {
      const worksheet = new FakeWorksheet();
      const service = new GoogleSheetsUpsertService(worksheet);

      await service.upsert({ companyName: 'Acme', website: 'https://acme.com', country: 'USA' }, {}, NOW);

      // Simulate the user having set these by hand directly in the sheet.
      worksheet.rows[0].assign({ 'Manual Action': 'Pause', 'User Notes': 'Do not contact until Q3.' });

      const { record } = await service.upsert(
        { companyName: 'Acme', website: 'https://acme.com', country: 'USA' },
        { businessSummary: 'Updated by Website Research.' },
        new Date(2026, 6, 20),
      );

      expect(record.manualAction).toBe('Pause');
      expect(record.userNotes).toBe('Do not contact until Q3.');
      expect(record.businessSummary).toBe('Updated by Website Research.');
    });

    it('merges tags instead of replacing them, and never drops an existing tag', async () => {
      const worksheet = new FakeWorksheet();
      const service = new GoogleSheetsUpsertService(worksheet);

      await service.upsert(
        { companyName: 'Acme', website: 'https://acme.com', country: 'USA' },
        { tags: ['Startup', 'Logistics'] },
        NOW,
      );

      const { record } = await service.upsert(
        { companyName: 'Acme', website: 'https://acme.com', country: 'USA' },
        { tags: ['ai', 'High Value'] },
        new Date(2026, 6, 20),
      );

      expect(record.tags).toEqual(['Startup', 'Logistics', 'ai', 'High Value']);
    });

    it('appends AI Notes as timestamped history, unlike Tags which merge but never lose an entry', async () => {
      const worksheet = new FakeWorksheet();
      const service = new GoogleSheetsUpsertService(worksheet);

      await service.upsert(
        { companyName: 'Acme', website: 'https://acme.com', country: 'USA' },
        { aiNotes: 'Website researched.' },
        NOW,
      );

      const { record } = await service.upsert(
        { companyName: 'Acme', website: 'https://acme.com', country: 'USA' },
        { aiNotes: 'Follow-up sent.' },
        new Date(2026, 6, 20),
      );

      expect(record.aiNotes).toBe(`[${NOW.toISOString()}] Website researched.\n[${new Date(2026, 6, 20).toISOString()}] Follow-up sent.`);
    });

    it('leaves AI Notes untouched when a call passes no aiNotes field at all', async () => {
      const worksheet = new FakeWorksheet();
      const service = new GoogleSheetsUpsertService(worksheet);

      await service.upsert(
        { companyName: 'Acme', website: 'https://acme.com', country: 'USA' },
        { aiNotes: 'Website researched.' },
        NOW,
      );

      const { record } = await service.upsert(
        { companyName: 'Acme', website: 'https://acme.com', country: 'USA' },
        {},
        new Date(2026, 6, 20),
      );

      expect(record.aiNotes).toBe(`[${NOW.toISOString()}] Website researched.`);
    });
  });

  describe('upsert — profile refresh vs. outreach-history protection', () => {
    it('refreshes Company Name, Website, Country, Industry, and Employee Range on re-discovery', async () => {
      const worksheet = new FakeWorksheet();
      const service = new GoogleSheetsUpsertService(worksheet);

      await service.upsert(
        { companyName: 'Acme Robotics', website: 'https://acme.com', country: 'United States', industry: 'Logistics' },
        {},
        NOW,
      );

      const { record, created } = await service.upsert(
        {
          companyName: 'Acme Robotics Inc.',
          website: 'https://www.acme.com/about',
          country: 'United States',
          industry: 'Supply Chain Software',
          employeeRange: '51-100',
        },
        {},
        new Date(2026, 6, 20),
      );

      expect(created).toBe(false);
      expect(worksheet.rows).toHaveLength(1);
      expect(record.companyName).toBe('Acme Robotics Inc.');
      expect(record.website).toBe('https://www.acme.com/about');
      expect(record.industry).toBe('Supply Chain Software');
      expect(record.employeeRange).toBe('51-100');
    });

    it('keeps the prior Industry/Employee Range when a later discovery run does not report one', async () => {
      const worksheet = new FakeWorksheet();
      const service = new GoogleSheetsUpsertService(worksheet);

      await service.upsert(
        { companyName: 'Acme', website: 'https://acme.com', country: 'USA', industry: 'Logistics', employeeRange: '11-50' },
        {},
        NOW,
      );

      const { record } = await service.upsert(
        { companyName: 'Acme', website: 'https://acme.com', country: 'USA' },
        {},
        new Date(2026, 6, 20),
      );

      expect(record.industry).toBe('Logistics');
      expect(record.employeeRange).toBe('11-50');
    });

    it('never lets a profile refresh touch Manual Action, User Notes, or untouched outreach-history fields', async () => {
      const worksheet = new FakeWorksheet();
      const service = new GoogleSheetsUpsertService(worksheet);

      await service.upsert(
        { companyName: 'Acme', website: 'https://acme.com', country: 'USA' },
        { status: 'Waiting Reply', emailCount: 1, emailStatus: 'Sent', firstContactDate: '2026-07-01' },
        NOW,
      );
      worksheet.rows[0].assign({ 'Manual Action': 'High Priority', 'User Notes': 'Referred by a friend.' });

      const { record } = await service.upsert(
        { companyName: 'Acme Robotics Inc.', website: 'https://acme.com', country: 'USA' },
        {},
        new Date(2026, 6, 20),
      );

      expect(record.companyName).toBe('Acme Robotics Inc.');
      expect(record.manualAction).toBe('High Priority');
      expect(record.userNotes).toBe('Referred by a friend.');
      expect(record.status).toBe('Waiting Reply');
      expect(record.emailCount).toBe(1);
      expect(record.emailStatus).toBe('Sent');
      expect(record.firstContactDate).toBe('2026-07-01');
    });
  });

  it('round-trips cleanly through the real sheet-row serialization (toSheetRow/fromSheetRow), not just in-memory objects', async () => {
    const worksheet = new FakeWorksheet();
    const service = new GoogleSheetsUpsertService(worksheet);

    await service.upsert(
      { companyName: 'Acme', website: 'https://acme.com', country: 'USA' },
      { leadScore: 85, priority: 'High Priority' },
      NOW,
    );

    const rawRow = worksheet.rows[0].toObject();
    expect(rawRow['Lead Score']).toBe('85');
    expect(rawRow['Priority']).toBe('High Priority');
    expect(toSheetRow((await service.findByRootDomain('acme.com'))!.record)).toEqual(rawRow);
  });

  describe('listByStatus', () => {
    it('returns only companies currently in the given status', async () => {
      const worksheet = new FakeWorksheet();
      const service = new GoogleSheetsUpsertService(worksheet);

      await service.upsert({ companyName: 'Acme', website: 'https://acme.com', country: 'USA' }, {}, NOW);
      await service.upsert(
        { companyName: 'Globex', website: 'https://globex.com', country: 'USA' },
        { status: 'Qualified' },
        NOW,
      );

      const newCompanies = await service.listByStatus('New');

      expect(newCompanies).toHaveLength(1);
      expect(newCompanies[0].companyName).toBe('Acme');
    });

    it('returns an empty array when nothing matches', async () => {
      const worksheet = new FakeWorksheet();
      const service = new GoogleSheetsUpsertService(worksheet);

      expect(await service.listByStatus('Replied')).toEqual([]);
    });
  });

  describe('listAll', () => {
    it('returns every company regardless of status', async () => {
      const worksheet = new FakeWorksheet();
      const service = new GoogleSheetsUpsertService(worksheet);

      await service.upsert({ companyName: 'Acme', website: 'https://acme.com', country: 'USA' }, {}, NOW);
      await service.upsert(
        { companyName: 'Globex', website: 'https://globex.com', country: 'USA' },
        { status: 'Qualified' },
        NOW,
      );

      const companies = await service.listAll();

      expect(companies).toHaveLength(2);
      expect(companies.map((c) => c.companyName).sort()).toEqual(['Acme', 'Globex']);
    });

    it('returns an empty array for an empty CRM', async () => {
      const worksheet = new FakeWorksheet();
      const service = new GoogleSheetsUpsertService(worksheet);

      expect(await service.listAll()).toEqual([]);
    });
  });

  describe('updateFields', () => {
    it('updates an existing company by root domain without needing a NewCompanyCandidate', async () => {
      const worksheet = new FakeWorksheet();
      const service = new GoogleSheetsUpsertService(worksheet);

      await service.upsert({ companyName: 'Acme', website: 'https://acme.com', country: 'USA' }, {}, NOW);

      const record = await service.updateFields('acme.com', { businessSummary: 'Builds warehouse robots.' }, NOW);

      expect(record.businessSummary).toBe('Builds warehouse robots.');
      expect(worksheet.rows).toHaveLength(1);
    });

    it('throws a clear error when the company does not exist yet', async () => {
      const worksheet = new FakeWorksheet();
      const service = new GoogleSheetsUpsertService(worksheet);

      await expect(service.updateFields('unknown.com', { businessSummary: 'x' })).rejects.toThrow(/No CRM row found/);
    });

    it('applies the same tag-merge and AI-Notes-append semantics as upsert', async () => {
      const worksheet = new FakeWorksheet();
      const service = new GoogleSheetsUpsertService(worksheet);

      await service.upsert(
        { companyName: 'Acme', website: 'https://acme.com', country: 'USA' },
        { tags: ['Startup'], aiNotes: 'Discovered.' },
        NOW,
      );

      const record = await service.updateFields(
        'acme.com',
        { tags: ['ai'], aiNotes: 'Website researched.' },
        new Date(2026, 6, 20),
      );

      expect(record.tags).toEqual(['Startup', 'ai']);
      expect(record.aiNotes).toBe(`[${NOW.toISOString()}] Discovered.\n[${new Date(2026, 6, 20).toISOString()}] Website researched.`);
    });
  });
});
