// AI Notes is a workflow-maintained history log, not a single overwritable
// value (docs/08-google-sheet-crm.md; refined per project-owner direction
// after Phase 2 review). Every write appends a timestamped entry rather
// than replacing what came before, so a company's full automation
// history stays visible in one cell.

/**
 * Appends a timestamped entry to an AI Notes history string. `now` is
 * injected (not read from the system clock internally) so callers —
 * and tests — control exactly what timestamp gets recorded.
 */
export function appendAiNote(existingNotes: string, note: string, now: Date): string {
  const entry = `[${now.toISOString()}] ${note}`;
  return existingNotes === '' ? entry : `${existingNotes}\n${entry}`;
}
