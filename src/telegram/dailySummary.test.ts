import { describe, expect, it } from 'vitest';
import type { CrmSnapshot, DailyRunResults } from './types';
import { buildDailySummaryMessage } from './dailySummary';

const NOW = new Date('2026-07-14T09:14:32.000Z');
const EMPTY_SNAPSHOT: CrmSnapshot = { needsReviewCount: 0, manualReviewAlerts: [], topQualifiedCompanies: [] };

describe('buildDailySummaryMessage', () => {
  it('always includes the header and current CRM status, even with no run results', () => {
    const message = buildDailySummaryMessage({}, EMPTY_SNAPSHOT, NOW);
    expect(message).toContain('Daily Workflow Summary — 2026-07-14');
    expect(message).toContain('Needs Review backlog: 0');
    expect(message).not.toContain('Runtime');
    expect(message).not.toContain('Pipeline results');
  });

  it('reports runtime when both timestamps are provided', () => {
    const runResults: DailyRunResults = { startedAt: new Date('2026-07-14T09:00:00.000Z'), finishedAt: new Date('2026-07-14T09:14:32.000Z') };
    const message = buildDailySummaryMessage(runResults, EMPTY_SNAPSHOT, NOW);
    expect(message).toContain('Started: 09:00:00 UTC');
    expect(message).toContain('Finished: 09:14:32 UTC');
    expect(message).toContain('Duration: 14m 32s');
  });

  it('reports each pipeline stage only when its result is provided', () => {
    const runResults: DailyRunResults = {
      discovery: { newQualifiedCount: 12, duplicatesSkipped: 3, rejectedCount: 5, targetReached: true, sourceErrors: [] },
      gmailIntegration: { sentCount: 5, needsReviewCount: 0, failedCount: 1, manualActionSkippedCount: 0, totalPending: 6, errors: [] },
    };
    const message = buildDailySummaryMessage(runResults, EMPTY_SNAPSHOT, NOW);
    expect(message).toContain('Discovery: 12 new, 3 duplicate, 5 rejected');
    expect(message).toContain('Emails sent: 5, 1 failed, 0 needs review');
    expect(message).not.toContain('Website research:');
    expect(message).not.toContain('Follow-ups sent:');
  });

  it('aggregates errors across every stage provided', () => {
    const runResults: DailyRunResults = {
      discovery: { newQualifiedCount: 0, duplicatesSkipped: 0, rejectedCount: 0, targetReached: false, sourceErrors: [{ source: 'Google', message: 'timeout' }] },
      businessAnalysis: { qualifiedCount: 0, disqualifiedCount: 0, needsReviewCount: 1, manualActionSkippedCount: 0, totalPending: 1, errors: [{ rootDomain: 'acme.com', message: 'AI unavailable' }] },
    };
    const message = buildDailySummaryMessage(runResults, EMPTY_SNAPSHOT, NOW);
    expect(message).toContain('Errors (2)');
    expect(message).toContain('Google: timeout');
    expect(message).toContain('acme.com: AI unavailable');
  });

  it('omits the errors section entirely when there are none', () => {
    const message = buildDailySummaryMessage({ discovery: { newQualifiedCount: 1, duplicatesSkipped: 0, rejectedCount: 0, targetReached: false, sourceErrors: [] } }, EMPTY_SNAPSHOT, NOW);
    expect(message).not.toContain('Errors');
  });

  it('lists top qualified companies with a clear non-score-ranked disclaimer', () => {
    const snapshot: CrmSnapshot = {
      ...EMPTY_SNAPSHOT,
      topQualifiedCompanies: [
        { companyName: 'Acme Robotics', rootDomain: 'acme.com' },
        { companyName: 'Globex', rootDomain: 'globex.com' },
      ],
    };
    const message = buildDailySummaryMessage({}, snapshot, NOW);
    expect(message).toContain('not score-ranked');
    expect(message).toContain('1. Acme Robotics (acme.com)');
    expect(message).toContain('2. Globex (globex.com)');
  });

  it('lists manual review alerts with their reason', () => {
    const snapshot: CrmSnapshot = {
      ...EMPTY_SNAPSHOT,
      manualReviewAlerts: [{ companyName: 'Acme Robotics', rootDomain: 'acme.com', reason: 'Follow-up needs review' }],
    };
    const message = buildDailySummaryMessage({}, snapshot, NOW);
    expect(message).toContain('Manual review alerts (1)');
    expect(message).toContain('Acme Robotics (acme.com): Follow-up needs review');
  });

  it('HTML-escapes company names and error messages to keep Telegram HTML parsing safe', () => {
    const snapshot: CrmSnapshot = {
      ...EMPTY_SNAPSHOT,
      manualReviewAlerts: [{ companyName: 'Acme <script> & Co', rootDomain: 'acme.com', reason: 'Needs <review>' }],
    };
    const message = buildDailySummaryMessage({}, snapshot, NOW);
    expect(message).toContain('Acme &lt;script&gt; &amp; Co');
    expect(message).not.toContain('<script>');
  });
});
