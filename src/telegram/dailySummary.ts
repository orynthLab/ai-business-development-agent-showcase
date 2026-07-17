import type { CrmSnapshot, DailyRunResults } from './types';

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`;
}

function formatTime(date: Date): string {
  return date.toISOString().slice(11, 19); // HH:MM:SS (UTC)
}

function buildRuntimeSection(runResults: DailyRunResults): string[] {
  if (!runResults.startedAt || !runResults.finishedAt) return [];
  const durationMs = runResults.finishedAt.getTime() - runResults.startedAt.getTime();
  return [
    '<b>Runtime</b>',
    `Started: ${formatTime(runResults.startedAt)} UTC`,
    `Finished: ${formatTime(runResults.finishedAt)} UTC`,
    `Duration: ${formatDuration(durationMs)}`,
  ];
}

function buildPipelineSection(runResults: DailyRunResults): string[] {
  const lines: string[] = [];

  if (runResults.discovery) {
    const r = runResults.discovery;
    lines.push(`Discovery: ${r.newQualifiedCount} new, ${r.duplicatesSkipped} duplicate, ${r.rejectedCount} rejected`);
  }
  if (runResults.websiteResearch) {
    const r = runResults.websiteResearch;
    lines.push(`Website research: ${r.researchedCount} researched, ${r.needsReviewCount} needs review`);
  }
  if (runResults.businessAnalysis) {
    const r = runResults.businessAnalysis;
    lines.push(`Business analysis: ${r.qualifiedCount} qualified, ${r.disqualifiedCount} rejected, ${r.needsReviewCount} needs review`);
  }
  if (runResults.decisionMakerDiscovery) {
    const r = runResults.decisionMakerDiscovery;
    lines.push(`Decision maker discovery: ${r.foundCount} found, ${r.needsReviewCount} needs review`);
  }
  if (runResults.emailGeneration) {
    const r = runResults.emailGeneration;
    lines.push(`Email generation: ${r.generatedCount} generated, ${r.skippedCount} skipped, ${r.needsReviewCount} needs review`);
  }
  if (runResults.gmailIntegration) {
    const r = runResults.gmailIntegration;
    lines.push(`Emails sent: ${r.sentCount}, ${r.failedCount} failed, ${r.needsReviewCount} needs review`);
  }
  if (runResults.followUp) {
    const r = runResults.followUp;
    lines.push(`Follow-ups sent: ${r.followUpSentCount}, ${r.repliedCount} replies received, ${r.closedCount} closed (max emails reached)`);
  }

  return lines.length > 0 ? ['<b>Pipeline results (this run)</b>', ...lines] : [];
}

function collectErrors(runResults: DailyRunResults): string[] {
  const errors: string[] = [];
  runResults.discovery?.sourceErrors.forEach((e) => errors.push(`${e.source}: ${e.message}`));
  runResults.websiteResearch?.errors.forEach((e) => errors.push(`${e.rootDomain}: ${e.message}`));
  runResults.businessAnalysis?.errors.forEach((e) => errors.push(`${e.rootDomain}: ${e.message}`));
  runResults.decisionMakerDiscovery?.sourceErrors.forEach((e) => errors.push(`${e.rootDomain} (${e.source}): ${e.message}`));
  runResults.emailGeneration?.errors.forEach((e) => errors.push(`${e.rootDomain}: ${e.message}`));
  runResults.gmailIntegration?.errors.forEach((e) => errors.push(`${e.rootDomain}: ${e.message}`));
  runResults.followUp?.errors.forEach((e) => errors.push(`${e.rootDomain}: ${e.message}`));
  return errors;
}

function buildErrorsSection(runResults: DailyRunResults): string[] {
  const errors = collectErrors(runResults);
  if (errors.length === 0) return [];
  return [`<b>Errors (${errors.length})</b>`, ...errors.map((e) => `- ${escapeHtml(e)}`)];
}

function buildCrmSnapshotSection(snapshot: CrmSnapshot): string[] {
  const lines = ['<b>CRM status (current)</b>', `Needs Review backlog: ${snapshot.needsReviewCount}`];

  if (snapshot.topQualifiedCompanies.length > 0) {
    lines.push('Top qualified companies (most recently qualified — not score-ranked, Lead Scoring is not yet implemented):');
    snapshot.topQualifiedCompanies.forEach((c, i) => lines.push(`${i + 1}. ${escapeHtml(c.companyName)} (${escapeHtml(c.rootDomain)})`));
  }

  return lines;
}

function buildManualReviewSection(snapshot: CrmSnapshot): string[] {
  if (snapshot.manualReviewAlerts.length === 0) return [];
  return [
    `<b>Manual review alerts (${snapshot.manualReviewAlerts.length})</b>`,
    ...snapshot.manualReviewAlerts.map((a) => `- ${escapeHtml(a.companyName)} (${escapeHtml(a.rootDomain)}): ${escapeHtml(a.reason)}`),
  ];
}

/**
 * Builds the daily Telegram summary (docs/02, "Send Telegram Summary" /
 * docs/09 Rule 9): operational visibility, not just a success
 * notification — this always reports the current Needs Review backlog
 * and manual review alerts even on a day where nothing else ran.
 */
export function buildDailySummaryMessage(runResults: DailyRunResults, snapshot: CrmSnapshot, now: Date): string {
  const sections: string[][] = [
    [`<b>Daily Workflow Summary — ${now.toISOString().slice(0, 10)}</b>`],
    buildRuntimeSection(runResults),
    buildPipelineSection(runResults),
    buildErrorsSection(runResults),
    buildCrmSnapshotSection(snapshot),
    buildManualReviewSection(snapshot),
  ];

  return sections.filter((section) => section.length > 0).map((section) => section.join('\n')).join('\n\n');
}
