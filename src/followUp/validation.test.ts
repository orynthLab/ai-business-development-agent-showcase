import { describe, expect, it } from 'vitest';
import type { CompanyRecord } from '../types/company';
import type { FollowUpEmailContent } from './types';
import { validateFollowUpEmail } from './validation';

function record(overrides: Partial<CompanyRecord> = {}): CompanyRecord {
  return {
    companyName: 'Acme',
    rootDomain: 'acme.com',
    website: 'https://acme.com',
    country: 'USA',
    industry: '',
    employeeRange: '',
    businessSummary: '',
    detectedProblems: '',
    bestMatchingService: 'Website Modernization',
    primaryContactAngle: '',
    opportunityReason: '',
    leadScore: null,
    priority: null,
    decisionMaker: 'Jane Smith',
    role: 'CEO',
    businessEmail: 'jane@acme.com',
    linkedIn: '',
    status: 'Waiting Reply',
    manualAction: 'None',
    emailCount: 1,
    emailStatus: 'Sent',
    gmailMessageId: 'msg-1',
    gmailThreadId: 'thread-1',
    firstContactDate: '2026-07-01',
    lastContactDate: '2026-07-01',
    nextFollowUpDate: '2026-07-31',
    firstFound: '2026-06-28',
    lastSeen: '2026-07-01',
    timesFound: 1,
    emailSubject: 'Quick idea for Acme',
    emailBody: 'Hi Jane, a fairly long note about Acme and Website Modernization with plenty of detail in it.',
    linkedInMessage: '',
    tags: [],
    userNotes: '',
    aiNotes: '',
    activityLog: '',
    ...overrides,
  };
}

const VALID: FollowUpEmailContent = { subject: 'Following up, Acme', body: 'Hi Jane, just circling back on Acme.' };

describe('validateFollowUpEmail', () => {
  it('accepts a short, company-referencing follow-up that is shorter than the previous email', () => {
    const result = validateFollowUpEmail(record(), VALID);
    expect(result).toEqual({ valid: true, reasons: [] });
  });

  it('rejects a follow-up that never mentions the company', () => {
    const result = validateFollowUpEmail(record(), { subject: 'Following up', body: 'Hi Jane, just circling back.' });
    expect(result.valid).toBe(false);
    expect(result.reasons).toContain('Follow-up email does not reference the company name.');
  });

  it('rejects when the recipient email is missing or invalid', () => {
    const result = validateFollowUpEmail(record({ businessEmail: 'not-an-email' }), VALID);
    expect(result.valid).toBe(false);
    expect(result.reasons).toContain('Recipient email address is missing or does not look valid.');
  });

  it('rejects an unresolved placeholder', () => {
    const result = validateFollowUpEmail(record(), { subject: 'Following up, Acme', body: 'Hi [Name], just circling back on Acme.' });
    expect(result.valid).toBe(false);
    expect(result.reasons.some((r) => r.includes('placeholder'))).toBe(true);
  });

  it('rejects a follow-up that exceeds the 120-word cap', () => {
    const longBody = `Acme ${'word '.repeat(121)}`;
    const result = validateFollowUpEmail(record(), { subject: 'Following up, Acme', body: longBody });
    expect(result.valid).toBe(false);
    expect(result.reasons.some((r) => r.includes('120-word maximum'))).toBe(true);
  });

  it('rejects a follow-up that is not shorter than the previous email', () => {
    const previous = record();
    const equallyLongBody = `Acme ${previous.emailBody}`; // longer than the previous email, not shorter
    const result = validateFollowUpEmail(previous, { subject: 'Following up, Acme', body: equallyLongBody });
    expect(result.valid).toBe(false);
    expect(result.reasons).toContain('Follow-up must be shorter than the previous email.');
  });

  it('rejects a follow-up that repeats the previous email verbatim', () => {
    const previous = record();
    const result = validateFollowUpEmail(previous, { subject: 'Acme', body: previous.emailBody });
    expect(result.valid).toBe(false);
    expect(result.reasons).toContain('Follow-up body is identical to the previous email — must not repeat it verbatim.');
  });
});
