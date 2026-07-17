import { describe, expect, it } from 'vitest';
import type { AiProviderClient } from '../ai/aiProvider';
import { FakeWorksheet } from '../googleSheets/testUtils';
import { GoogleSheetsUpsertService } from '../googleSheets/upsertService';
import { analyzeCompany, runBusinessAnalysis } from './businessAnalysisEngine';

const NOW = new Date(2026, 6, 12);
const BUSINESS_SERVICES = ['Workflow Automation', 'Website Development'];

const WELL_FORMED_SUMMARY = `## What They Do
Acme builds warehouse robots for logistics companies.

## Who They Serve
Mid-size logistics companies.

## Products & Services
- Autonomous picking robots

## Notable Signals
- Still uses spreadsheets for inventory tracking`;

const QUALIFIED_RESPONSE = JSON.stringify({
  qualified: true,
  bestMatchingService: 'Workflow Automation',
  primaryContactAngle: 'Workflow Optimization',
  opportunityReason: 'Manual inventory tracking is a clear automation opportunity.',
  confidence: 'High',
  evidence: ['Still uses spreadsheets for inventory tracking', 'Detected problems mention no automation'],
});

const DISQUALIFIED_RESPONSE = JSON.stringify({
  qualified: false,
  bestMatchingService: '',
  primaryContactAngle: '',
  opportunityReason: 'No visible problem our services address.',
  confidence: 'Medium',
  evidence: ['Site only describes an existing, fully staffed in-house engineering team', 'No automation-related pain points mentioned'],
});

class FakeAiProvider implements AiProviderClient {
  public lastPrompt = '';
  constructor(private readonly response: string) {}
  async generate(prompt: string): Promise<string> {
    this.lastPrompt = prompt;
    return this.response;
  }
}

describe('analyzeCompany', () => {
  it('returns null (not a guess) when the AI response is malformed', async () => {
    const record = createResearchedRecord();
    const analysis = await analyzeCompany(record, { aiProvider: new FakeAiProvider('not json'), businessServices: BUSINESS_SERVICES });
    expect(analysis).toBeNull();
  });

  it('returns a Qualified result grounded in the business summary', async () => {
    const record = createResearchedRecord();
    const analysis = await analyzeCompany(record, {
      aiProvider: new FakeAiProvider(QUALIFIED_RESPONSE),
      businessServices: BUSINESS_SERVICES,
    });

    expect(analysis).toEqual({
      decision: 'Qualified',
      bestMatchingService: 'Workflow Automation',
      primaryContactAngle: 'Workflow Optimization',
      opportunityReason: 'Manual inventory tracking is a clear automation opportunity.',
      confidence: 'High',
      evidence: ['Still uses spreadsheets for inventory tracking', 'Detected problems mention no automation'],
    });
  });
});

