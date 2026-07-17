import { describe, expect, it } from 'vitest';
import { createNewCompanyRecord } from '../googleSheets/newCompanyRecord';
import { buildAnalysisPrompt, parseAnalysisResponse } from './prompt';

const BUSINESS_SERVICES = ['Workflow Automation', 'Website Development', 'AI Automation'];

const NOW = new Date(2026, 6, 12);

function researchedRecord() {
  const record = createNewCompanyRecord(
    { companyName: 'Acme', website: 'https://acme.com', country: 'United States', rootDomain: 'acme.com', industry: 'Logistics' },
    NOW,
  );
  record.businessSummary = `## What They Do
Acme builds warehouse robots for logistics companies.

## Who They Serve
Mid-size logistics and 3PL companies.

## Products & Services
- Autonomous picking robots

## Notable Signals
- Still uses spreadsheets for inventory tracking`;
  record.detectedProblems = 'Manual inventory tracking, no automation.';
  return record;
}

describe('buildAnalysisPrompt', () => {
  it('includes the parsed business summary sections and the service catalog', () => {
    const prompt = buildAnalysisPrompt(researchedRecord(), BUSINESS_SERVICES);

    expect(prompt).toContain('Acme builds warehouse robots for logistics companies.');
    expect(prompt).toContain('Mid-size logistics and 3PL companies.');
    expect(prompt).toContain('- Autonomous picking robots');
    expect(prompt).toContain('- Still uses spreadsheets for inventory tracking');
    expect(prompt).toContain('Manual inventory tracking, no automation.');
    expect(prompt).toContain('- Workflow Automation');
    expect(prompt).toContain('- Website Development');
  });

  it('instructs the model never to invent facts and to require at least two evidence points', () => {
    const prompt = buildAnalysisPrompt(researchedRecord(), BUSINESS_SERVICES);
    expect(prompt).toMatch(/[Nn]ever invent or infer/);
    expect(prompt).toMatch(/at least 2 concrete, distinct pieces of evidence/);
  });

  it('instructs the model to cap opportunityReason at 2 sentences and to describe a primaryContactAngle', () => {
    const prompt = buildAnalysisPrompt(researchedRecord(), BUSINESS_SERVICES);
    expect(prompt).toMatch(/no more than 2 sentences/);
    expect(prompt).toContain('primaryContactAngle');
    expect(prompt).toContain('Website Modernization');
  });
});

