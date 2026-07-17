import { describe, expect, it } from 'vitest';
import { createNewCompanyRecord } from './newCompanyRecord';

describe('createNewCompanyRecord', () => {
  it('applies documented defaults for every not-yet-known column', () => {
    const now = new Date(2026, 6, 12);
    const record = createNewCompanyRecord(
      { companyName: 'Acme Robotics', website: 'https://acme.com', country: 'United States', rootDomain: 'acme.com' },
      now,
    );

    expect(record.status).toBe('New');
    expect(record.manualAction).toBe('None');
    expect(record.emailCount).toBe(0);
    expect(record.timesFound).toBe(1);
    expect(record.firstFound).toBe('2026-07-12');
    expect(record.lastSeen).toBe('2026-07-12');
    expect(record.leadScore).toBeNull();
    expect(record.priority).toBeNull();
    expect(record.tags).toEqual([]);
    expect(record.userNotes).toBe('');
    expect(record.aiNotes).toBe('');
    expect(record.industry).toBe('');
    expect(record.employeeRange).toBe('');
  });

  it('carries through optional discovery fields when provided', () => {
    const record = createNewCompanyRecord(
      {
        companyName: 'Acme Robotics',
        website: 'https://acme.com',
        country: 'United States',
        rootDomain: 'acme.com',
        industry: 'Logistics',
        employeeRange: '11-50',
      },
      new Date(2026, 6, 12),
    );

    expect(record.industry).toBe('Logistics');
    expect(record.employeeRange).toBe('11-50');
  });
});
