# 02 — Technical Architecture (Reconciled)

**Status:** Reconciled v2.0 — canonical base is `02 - Technical Architecture.pdf.pdf`; non-conflicting detail merged in from `Technical Architecture Specification.pdf`. See `00-decision-log.md`, Decision 1.

## Scope

This document covers technical architecture only. Business rules live in `01-business-prd.md`. This project is for a single user; it is not a SaaS platform.

## Core objective (carried from canonical draft)

The objective is **not** to scrape companies. The objective is **not** to send bulk emails. The objective is to research real opportunities and pitch the single best-fit service, the way an experienced Business Development Executive would.

> Note on the illustrative quality-ratio example: the canonical draft used "8 qualified companies is better than 100 random companies"; the other draft used "20 qualified is better than 200 random." Both are illustrative only. The actual operative daily target is **20 qualified companies**, as defined in `03-search-engine-company-discovery.md` — that document is the single source of truth for this number.

## Modules

Each module has a single responsibility and communicates with others using structured data; no module depends on another's internal implementation.

1. Search Engine (lightweight qualification only — Decision 3)
2. Duplicate Detection (via the Google Sheets Upsert Service — Decision 4)
3. Website Research
4. Business Analysis & Service Matching (full qualification — Decision 3)
5. Lead Scoring
6. Decision Maker Discovery
7. Email Generation
8. Email Quality Verification
9. Email Delivery (Gmail)
10. Google Sheets CRM (including the Upsert Service)
11. Follow-up Engine
12. Telegram Notification

> Reconciliation note: the two drafts disagreed on whether Duplicate Detection and Email Quality Verification are their own modules or folded into others. This document keeps them as explicit, separately testable modules — this is a non-conflicting clarification, not a business-rule change.

## Tech stack

| Concern | Choice |
|---|---|
| Workflow engine | n8n |
| Browser automation | Playwright (fallback when lightweight HTTP fetch/parse fails or the site is JS-rendered — see `04-website-research-engine.md`) |
| AI models | Claude (primary), GPT, Gemini — all behind one **AI Provider Interface** (Decision 5); switching providers is a config change only, never a workflow/code change |
| CRM | Google Sheets — no database in Phase 1 |
| Email | Gmail API (send + reply detection, Decision 8) |
| Notifications | Telegram Bot |
| Search sources | Google Search, Clutch, Product Hunt, Wellfound, Y Combinator Directory (LinkedIn is verification-only, not a discovery source — see `03-search-engine-company-discovery.md`) |
| Configuration | Environment variables |
| Logging | Structured JSON logs |

### AI Provider Interface (Decision 5)

Every module that calls an LLM does so through one interface (e.g. `generate(prompt, context) -> result`), never against a provider SDK directly. Provider-specific request/response formatting, retries, and error handling live behind this interface. The active provider is selected purely by configuration (e.g. `AI_PROVIDER=claude|gpt|gemini`); no module-level branching on provider name is permitted.

## Daily workflow (updated for two-stage qualification, Decision 3)

1. Start Scheduler / Load Configuration
2. Select Region & Company Type
3. Discover Companies (lightweight qualification: ICP, employee size, country)
4. Duplicate check (Upsert Service — skip if already known, update `Last Seen`/`Times Found`)
5. Research Website (retry once on failure — Decision 11; `Needs Review` if still failing)
6. Business Analysis & Service Matching (full qualification questions, service match; disqualify with reason if no match)
7. Calculate Lead Score
8. Find Decision Maker (LinkedIn verification-only, Decision 6)
9. Generate Personalized Email
10. Validate Email (pre-send quality gate)
11. Send Email (Gmail API)
12. Update Google Sheet CRM
13. Schedule Follow-up
14. Send Telegram Summary

Every step must complete successfully before moving to the next for a given company. If one company fails, the workflow continues with the remaining companies (see `10-claude-code-implementation-rules.md`).

## Implementation note (Phase 10 — Telegram Notifications)

Step 14's "Send Telegram Summary" is not detailed anywhere else in the source documents beyond its name, so its exact content is a Phase 10 design decision, built in `src/telegram/`:

