import { describe, expect, it } from 'vitest';
import type { AiProviderClient } from '../ai/aiProvider';
import { FakeWorksheet } from '../googleSheets/testUtils';
import { GoogleSheetsUpsertService } from '../googleSheets/upsertService';
import { generateEmailForCompany, runEmailGeneration } from './emailGenerationEngine';

const NOW = new Date(2026, 6, 12);
const SIGNATURE = 'Best,\nAlex\nAcme Consulting';

const WELL_FORMED_SUMMARY = `## What They Do
Acme builds warehouse robots for logistics companies.

## Who They Serve
Mid-size logistics companies.

## Products & Services
- Autonomous picking robots

## Notable Signals
- Still uses spreadsheets for inventory tracking`;

const VALID_EMAIL_RESPONSE = JSON.stringify({
  subject: 'Quick suggestion for Acme',
  body: 'Hi there, I noticed Acme still tracks inventory by hand. Would a quick call make sense?',
  cta: 'Would a quick call make sense?',
});

class FakeAiProvider implements AiProviderClient {
  public lastPrompt = '';
  constructor(private readonly response: string) {}
  async generate(prompt: string): Promise<string> {
    this.lastPrompt = prompt;
    return this.response;
  }
}

async function qualifiedUpsert(upsertService: GoogleSheetsUpsertService, overrides: Record<string, unknown> = {}) {
  return upsertService.upsert(
    { companyName: 'Acme', website: 'https://acme.com', country: 'USA' },
    {
      status: 'Qualified',
      businessSummary: WELL_FORMED_SUMMARY,
      detectedProblems: 'Manual inventory tracking, no automation.',
      bestMatchingService: 'Workflow Automation',
      primaryContactAngle: 'Workflow Optimization',
      opportunityReason: 'Manual inventory tracking is a clear automation opportunity.',
      businessEmail: 'jane@acme.com',
      ...overrides,
    },
    NOW,
  );
}

describe('generateEmailForCompany', () => {
  it('skips a company missing a required field (most commonly Decision Maker Email) without treating it as an error', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await qualifiedUpsert(upsertService, { businessEmail: '' });
    const record = (await upsertService.findByRootDomain('acme.com'))!.record;

    const outcome = await generateEmailForCompany(record, { aiProvider: new FakeAiProvider(VALID_EMAIL_RESPONSE), emailSignature: SIGNATURE });

    expect(outcome.kind).toBe('skipped');
    if (outcome.kind === 'skipped') {
      expect(outcome.reasons.some((r) => r.includes('Decision Maker Email'))).toBe(true);
    }
  });

  it('generates a validated email, with the signature appended to the body', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await qualifiedUpsert(upsertService);
    const record = (await upsertService.findByRootDomain('acme.com'))!.record;

    const outcome = await generateEmailForCompany(record, { aiProvider: new FakeAiProvider(VALID_EMAIL_RESPONSE), emailSignature: SIGNATURE });

    expect(outcome.kind).toBe('generated');
    if (outcome.kind === 'generated') {
      expect(outcome.email.subject).toBe('Quick suggestion for Acme');
      expect(outcome.email.body).toContain('Would a quick call make sense?');
      expect(outcome.email.body.endsWith(SIGNATURE)).toBe(true);
    }
  });

  it('marks Needs Review when the AI response is malformed', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await qualifiedUpsert(upsertService);
    const record = (await upsertService.findByRootDomain('acme.com'))!.record;

    const outcome = await generateEmailForCompany(record, { aiProvider: new FakeAiProvider('not json'), emailSignature: SIGNATURE });

    expect(outcome.kind).toBe('needs-review');
  });

  it('marks Needs Review when the generated email fails the pre-send validation checklist', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await qualifiedUpsert(upsertService);
    const record = (await upsertService.findByRootDomain('acme.com'))!.record;

    const responseWithoutCompanyName = JSON.stringify({
      subject: 'Quick idea',
      body: 'Hi there. Would a quick call make sense?',
      cta: 'Would a quick call make sense?',
    });

    const outcome = await generateEmailForCompany(record, {
      aiProvider: new FakeAiProvider(responseWithoutCompanyName),
      emailSignature: SIGNATURE,
    });

    expect(outcome.kind).toBe('needs-review');
    if (outcome.kind === 'needs-review') {
      expect(outcome.reasons.some((r) => r.includes('company name'))).toBe(true);
    }
  });
});

