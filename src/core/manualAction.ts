import type { ManualAction } from '../types/company';

const AUTOMATION_BLOCKING_ACTIONS: ManualAction[] = ['Pause', 'Contact Personally', 'Do Not Contact'];

/**
 * Manual Action always overrides automation (docs/01-business-prd.md;
 * docs/09-follow-up-engine.md, Rule 8) — every module that can change a
 * company's CRM state or lead to it being contacted must check this
 * before acting. `Pause`, `Contact Personally`, and `Do Not Contact` all
 * hold automation entirely for that company; `High Priority` only
 * affects prioritization (never blocks), and `None` never blocks.
 */
export function isAutomationBlocked(manualAction: ManualAction): boolean {
  return AUTOMATION_BLOCKING_ACTIONS.includes(manualAction);
}