- **Two distinct kinds of stat, combined into one message.** *This run's* results (companies discovered/researched/analyzed/emailed/followed-up, and every error encountered) come from whichever stage orchestrators actually ran (`DailyRunResults`, `src/telegram/types.ts`) — since Phase 12, `runDailyPipeline` (`src/pipeline/dailyPipeline.ts`) runs every stage unconditionally and assembles this itself, so in practice nothing is ever omitted; the "a stage that didn't run is simply omitted" behavior remains correct for any caller that runs a subset of stages directly. Separately, a *live CRM snapshot* (`computeCrmSnapshot`, `src/telegram/crmSnapshot.ts`) reports the current Needs Review backlog, which companies specifically need manual attention, and the most recently qualified companies — standing operational state, not a per-run delta, per the project owner's framing ("operational visibility, not just success notifications").
- **"Top qualified companies" is explicitly not a score-based ranking.** Lead Scoring remains unimplemented (Decision, Phase 0/5) — there is no `Lead Score`/`Priority` value to rank by. This lists the most recently qualified companies instead, and the message says so plainly rather than inventing a fake ranking.
- **Manual review alerts cover both `Status = Needs Review` and a Follow-up Engine failure**, where `Status` is deliberately left unchanged (Decision 50) and only `Email Status = Needs Review` signals the problem — without this second check, a follow-up stuck mid-conversation would never surface here.
- **The Telegram Bot API is called directly via Node's built-in `fetch`** (`src/telegram/telegramClient.ts`) — no SDK dependency, since it's a single, well-documented, official REST call (`POST /bot<token>/sendMessage`), unlike the unofficial-scraping search sources that remain placeholders.
- **A Telegram send failure is logged and reported in the return value, never thrown** — a notification-channel outage must never be mistaken for a workflow failure.

## Implementation note (Phase 12 — the production composition root)

Every module through Phase 10 was built and independently tested in isolation; nothing was actually wired to run in the deployed application until Phase 12. `src/pipeline/` is the composition root:

- **`dependencies.ts`** (`buildPipelineDependencies`) is the one place that turns configuration into every real client the pipeline needs: connects to the actual Google Sheet, builds the real Claude provider, the real Gmail sender and reply detector (or their `DRY_RUN`/no-op equivalents), the configured search and decision-maker sources, the composite HTML fetcher, and the real Telegram notifier.
- **`dailyPipeline.ts`** (`runDailyPipeline`) runs all seven stages, unconditionally and in the documented order, against one connected Sheet, then sends the Telegram summary — this is what step 14's "Send Telegram Summary" and every step before it actually add up to at runtime.
- **One route, not one per stage**: `POST /run-pipeline` (`src/server.ts`) runs the whole chain. The project owner's Phase 12 kickoff explicitly asked for "a single application entry point" supporting "both scheduled execution and future n8n integration" — one HTTP route serves both: an OS-level scheduler (cron, Windows Task Scheduler) can call it directly on a timer, and an n8n workflow can call the same route from a single HTTP Request node. See the Deployment Guide for how to wire either one up.

## Duplicate detection strategy (merged from the second draft)

Root-domain normalization is the identity key: `company.com`, `www.company.com`, `blog.company.com`, and `careers.company.com` all resolve to the same company. On a match, update `Last Seen` and increment `Times Found`; never create a duplicate CRM row. Implemented once, centrally, in the Google Sheets Upsert Service (`08-google-sheet-crm.md`, Decision 4) — not reimplemented per module.

## Configuration (merged config key list — no defaults are asserted here; see the Configuration Reference to be produced in Phase 1)

Daily Lead Limit, Daily Email Limit, Lead Score Threshold, Target Regions, Target Company Types, Employee Range, Follow-up Days, Maximum Follow-ups, Search Sources (priority order), Working Hours (per region), Business Services (references the master catalog in `01-business-prd.md`), Email Signature, Telegram Chat ID, Google Sheet ID, AI Provider.

## Folder structure

```
project/
  docs/
  prompts/
  config/
  n8n/
    workflows/
  templates/
  logs/
  exports/
  README.md
```

Keep it minimal — this is a personal automation project, not enterprise SaaS. No unnecessary folders.

## Success criteria (merged from the second draft)

- The architecture is modular; every module works and is testable independently.
- Duplicate outreach is never sent.
- Every contacted company was actually researched.
- Every email is personalized — none are generic.
- The Google Sheet always reflects the latest CRM state.
- Configuration changes never require code changes.
- Future modules (Postgres, dashboard, etc.) can be added without redesigning what's built in Phase 1.
