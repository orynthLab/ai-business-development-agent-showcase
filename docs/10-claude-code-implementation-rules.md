# 10 — Claude Code Implementation Rules (Reconciled)

**Status:** Reconciled v2.1 — supersedes `08 - Claude Code Implementation Rules.pdf.pdf`. Prohibitions, error handling, logging, and testing rules are unchanged. The development order is updated to match the phase structure approved by the project owner, most recently to insert Decision Maker Discovery as its own phase (2026-07-13) — see `00-decision-log.md`.

## General rules

- Read all documents in `docs/` before writing any code.
- Never skip a requirement. Never assume missing business rules — if documentation conflicts or is silent on something material, stop and ask.
- Keep the implementation simple. Avoid unnecessary abstractions.
- Do not add features that are not documented.

## Development order (mandatory, no skipping or reordering)

| Phase | Scope |
|---|---|
| 0 | Read documentation, review architecture, identify gaps, suggest improvements — **wait for approval** (this phase; completed via `00-decision-log.md`) |
| 1 | Project structure, configuration, environment |
| 2 | Google Sheets integration (including the Upsert Service, `08-google-sheet-crm.md`) |
| 3 | Search Engine (`03-search-engine-company-discovery.md`) |
| 4 | Website Research (`04-website-research-engine.md`) |
| 5 | Business Analysis & Service Matching (`05-business-analysis-and-service-matching.md`) |
| 6 | Email Generation (`07-email-generation-engine.md`) |
| 7 | Decision Maker Discovery (`06-decision-maker-discovery.md`) — inserted 2026-07-13, after Phase 6 was already complete and approved. Its *document* is numbered `06` (matching its conceptual position in docs/02's module order, ahead of Email Generation), but its *implementation phase number* is 7 — it was built after Email Generation, not before, per the project owner's explicit instruction to insert it "before Gmail Integration." Doc numbering and phase numbering are independent in this project (see, e.g., Google Sheets CRM: doc `08`, but Phase `2`). |
| 8 | Gmail Integration — sending only (`09-follow-up-engine.md`, Rule 1 and its Phase 8 implementation note). Reply detection (Rule 7) is explicitly deferred to Phase 9, since it's the mechanism that feeds Follow-up Engine's daily reply-check-first ordering, not a standalone concern — the project owner's Phase 8 kickoff scoped this phase to "Gmail Integration" (send) only and explicitly excluded Follow-up. |
| 9 | Follow-up Engine — daily scheduler, reply detection, follow-up send, 3-email cap (`09-follow-up-engine.md`, Rules 2–8 and its Phase 9 implementation note). Rule 9 (Telegram daily summary) is explicitly deferred to Phase 10. |
| 10 | Telegram Notifications — daily workflow summary combining this run's pipeline results with a live CRM snapshot (`02-technical-architecture.md`, step 14 and its Phase 10 implementation note; `09-follow-up-engine.md`, Rule 9). |
| 11 | Testing — end-to-end/integration/configuration/failure/Manual Action/CRM-integrity verification, performance measurement, documentation and code-quality review, and a Production Readiness Report (verification only — surfaced two blocking issues, resolved in Phase 12). |
| 12 | Production Fixes — Manual Action enforced before every module that can change CRM state or contact a company (Decision 63), the production composition root (`src/pipeline/`, Decision 68), `dailyEmailLimit` enforcement (Decision 65), and the remaining code/config cleanup from the Phase 11 report (Decisions 64, 66, 67, 69). Version 1.0. |

Implement one module at a time. Do not start the next module until the current one is complete and independently tested. After every completed module, report: what was implemented, files created/modified, how to test it, expected result, and any required configuration — then **stop and wait for approval** before continuing.

## Out of scope for Phase 1

PostgreSQL, Dashboard, Analytics, Multi-user support, Multi-agent architecture, AI Memory, Voice calling, WhatsApp integration, CRM integrations, Proposal generation, and (Reconciled per Decision 7) **compliance management (GDPR/CAN-SPAM/CASL, unsubscribe flows)**. These belong to future phases and must not be implemented now.

## Code quality

Clean, modular, readable, commented only where necessary, easy to modify. Avoid duplicated logic — reuse existing functions (e.g. the AI Provider Interface and the Google Sheets Upsert Service exist specifically so modules don't reimplement provider-switching or dedup logic independently).

## Error handling

A single company's failure must never stop the workflow: log the error, skip that company, continue with the rest. This applies at every phase, including the website-research retry-then-`Needs Review` path (`04-website-research-engine.md`, Decision 11) and the follow-up failed-send path (`09-follow-up-engine.md`, Decision 9).

## Logging

Every important action is logged: Workflow Started, Company Found, Duplicate Skipped, Website Researched, Website Research Retried, Email Generated, Email Sent, Email Send Failed, Google Sheet Updated, Follow-up Scheduled, Reply Detected, Workflow Completed, Error. Logs should help diagnose problems without reading the code.

## Secrets

Never hardcode API keys, secrets, tokens, or passwords. All credentials come from environment variables or n8n credentials. If a required credential is missing, stop that module and clearly tell the user what needs configuring.

## Google Sheets

All lead-record reads/writes go through the Upsert Service (`08-google-sheet-crm.md`). Never overwrite user-entered data (`Manual Action`, `User Notes`, `Tags`) except via the documented merge rules. Always check for a duplicate root domain before inserting a new row.

## Email sending

Pre-send validation (`07-email-generation-engine.md`) must pass before any send. Follow-up rules (`09-follow-up-engine.md`) must be respected, including the hard 3-email cap and the no-increment-on-failure rule.

## Testing

After every module: explain what was implemented, how to test it, and the expected result. Do not continue to the next module until the current one passes basic testing.

## Documentation

Update the README whenever a new setup step is added.

## n8n workflow style

Meaningful node names, grouped related nodes, notes where necessary — the workflow should be understandable even to a new user.

## Final decision heuristic

Whenever there are multiple valid implementation options, choose the simplest one that satisfies the documented requirements. If documentation conflicts or a business rule is genuinely undefined, stop and ask rather than guessing.
