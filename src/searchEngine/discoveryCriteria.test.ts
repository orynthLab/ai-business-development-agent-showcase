import { describe, expect, it } from 'vitest';
import { pickDiscoveryCriteria } from './discoveryCriteria';

const config = {
  targetCountries: ['United States', 'Canada', 'United Kingdom'],
  companyTypes: ['SaaS Company', 'AI Startup'],
};

describe('pickDiscoveryCriteria', () => {
  it('is deterministic for the same calendar day', () => {
    const a = pickDiscoveryCriteria(config, new Date(2026, 6, 12, 8, 0));
    const b = pickDiscoveryCriteria(config, new Date(2026, 6, 12, 20, 0));
    expect(a).toEqual(b);
  });

  it('rotates on a later day rather than repeating the same combination', () => {
    const day1 = pickDiscoveryCriteria(config, new Date(2026, 6, 12));
    const day2 = pickDiscoveryCriteria(config, new Date(2026, 6, 13));
    expect(day2).not.toEqual(day1);
  });

  it('cycles back around after exhausting the list', () => {
    const day1 = pickDiscoveryCriteria(config, new Date(2026, 6, 12));
    const day4 = pickDiscoveryCriteria(config, new Date(2026, 6, 12 + 3));
    // 3 countries: index cycles back to the same country after 3 days.
    expect(day4.region).toBe(day1.region);
  });

  it('throws a clear error when a required list is empty', () => {
    expect(() => pickDiscoveryCriteria({ targetCountries: [], companyTypes: ['SaaS'] }, new Date())).toThrow(
      /target country/,
    );
    expect(() => pickDiscoveryCriteria({ targetCountries: ['USA'], companyTypes: [] }, new Date())).toThrow(
      /company type/,
    );
  });
});
