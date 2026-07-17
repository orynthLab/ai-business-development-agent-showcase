import { describe, expect, it } from 'vitest';
import { isWellFormedBusinessSummary, parseBusinessSummary } from './businessSummaryFormat';

const wellFormed = `## What They Do
Acme builds warehouse robots for logistics companies.

## Who They Serve
Mid-size logistics and 3PL companies.

## Products & Services
- Autonomous picking robots
- Fleet management software

## Notable Signals
- Still uses spreadsheets for inventory tracking
- Recently raised a Series A
`;

describe('isWellFormedBusinessSummary', () => {
  it('accepts a summary with all four headings in order', () => {
    expect(isWellFormedBusinessSummary(wellFormed)).toBe(true);
  });

  it('rejects a summary missing a required heading', () => {
    const missing = wellFormed.replace('## Notable Signals\n- Still uses spreadsheets for inventory tracking\n- Recently raised a Series A\n', '');
    expect(isWellFormedBusinessSummary(missing)).toBe(false);
  });

  it('rejects a summary with the headings out of order', () => {
    const reordered = `## Who They Serve\nx\n## What They Do\ny\n## Products & Services\n- z\n## Notable Signals\n- None found`;
    expect(isWellFormedBusinessSummary(reordered)).toBe(false);
  });

  it('rejects plain prose with no headings at all', () => {
    expect(isWellFormedBusinessSummary('Acme builds warehouse robots.')).toBe(false);
  });
});

describe('parseBusinessSummary', () => {
  it('extracts each section correctly', () => {
    expect(parseBusinessSummary(wellFormed)).toEqual({
      whatTheyDo: 'Acme builds warehouse robots for logistics companies.',
      whoTheyServe: 'Mid-size logistics and 3PL companies.',
      productsAndServices: ['Autonomous picking robots', 'Fleet management software'],
      notableSignals: ['Still uses spreadsheets for inventory tracking', 'Recently raised a Series A'],
    });
  });

  it('treats "- None found" as an empty list rather than a literal signal', () => {
    const noSignals = wellFormed.replace(
      '## Notable Signals\n- Still uses spreadsheets for inventory tracking\n- Recently raised a Series A\n',
      '## Notable Signals\n- None found\n',
    );
    expect(parseBusinessSummary(noSignals).notableSignals).toEqual([]);
  });
});