describe('runEmailGeneration', () => {
  it('generates emails only for Qualified companies not yet emailed, leaving others untouched', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await qualifiedUpsert(upsertService);
    await upsertService.upsert({ companyName: 'Globex', website: 'https://globex.com', country: 'USA' }, { status: 'New' }, NOW);

    const result = await runEmailGeneration({ aiProvider: new FakeAiProvider(VALID_EMAIL_RESPONSE), emailSignature: SIGNATURE }, upsertService, NOW);

    expect(result.totalPending).toBe(1);
    expect(result.generatedCount).toBe(1);

    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.emailStatus).toBe('Generated');
    expect(acme.status).toBe('Qualified'); // unchanged — sending (Phase 7) is what advances Status
    expect(acme.emailSubject).toBe('Quick suggestion for Acme');

    const globex = (await upsertService.findByRootDomain('globex.com'))!.record;
    expect(globex.emailStatus).toBe('Pending');
  });

  it('never re-generates for a company that already has an email (Email Count > 0)', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await qualifiedUpsert(upsertService, { emailCount: 1, status: 'Waiting Reply' });

    const result = await runEmailGeneration({ aiProvider: new FakeAiProvider(VALID_EMAIL_RESPONSE), emailSignature: SIGNATURE }, upsertService, NOW);

    expect(result.totalPending).toBe(0);
  });

  it('skips a company missing required data without marking it Needs Review or counting it as an error', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await qualifiedUpsert(upsertService, { businessEmail: '' });

    const result = await runEmailGeneration({ aiProvider: new FakeAiProvider(VALID_EMAIL_RESPONSE), emailSignature: SIGNATURE }, upsertService, NOW);

    expect(result.skippedCount).toBe(1);
    expect(result.needsReviewCount).toBe(0);
    expect(result.errors).toEqual([]);

    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.status).toBe('Qualified'); // untouched, held for a later run
    expect(acme.emailStatus).toBe('Pending');
  });

  it('marks the company Needs Review with the error appended to AI Notes when the AI provider throws, and continues the run', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await qualifiedUpsert(upsertService);
    await upsertService.upsert(
      { companyName: 'Globex', website: 'https://globex.com', country: 'USA' },
      {
        status: 'Qualified',
        businessSummary: WELL_FORMED_SUMMARY,
        bestMatchingService: 'Workflow Automation',
        primaryContactAngle: 'Workflow Optimization',
        opportunityReason: 'x',
        businessEmail: 'contact@globex.com',
      },
      NOW,
    );

    const globexResponse = JSON.stringify({
      subject: 'Quick suggestion for Globex',
      body: 'Hi there, I noticed Globex still tracks inventory by hand. Would a quick call make sense?',
      cta: 'Would a quick call make sense?',
    });

    let callCount = 0;
    const throwingProvider: AiProviderClient = {
      async generate() {
        callCount++;
        if (callCount === 1) throw new Error('unexpected crash');
        return globexResponse;
      },
    };

    const result = await runEmailGeneration({ aiProvider: throwingProvider, emailSignature: SIGNATURE }, upsertService, NOW);

    expect(result.errors).toEqual([{ rootDomain: 'acme.com', message: 'unexpected crash' }]);
    expect(result.needsReviewCount).toBe(1);
    expect(result.generatedCount).toBe(1); // globex still gets processed, workflow never stops for one failed company

    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.status).toBe('Needs Review');
    expect(acme.aiNotes).toContain('Email generation error: unexpected crash');
  });
});
