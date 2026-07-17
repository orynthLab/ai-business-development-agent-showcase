import { describe, expect, it } from 'vitest';
import type { DiscoveryConfig } from '../config/schema';
import { parseEmployeeRange, qualifies } from './qualification';

const config: DiscoveryConfig = {
  dailyLeadLimit: 20,
  targetCountries: ['United States', 'Canada'],
  companyTypes: ['SaaS Company', 'AI Startup'],
  industries: ['Healthcare', 'Logistics'],
  employeeRange: { min: 1, max: 30 },
  searchSources: ['Google Search'],
  exclusions: [],
};

describe('parseEmployeeRange', () => {
  it('parses a "min-max" range', () => {
    expect(parseEmployeeRange('11-50')).toEqual({ min: 11, max: 50 });
  });

  it('parses an open-ended "N+" range', () => {
    expect(parseEmployeeRange('200+')).toEqual({ min: 200, max: Number.POSITIVE_INFINITY });
  });

  it('parses a bare number as an exact range', () => {
    expect(parseEmployeeRange('10')).toEqual({ min: 10, max: 10 });
  });

  it('returns null for unrecognized text', () => {
    expect(parseEmployeeRange('a handful of people')).toBeNull();
  });
});

describe('qualifies', () => {
  it('accepts a candidate matching country, ICP type, and overlapping employee range', () => {
    const result = qualifies(
      { companyName: 'Acme', website: 'https://acme.com', country: 'United States', industry: 'SaaS Company', employeeRange: '11-50' },
      config,
    );
    expect(result.qualifies).toBe(true);
    expect(result.reasons).toEqual([]);
  });

  it('also matches against the industries list, not just company types', () => {
    const result = qualifies(
      { companyName: 'Acme', website: 'https://acme.com', country: 'Canada', industry: 'Healthcare', employeeRange: '1-10' },
      config,
    );
    expect(result.qualifies).toBe(true);
  });

  it('rejects a country outside the target list', () => {
    const result = qualifies(
      { companyName: 'Acme', website: 'https://acme.com', country: 'Germany', industry: 'SaaS Company', employeeRange: '1-10' },
      config,
    );
    expect(result.qualifies).toBe(false);
    expect(result.reasons.some((r) => r.includes('Country'))).toBe(true);
  });

  it('rejects an industry that does not match the configured ICP', () => {
    const result = qualifies(
      { companyName: 'Acme', website: 'https://acme.com', country: 'United States', industry: 'Mining', employeeRange: '1-10' },
      config,
    );
    expect(result.qualifies).toBe(false);
    expect(result.reasons.some((r) => r.includes('Industry'))).toBe(true);
  });

  it('rejects an employee range with no overlap with the configured range', () => {
    const result = qualifies(
      { companyName: 'Acme', website: 'https://acme.com', country: 'United States', industry: 'SaaS Company', employeeRange: '500-1000' },
      config,
    );
    expect(result.qualifies).toBe(false);
    expect(result.reasons.some((r) => r.includes('Employee range'))).toBe(true);
  });

  it('rejects (does not assume a pass) when country is missing entirely', () => {
    const result = qualifies(
      { companyName: 'Acme', website: 'https://acme.com', industry: 'SaaS Company', employeeRange: '1-10' },
      config,
    );
    expect(result.qualifies).toBe(false);
  });

  it('rejects (does not assume a pass) when employee range is missing entirely', () => {
    const result = qualifies(
      { companyName: 'Acme', website: 'https://acme.com', country: 'United States', industry: 'SaaS Company' },
      config,
    );
    expect(result.qualifies).toBe(false);
  });

  it('accumulates every failing reason, not just the first', () => {
    const result = qualifies({ companyName: 'Acme', website: 'https://acme.com' }, config);
    expect(result.reasons).toHaveLength(3);
  });
});
