# 06 — Decision Maker Discovery (New — inserted per project-owner direction, 2026-07-13)

**Status:** This module was named in `02-technical-architecture.md`'s module list from the very first documentation review, but no document ever assigned it its own implementation phase — it was silently absorbed into whatever came next (first assumed to be part of Business Analysis, then flagged as a gap blocking Email Generation). The project owner confirmed this was a real gap and directed it be inserted as its own phase before Gmail Integration.

This document is numbered `06` because that's where it conceptually belongs — docs/02's module list reads `...Lead Scoring → Decision Maker Discovery → Outreach Generator...`, i.e. between Business Analysis (`05`) and Email Generation. Docs `06` through `09` were renumbered up by one (to `07`–`10`) to make room for it (see `00-decision-log.md`). Its **implementation phase number is 7**, not 6 — Email Generation (Phase 6) was already built and approved before this module was requested, so it was implemented chronologically after Email Generation rather than before, even though it's documented ahead of it. See `docs/10-claude-code-implementation-rules.md`'s phase table.

## Purpose

For every `Qualified` company with no decision maker on file yet, find the single best contact to pitch — name, role, business email (if publicly available), and LinkedIn profile URL (if found) — and store how confident that match is. This is the required input to Email Generation's "Decision Maker Email" field.

## Trigger

Runs for every company with `Status = Qualified` where both `Decision Maker` and `Business Email` are still empty. A company already carrying a decision maker (from a prior run) is left alone.

## Sources (configurable priority order)

Configured via `config/decision-maker-sources.json`, tried in order until one returns a result:

1. **LinkedIn** — public company verification and decision-maker discovery only (reaffirms Decision 6/17). No automated messaging, ever.
2. **Company Website** — the company's own site (Team/Leadership/About/Contact pages), read the same way Website Research does, with the AI asked to extract a named individual strictly from that text.

## Hard rules

- **Never guess an email address.** An email is only ever recorded if it was found verbatim in source text (a LinkedIn profile field, or literal text on the company's own website). No pattern-based construction (e.g. `firstname@domain.com`) is permitted anywhere in this module.
- **Never generate a synthetic email address.** If no real email is found, `Business Email` stays empty — it is not filled with a placeholder or best-guess value.
- **Never invent a name.** If no specific individual is named in the available source text, the source reports "not found" rather than guessing from a generic team/role mention.

## Confidence

One of `High` / `Medium` / `Low` (the same vocabulary as Business Analysis's Confidence, `src/types/confidence.ts`) — how certain the match is, not a gate. `High` requires a name, role, and a directly-stated email all being present; `Medium` a name and role with no email; `Low` a name with no clear role. No dedicated CRM column exists for this (consistent with Confidence/Website Quality Signal elsewhere) — folded into the AI Notes entry.

## Output

Company record updated with: Decision Maker (name), Role, Business Email (if found), LinkedIn (profile URL, if found). `Status` is unchanged on success — it stays `Qualified`; Email Generation is what consumes the newly-populated contact info.

## Failure handling

- A source that throws (e.g. LinkedIn, not yet connected) is logged and skipped — the next source in priority order is still tried, exactly like the Search Engine's multi-source fallback (docs/03).
- **If no source finds a reliable decision maker: `Status = Needs Review`, with a stored reason. The workflow continues to the next company.** This is not treated as an error — it's a normal, expected outcome for companies with no public decision-maker information available.

## Implementation note

`src/decisionMakerDiscovery/` implements this exactly: `LinkedInDecisionMakerSource` is a connected-later placeholder (same honest pattern as the Phase 3 search sources and the Phase 4 Playwright fallback — no public API, no credentials, not worth shipping unverified); `WebsiteTeamPageSource` is real and working today, reusing Website Research's HTTP fetch/cheerio/content-cleaning pipeline with a new Team/Leadership/About/Contact page-category map (`findLinksByCategory`, generalized out of `pageSelection.ts` for this reuse).

Unlike Business Analysis and Email Generation, a source-level exception here does **not** get its own distinct "error" outcome — per this phase's explicit scope ("if no reliable decision maker is found, mark Needs Review and continue"), a source that throws is logged and treated the same as a source that genuinely searched and found nobody: try the next source, and if every source is exhausted either way, the company is marked `Needs Review`. This is a deliberately simpler rule than the AI-exception handling in the surrounding phases, chosen because it matches the instruction for this phase precisely rather than importing a pattern from elsewhere.
