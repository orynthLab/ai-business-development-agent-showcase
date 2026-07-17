import { describe, expect, it } from 'vitest';
import type { CompanyRecord } from '../types/company';
import { buildFollowUpPrompt, parseFollowUpResponse } from './prompt';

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
    emailBody: 'Hi Jane, a note about Acme and Website Modernization.',
    linkedInMessage: '',
    tags: [],
    userNotes: '',
    aiNotes: '',
    activityLog: '',
    ...overrides,
  };
}

describe('buildFollowUpPrompt', () => {
  it('includes the previous email so the AI can reference without repeating it', () => {
    const prompt = buildFollowUpPrompt(record(), 1);
    expect(prompt).toContain('follow-up #1');
    expect(prompt).toContain('Quick idea for Acme');
    expect(prompt).toContain('Hi Jane, a note about Acme and Website Modernization.');
    expect(prompt).toContain('Jane Smith');
  });

  it('uses a generic greeting instruction when no decision maker name is known', () => {
    const prompt = buildFollowUpPrompt(record({ decisionMaker: '', role: '' }), 2);
    expect(prompt).toContain('No decision maker name is known');
    expect(prompt).toContain('follow-up #2');
  });
});

describe('parseFollowUpResponse', () => {
  it('parses a well-formed JSON response', () => {
    const result = parseFollowUpResponse(JSON.stringify({ subject: 'Following up', body: 'Just checking in on my last note.' }));
    expect(result).toEqual({ subject: 'Following up', body: 'Just checking in on my last note.' });
  });

  it('parses a response wrapped in a markdown code fence', () => {
    const result = parseFollowUpResponse('```json\n{"subject": "Hi again", "body": "Quick nudge."}\n```');
    expect(result).toEqual({ subject: 'Hi again', body: 'Quick nudge.' });
  });

  it('returns null for malformed JSON', () => {
    expect(parseFollowUpResponse('not json')).toBeNull();
  });

  it('returns null when a required key is missing or empty', () => {
    expect(parseFollowUpResponse(JSON.stringify({ subject: '', body: 'Quick nudge.' }))).toBeNull();
    expect(parseFollowUpResponse(JSON.stringify({ subject: 'Hi' }))).toBeNull();
  });
});
