import { describe, expect, it } from 'vitest';
import { runForEachCompany, runSafely } from './runSafely';

describe('runSafely', () => {
  it('returns ok:true with the value on success', async () => {
    const result = await runSafely('test', () => 42);
    expect(result).toEqual({ ok: true, value: 42 });
  });

  it('returns ok:false with the error on failure, and never throws', async () => {
    const result = await runSafely('test', () => {
      throw new Error('boom');
    });
    expect(result.ok).toBe(false);
    expect(result.error?.message).toBe('boom');
  });
});

describe('runForEachCompany', () => {
  it('continues processing remaining companies after one fails', async () => {
    const companies = ['a.com', 'b.com', 'c.com'];

    const results = await runForEachCompany(
      companies,
      (domain) => `research:${domain}`,
      (domain) => {
        if (domain === 'b.com') {
          throw new Error('website unreachable');
        }
        return `researched-${domain}`;
      },
    );

    expect(results.map((r) => r.ok)).toEqual([true, false, true]);
    expect(results[0].value).toBe('researched-a.com');
    expect(results[1].error?.message).toBe('website unreachable');
    expect(results[2].value).toBe('researched-c.com');
  });
});
