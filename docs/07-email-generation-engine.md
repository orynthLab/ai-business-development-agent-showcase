# 06 — Email Generation Engine (Reconciled)

**Status:** Reconciled v2.0 — supersedes `05 - Email Generation Engine.pdf.pdf`. Business rules unchanged; only the upstream data contract is clarified to reflect Decision 3 (inputs now arrive after Website Research + Business Analysis, not directly from discovery).

## Purpose

Generate exactly one personalized cold outreach email (subject, body, signature) per qualified company, so that every email feels individually researched rather than templated.

## Inputs (from `05-business-analysis-and-service-matching.md`)

Company Name, Website, Business Summary, Best Matching Service, Opportunity Reason ("Why We Are Contacting"), Decision Maker Email, Decision Maker Name (if available).

- **Required:** Company Name, Website, Business Summary, Best Matching Service, Opportunity Reason, Decision Maker Email.
- **Optional:** Decision Maker Name — used if available, but its absence alone does not block sending. (This is a clarification of previously ambiguous wording, not a new rule: the original document flagged only Decision Maker Name as "if available" while leaving the rest ambiguous. Flag if this reading doesn't match your intent.)
- **If any required field is missing, the company is skipped** (not sent, not disqualified — held for the next run once the missing data is available).

## Structure (fixed 6-part template)

Greeting → Short introduction → One company observation → One service pitch → Single CTA → Signature.

- The observation must be pulled from the Website Research record (product, service, industry, business model, or target customers) — **never invent information; only use what was found during research.**
- **Only pitch ONE service** — the `Best Matching Service` from Business Analysis. Never try to sell every service in one email.
- Exactly one CTA (e.g. a 15-minute call, "would love to hear your thoughts"). Never pressure the recipient.
- Signature is a static, configurable block — the same for every email, not personalized.

## Subject line

Simple, non-clickbait, no spam words. Examples: "Idea for {{Company}}", "Quick suggestion for {{Company}}", "A small idea after visiting your website", "Possible automation opportunity."

## Tone

Professional, friendly, human, confident. Never sound like a marketing bot.

## Length

Preferred 120–150 words; hard maximum 180 words.

## Pre-send validation gate

All must pass before sending:

- Company name correct
- Recipient email address exists
- No placeholders remain
- Best Matching Service is selected
- Email length within limit
- No duplicate outreach (checked via the Google Sheets Upsert Service, `08-google-sheet-crm.md`)

**If any check fails: do not send.** Update the CRM with `Status = Needs Review`.

## Fallback for thin websites

If the Website Research record has no usable personalization detail (no Detected Signals), skip the company rather than fabricate an observation — consistent with the "never invent information" rule. This is a clarification, not a new rule.

## Handoff after generation

A successfully validated email proceeds to Gmail sending (see `09-follow-up-engine.md` for what happens after send, including reply detection and follow-up scheduling). A `Needs Review` email is not automatically retried — it awaits manual attention.

## Implementation note (Phase 6)

**Template selection** (a Phase 6 scope item not otherwise named in this document): the fixed 6-part structure above is not itself templated — what varies is subject-line style and CTA framing, selected deterministically from `Best Matching Service`/`Primary Contact Angle` (`src/emailGeneration/templates.ts`). The AI still writes the actual subject/body text within that style; nothing is filled in mechanically from a literal template string.

**CTA generation** is verified structurally, not just requested: the AI returns the CTA sentence separately from the body, and the response is rejected unless that exact sentence is genuinely present in the body (`src/emailGeneration/prompt.ts`) — "we asked for one CTA" and "we can confirm one CTA is actually there" are different guarantees; this enforces the latter.

**Decision Maker Discovery gap resolved.** At the time this phase was implemented, Decision Maker Discovery had no dedicated implementation phase — it was never assigned its own step in the original Claude Code Implementation Rules' development order, despite being named as a module in docs/02. This was flagged rather than silently worked around, and the project owner subsequently inserted it as its own phase (`docs/06-decision-maker-discovery.md`), positioned before Email Generation. Until that phase has actually run for a given company, `Decision Maker Email` (`businessEmail`) will still be empty, and this document's own skip-if-missing-required-field rule still applies.

Gmail sending is explicitly out of scope for this phase — `emailStatus` advances only as far as `'Generated'`; `Status` does not change from `'Qualified'` (sending, per docs/09, is what sets `Status = 'Waiting Reply'`).
