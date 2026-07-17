import { describe, expect, it } from 'vitest';
import { buildResearchPrompt, parseSummaryResponse } from './summarize';

const WELL_FORMED_SUMMARY = `## What They Do
Acme builds warehouse robots for logistics companies.

## Who They Serve
Mid-size logistics and 3PL companies.

## Products & Services
- Autonomous picking robots

## Notable Signals
- Still using spreadsheets for inventory tracking`;

describe('buildResearchPrompt', () => {
  it('includes only non-empty pages, labeled', () => {
    const prompt = buildResearchPrompt({ Home: 'We build robots.', About: '', Contact: 'Call us at 555-0100.' });
    expect(prompt).toContain('--- Home page ---\nWe build robots.');
    expect(prompt).toContain('--- Contact page ---\nCall us at 555-0100.');
    expect(prompt).not.toContain('--- About page ---');
  });

  it('instructs the model never to invent or infer unsupported facts', () => {
    expect(buildResearchPrompt({ Home: 'x' })).toMatch(/[Nn]ever invent or infer facts/);
  });

  it('requires the structured Markdown format for businessSummary', () => {
    const prompt = buildResearchPrompt({ Home: 'x' });
    expect(prompt).toContain('What They Do');
    expect(prompt).toContain('Products & Services');
    expect(prompt).toContain('Notable Signals');
  });
});

describe('parseSummaryResponse', () => {
  const valid = JSON.stringify({
    businessSummary: WELL_FORMED_SUMMARY,
    detectedProblems: 'Still using spreadsheets for inventory tracking.',
    websiteQualitySignal: 'Modern',
  });

  it('parses a valid JSON response with a well-formed structured business summary', () => {
    const result = parseSummaryResponse(valid);
    expect(result).toEqual({
      businessSummary: WELL_FORMED_SUMMARY,
      detectedProblems: 'Still using spreadsheets for inventory tracking.',
      websiteQualitySignal: 'Modern',
    });
  });

  it('strips a markdown code fence around the JSON', () => {
    expect(parseSummaryResponse('```json\n' + valid + '\n```')).not.toBeNull();
  });

  it('returns null for invalid JSON', () => {
    expect(parseSummaryResponse('not json at all')).toBeNull();
  });

  it('returns null when businessSummary is missing or empty', () => {
    expect(parseSummaryResponse(JSON.stringify({ businessSummary: '', detectedProblems: '', websiteQualitySignal: 'Modern' }))).toBeNull();
  });

  it('returns null when businessSummary is plain prose, not the required structured Markdown', () => {
    const bad = JSON.stringify({
      businessSummary: 'Acme builds warehouse robots for logistics companies.',
      detectedProblems: '',
      websiteQualitySignal: 'Modern',
    });
    expect(parseSummaryResponse(bad)).toBeNull();
  });

  it('returns null when businessSummary is missing a required section', () => {
    const missingSection = WELL_FORMED_SUMMARY.replace('## Notable Signals\n- Still using spreadsheets for inventory tracking', '');
    const bad = JSON.stringify({ businessSummary: missingSection, detectedProblems: '', websiteQualitySignal: 'Modern' });
    expect(parseSummaryResponse(bad)).toBeNull();
  });

  it('returns null when websiteQualitySignal is not one of the controlled values', () => {
    const bad = JSON.stringify({ businessSummary: WELL_FORMED_SUMMARY, detectedProblems: '', websiteQualitySignal: 'Great' });
    expect(parseSummaryResponse(bad)).toBeNull();
  });
});
