import { describe, expect, it } from 'vitest';
import { normalizeRootDomain } from './rootDomain';

describe('normalizeRootDomain', () => {
  it('strips the scheme and www subdomain', () => {
    expect(normalizeRootDomain('https://www.acme.com')).toBe('acme.com');
  });

  it('leaves a bare root domain unchanged', () => {
    expect(normalizeRootDomain('acme.com')).toBe('acme.com');
  });

  it('strips arbitrary subdomains (careers, blog)', () => {
    expect(normalizeRootDomain('careers.acme.com')).toBe('acme.com');
    expect(normalizeRootDomain('https://blog.acme.com/posts/1')).toBe('acme.com');
  });

  it('is case-insensitive', () => {
    expect(normalizeRootDomain('https://WWW.ACME.COM')).toBe('acme.com');
  });

  it('accepts a bare hostname with no scheme', () => {
    expect(normalizeRootDomain('www.acme.io')).toBe('acme.io');
  });

  it('correctly handles multi-part TLDs like .co.uk (not just the last two labels)', () => {
    expect(normalizeRootDomain('https://www.acme.co.uk')).toBe('acme.co.uk');
    expect(normalizeRootDomain('careers.acme.co.uk')).toBe('acme.co.uk');
  });

  it('correctly handles multi-part TLDs like .com.au', () => {
    expect(normalizeRootDomain('https://careers.acme.com.au/jobs')).toBe('acme.com.au');
  });

  it('throws a clear error for empty input', () => {
    expect(() => normalizeRootDomain('   ')).toThrow(/empty/);
  });

  it('throws a clear error for unparsable input', () => {
    expect(() => normalizeRootDomain('not a url at all!!')).toThrow(/recognized registrable domain/);
  });
});