describe('parseAnalysisResponse', () => {
  const validQualified = JSON.stringify({
    qualified: true,
    bestMatchingService: 'Workflow Automation',
    primaryContactAngle: 'Workflow Optimization',
    opportunityReason: 'Manual inventory tracking is a clear automation opportunity.',
    confidence: 'High',
    evidence: ['Still uses spreadsheets for inventory tracking', 'Detected problems mention no automation'],
  });

  it('parses a valid qualified response', () => {
    expect(parseAnalysisResponse(validQualified, BUSINESS_SERVICES)).toEqual({
      decision: 'Qualified',
      bestMatchingService: 'Workflow Automation',
      primaryContactAngle: 'Workflow Optimization',
      opportunityReason: 'Manual inventory tracking is a clear automation opportunity.',
      confidence: 'High',
      evidence: ['Still uses spreadsheets for inventory tracking', 'Detected problems mention no automation'],
    });
  });

  it('parses a valid disqualified response, ignoring any service/angle field', () => {
    const disqualified = JSON.stringify({
      qualified: false,
      bestMatchingService: '',
      primaryContactAngle: '',
      opportunityReason: 'No visible problem our services address.',
      confidence: 'Medium',
      evidence: ['Site describes an existing, fully staffed in-house team', 'No automation-related pain points mentioned'],
    });

    expect(parseAnalysisResponse(disqualified, BUSINESS_SERVICES)).toEqual({
      decision: 'Disqualified',
      bestMatchingService: '',
      primaryContactAngle: '',
      opportunityReason: 'No visible problem our services address.',
      confidence: 'Medium',
      evidence: ['Site describes an existing, fully staffed in-house team', 'No automation-related pain points mentioned'],
    });
  });

  it('rejects a qualified response whose service is not an exact match from the catalog', () => {
    const bad = JSON.stringify({
      qualified: true,
      bestMatchingService: 'Cloud Migration', // not in BUSINESS_SERVICES
      primaryContactAngle: 'Cloud Strategy',
      opportunityReason: 'x',
      confidence: 'High',
      evidence: ['y', 'z'],
    });
    expect(parseAnalysisResponse(bad, BUSINESS_SERVICES)).toBeNull();
  });

  it('rejects a qualified response with no primaryContactAngle', () => {
    const bad = JSON.stringify({
      qualified: true,
      bestMatchingService: 'Workflow Automation',
      primaryContactAngle: '',
      opportunityReason: 'x',
      confidence: 'High',
      evidence: ['y', 'z'],
    });
    expect(parseAnalysisResponse(bad, BUSINESS_SERVICES)).toBeNull();
  });

  it('rejects a response with fewer than two evidence points', () => {
    const bad = JSON.stringify({
      qualified: true,
      bestMatchingService: 'Workflow Automation',
      primaryContactAngle: 'Workflow Optimization',
      opportunityReason: 'x',
      confidence: 'High',
      evidence: ['only one'],
    });
    expect(parseAnalysisResponse(bad, BUSINESS_SERVICES)).toBeNull();
  });

  it('rejects a response with no evidence at all', () => {
    const bad = JSON.stringify({
      qualified: true,
      bestMatchingService: 'Workflow Automation',
      primaryContactAngle: 'Workflow Optimization',
      opportunityReason: 'x',
      confidence: 'High',
      evidence: [],
    });
    expect(parseAnalysisResponse(bad, BUSINESS_SERVICES)).toBeNull();
  });

  it('rejects an opportunityReason longer than 2 sentences', () => {
    const bad = JSON.stringify({
      qualified: true,
      bestMatchingService: 'Workflow Automation',
      primaryContactAngle: 'Workflow Optimization',
      opportunityReason: 'First sentence. Second sentence. Third sentence.',
      confidence: 'High',
      evidence: ['y', 'z'],
    });
    expect(parseAnalysisResponse(bad, BUSINESS_SERVICES)).toBeNull();
  });

  it('accepts an opportunityReason of exactly 2 sentences', () => {
    const ok = JSON.stringify({
      qualified: true,
      bestMatchingService: 'Workflow Automation',
      primaryContactAngle: 'Workflow Optimization',
      opportunityReason: 'First sentence. Second sentence.',
      confidence: 'High',
      evidence: ['y', 'z'],
    });
    expect(parseAnalysisResponse(ok, BUSINESS_SERVICES)?.opportunityReason).toBe('First sentence. Second sentence.');
  });

  it('rejects a response with an invalid confidence value', () => {
    const bad = JSON.stringify({
      qualified: true,
      bestMatchingService: 'Workflow Automation',
      primaryContactAngle: 'Workflow Optimization',
      opportunityReason: 'x',
      confidence: 'Very High',
      evidence: ['y', 'z'],
    });
    expect(parseAnalysisResponse(bad, BUSINESS_SERVICES)).toBeNull();
  });

  it('rejects invalid JSON', () => {
    expect(parseAnalysisResponse('not json', BUSINESS_SERVICES)).toBeNull();
  });

  it('rejects a response missing opportunityReason', () => {
    const bad = JSON.stringify({
      qualified: true,
      bestMatchingService: 'Workflow Automation',
      primaryContactAngle: 'Workflow Optimization',
      confidence: 'High',
      evidence: ['y', 'z'],
    });
    expect(parseAnalysisResponse(bad, BUSINESS_SERVICES)).toBeNull();
  });
});
