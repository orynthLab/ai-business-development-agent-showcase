import { describe, expect, it } from 'vitest';
import { createNewCompanyRecord } from '../googleSheets/newCompanyRecord';
import { buildEmailPrompt, parseEmailResponse } from './prompt';
import { selectTemplate } from './templates';

const NOW = new Date(2026, 6, 12);

function qualifiedRecord() {
  const record = createNewCompanyRecord(
    { companyName: 'Acme Robotics', website: 'https://acme.com', country: 'United States', rootDomain: 'acme.com', industry: 'Logistics' },
    NOW,
  );
  record.businessSummary = `## What They Do
Acme builds warehouse robots for logistics companies.

## Who They Serve
Mid-size logistics companies.

## Products & Services
- Autonomous picking robots

## Notable Signals
- Still uses spreadsheets for inventory tracking`;
  record.detectedProblems = 'Manual inventory tracking, no automation.';
  record.bestMatchingService = 'Workflow Automation';
  record.primaryContactAngle = 'Workflow Optimization';
  record.opportunityReason = 'Manual inventory tracking is a clear automation opportunity.';
  record.businessEmail = 'jane@acme.com';
  return record;
}

describe('buildEmailPrompt', () => {
  it('includes the company facts, the one service to pitch, and the contact angle', () => {
    const record = qualifiedRecord();
    const template = selectTemplate(record.bestMatchingService, record.primaryContactAngle);
    const prompt = buildEmailPrompt(record, template);

    expect(prompt).toContain('Acme Robotics');
    expect(prompt).toContain('Acme builds warehouse robots for logistics companies.');
    expect(prompt).toContain('Still uses spreadsheets for inventory tracking');
    expect(prompt).toContain('Workflow Automation');
    expect(prompt).toContain('Workflow Optimization');
  });

  it('tells the model to use a generic greeting when no decision maker name is known', () => {
    const record = qualifiedRecord();
    const prompt = buildEmailPrompt(record, selectTemplate(record.bestMatchingService, record.primaryContactAngle));
    expect(prompt).toMatch(/No decision maker name is known/);
  });

  it('greets by first name when a decision maker is known', () => {
    const record = qualifiedRecord();
    record.decisionMaker = 'Jane Smith';
    const prompt = buildEmailPrompt(record, selectTemplate(record.bestMatchingService, record.primaryContactAngle));
    expect(prompt).toContain('Decision maker name: Jane Smith');
  });

  it('instructs exactly one service, exactly one CTA, and no signature', () => {
    const record = qualifiedRecord();
    const prompt = buildEmailPrompt(record, selectTemplate(record.bestMatchingService, record.primaryContactAngle));
    expect(prompt).toMatch(/Pitch exactly one service/);
    expect(prompt).toMatch(/Exactly one call to action/);
    expect(prompt).toMatch(/no signature/i);
  });
});

describe('parseEmailResponse', () => {
  it('parses a valid response', () => {
    const valid = JSON.stringify({
      subject: 'Quick suggestion for Acme Robotics',
      body: 'Hi there, I noticed Acme Robotics still tracks inventory manually. Would you be open to a quick call?',
      cta: 'Would you be open to a quick call?',
    });

    expect(parseEmailResponse(valid)).toEqual({
      subject: 'Quick suggestion for Acme Robotics',
      body: 'Hi there, I noticed Acme Robotics still tracks inventory manually. Would you be open to a quick call?',
      cta: 'Would you be open to a quick call?',
    });
  });

  it('rejects invalid JSON', () => {
    expect(parseEmailResponse('not json')).toBeNull();
  });

  it('rejects a response missing subject, body, or cta', () => {
    expect(parseEmailResponse(JSON.stringify({ subject: 'x', body: 'y' }))).toBeNull();
  });

  it('rejects a response whose claimed CTA does not actually appear in the body', () => {
    const bad = JSON.stringify({
      subject: 'Quick suggestion',
      body: 'Hi there, hope you are well.',
      cta: 'Would you be open to a quick call?', // not present in body
    });
    expect(parseEmailResponse(bad)).toBeNull();
  });
});