describe('runBusinessAnalysis', () => {
  it('analyzes only New companies that have a completed Website Research summary', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await upsertService.upsert({ companyName: 'Acme', website: 'https://acme.com', country: 'USA' }, { businessSummary: WELL_FORMED_SUMMARY }, NOW);
    // Not yet researched — no businessSummary — must be silently skipped, not errored.
    await upsertService.upsert({ companyName: 'Globex', website: 'https://globex.com', country: 'USA' }, {}, NOW);

    const aiProvider = new FakeAiProvider(QUALIFIED_RESPONSE);
    const result = await runBusinessAnalysis({ aiProvider, businessServices: BUSINESS_SERVICES }, upsertService, NOW);

    expect(result.totalPending).toBe(1);
    expect(result.qualifiedCount).toBe(1);

    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.status).toBe('Qualified');
    expect(acme.bestMatchingService).toBe('Workflow Automation');
    expect(acme.primaryContactAngle).toBe('Workflow Optimization');
    expect(acme.opportunityReason).toBe('Manual inventory tracking is a clear automation opportunity.');
    expect(acme.aiNotes).toContain('Confidence: High');
    expect(acme.aiNotes).toContain('Still uses spreadsheets for inventory tracking');

    const globex = (await upsertService.findByRootDomain('globex.com'))!.record;
    expect(globex.status).toBe('New'); // left alone until its own Website Research completes
  });

  it('disqualifies a company when no service is a genuine fit, and never sets a bestMatchingService', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await upsertService.upsert({ companyName: 'Acme', website: 'https://acme.com', country: 'USA' }, { businessSummary: WELL_FORMED_SUMMARY }, NOW);

    const aiProvider = new FakeAiProvider(DISQUALIFIED_RESPONSE);
    const result = await runBusinessAnalysis({ aiProvider, businessServices: BUSINESS_SERVICES }, upsertService, NOW);

    expect(result.disqualifiedCount).toBe(1);
    expect(result.qualifiedCount).toBe(0);

    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.status).toBe('Disqualified');
    expect(acme.bestMatchingService).toBe('');
    expect(acme.primaryContactAngle).toBe('');
    expect(acme.opportunityReason).toBe('No visible problem our services address.'); // rejection reason always stored
    expect(acme.aiNotes).toContain('Rejection reason: No visible problem our services address.');
  });

  it('marks a company Needs Review when the AI response is malformed, rather than guessing', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    await upsertService.upsert({ companyName: 'Acme', website: 'https://acme.com', country: 'USA' }, { businessSummary: WELL_FORMED_SUMMARY }, NOW);

    const aiProvider = new FakeAiProvider('not valid json');
    const result = await runBusinessAnalysis({ aiProvider, businessServices: BUSINESS_SERVICES }, upsertService, NOW);

    expect(result.needsReviewCount).toBe(1);
    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.status).toBe('Needs Review');
  });

  it('marks the company Needs Review with the error appended to AI Notes when the AI provider throws, and continues the run', async () => {
    const worksheet = new FakeWorksheet();
    const upsertService = new GoogleSheetsUpsertService(worksheet);
    // Inserted in this order, so the fake worksheet returns Acme first, Globex second.
    await upsertService.upsert({ companyName: 'Acme', website: 'https://acme.com', country: 'USA' }, { businessSummary: WELL_FORMED_SUMMARY }, NOW);
    await upsertService.upsert({ companyName: 'Globex', website: 'https://globex.com', country: 'USA' }, { businessSummary: WELL_FORMED_SUMMARY }, NOW);

    let callCount = 0;
    const throwingProvider: AiProviderClient = {
      async generate() {
        callCount++;
        if (callCount === 1) throw new Error('unexpected crash');
        return QUALIFIED_RESPONSE;
      },
    };

    const result = await runBusinessAnalysis({ aiProvider: throwingProvider, businessServices: BUSINESS_SERVICES }, upsertService, NOW);

    expect(result.errors).toEqual([{ rootDomain: 'acme.com', message: 'unexpected crash' }]);
    expect(result.needsReviewCount).toBe(1);
    expect(result.qualifiedCount).toBe(1); // globex still gets analyzed, workflow never stops for one failed company

    const acme = (await upsertService.findByRootDomain('acme.com'))!.record;
    expect(acme.status).toBe('Needs Review');
    expect(acme.aiNotes).toContain('Business Analysis error: unexpected crash');
  });
});

function createResearchedRecord() {
  return {
    companyName: 'Acme',
    rootDomain: 'acme.com',
    website: 'https://acme.com',
    country: 'United States',
    industry: 'Logistics',
    employeeRange: '11-50',
    businessSummary: WELL_FORMED_SUMMARY,
    detectedProblems: 'Manual inventory tracking, no automation.',
    bestMatchingService: '',
    primaryContactAngle: '',
    opportunityReason: '',
    leadScore: null,
    priority: null,
    decisionMaker: '',
    role: '',
    businessEmail: '',
    linkedIn: '',
    status: 'New' as const,
    manualAction: 'None' as const,
    emailCount: 0,
    emailStatus: 'Pending' as const,
    gmailMessageId: '',
    gmailThreadId: '',
    firstContactDate: null,
    lastContactDate: null,
    nextFollowUpDate: null,
    firstFound: '2026-07-12',
    lastSeen: '2026-07-12',
    timesFound: 1,
    emailSubject: '',
    emailBody: '',
    linkedInMessage: '',
    tags: [],
    userNotes: '',
    aiNotes: '',
    activityLog: '',
  };
}
