import { describe, expect, it } from 'vitest';
import { createNewCompanyRecord } from '../googleSheets/newCompanyRecord';
import type { GeneratedEmailContent } from './types';
import { validateGeneratedEmail } from './validation';

const NOW = new Date(2026, 6, 12);

function qualifiedRecord() {
  const record = createNewCompanyRecord(
    { companyName: 'Acme Robotics', website: 'https://acme.com', country: 'United States', rootDomain: 'acme.com' },
    NOW,
  );
  record.bestMatchingService = 'Workflow Automation';
  record.businessEmail = 'jane@acme.com';
  return record;
}

function validEmail(): GeneratedEmailContent {
  return {
    subject: 'Quick suggestion for Acme Robotics',
    body: 'Hi Jane, I noticed Acme Robotics still tracks inventory by hand. Would a quick call make sense?',
    cta: 'Would a quick call make sense?',
  };
}

describe('validateGeneratedEmail', () => {
  it('accepts a well-formed email for a qualified company', () => {
    const result = validateGeneratedEmail(qualifiedRecord(), validEmail());
    expect(result).toEqual({ valid: true, reasons: [] });
  });

  it('rejects when the company name is not referenced anywhere', () => {
    const email = validEmail();
    email.body = email.body.replace('Acme Robotics', 'your company');
    email.subject = 'Quick suggestion';
    const result = validateGeneratedEmail(qualifiedRecord(), email);
    expect(result.valid).toBe(false);
    expect(result.reasons.some((r) => r.includes('company name'))).toBe(true);
  });

  it('rejects when the recipient email is missing', () => {
    const record = qualifiedRecord();
    record.businessEmail = '';
    const result = validateGeneratedEmail(record, validEmail());
    expect(result.valid).toBe(false);
    expect(result.reasons.some((r) => r.includes('Recipient email'))).toBe(true);
  });

  it('rejects when the recipient email looks invalid', () => {
    const record = qualifiedRecord();
    record.businessEmail = 'not-an-email';
    const result = validateGeneratedEmail(record, validEmail());
    expect(result.valid).toBe(false);
  });

  it('rejects when no Best Matching Service is selected', () => {
    const record = qualifiedRecord();
    record.bestMatchingService = '';
    const result = validateGeneratedEmail(record, validEmail());
    expect(result.valid).toBe(false);
    expect(result.reasons.some((r) => r.includes('Best Matching Service'))).toBe(true);
  });

  it('rejects a body containing an unresolved placeholder', () => {
    const email = validEmail();
    email.body = 'Hi {{firstName}}, ' + email.body;
    const result = validateGeneratedEmail(qualifiedRecord(), email);
    expect(result.valid).toBe(false);
    expect(result.reasons.some((r) => r.includes('placeholder'))).toBe(true);
  });

  it('rejects a body exceeding the 180-word hard maximum', () => {
    const email = validEmail();
    email.body = 'Acme Robotics word '.repeat(90); // 180 words, all identical, well over budget in meaning but let's just exceed count
    const result = validateGeneratedEmail(qualifiedRecord(), email);
    expect(result.valid).toBe(false);
    expect(result.reasons.some((r) => r.includes('word'))).toBe(true);
  });

  it('rejects a company that has already been contacted (duplicate outreach prevention)', () => {
    const record = qualifiedRecord();
    record.emailCount = 1;
    const result = validateGeneratedEmail(record, validEmail());
    expect(result.valid).toBe(false);
    expect(result.reasons.some((r) => r.includes('already been contacted'))).toBe(true);
  });

  it('accumulates every failing reason, not just the first', () => {
    const record = qualifiedRecord();
    record.businessEmail = '';
    record.bestMatchingService = '';
    const result = validateGeneratedEmail(record, validEmail());
    expect(result.reasons.length).toBeGreaterThanOrEqual(2);
  });
});
