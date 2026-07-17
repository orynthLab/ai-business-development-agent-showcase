# AI Business Development Agent

A personal, single-user automation that discovers companies, researches them, matches the best-fit service, generates personalized outreach, sends it, maintains a CRM, and follows up — without manual intervention.

**Status: Version 1.0.** All 12 phases complete — every business module (discovery through Telegram notifications), final testing and verification, and the production composition root that actually runs the whole pipeline end to end (`POST /run-pipeline`). See `docs/10-claude-code-implementation-rules.md` for the full phase plan and `CHANGELOG.md` for what changed each phase.

## Documentation

Full specifications live in `docs/`. Start with `docs/00-decision-log.md` — it records every decision that reconciled conflicts and gaps found in the original requirement documents. Everything in `docs/` is the source of truth for business behavior; this README only covers setup and code layout.

## Folder structure

- **`docs/`** — reconciled specifications (business rules, architecture, module specs). Read before changing any business logic.
- **`config/`** — declarative, non-secret configuration data expected to change over time without a code change: the business service catalog (`business-services.json`), search source priority (`search-sources.json`), decision-maker source priority (`decision-maker-sources.json`) and role priority (`decision-maker-roles.json`), and ICP definition — target company types, industries, employee range, countries, exclusions (`icp.json`). Seeded directly from `docs/01-business-prd.md` and `docs/03-search-engine-company-discovery.md`. Secrets and per-run numeric overrides live in `.env`, not here.
- **`prompts/`** — LLM prompt templates for Website Research, Business Analysis, and Email Generation. Empty until Phases 4–6.
- **`n8n/workflows/`** — exported n8n workflow JSON, one per module, added as each module is wired into the scheduler. Empty until Phase 2+.
- **`templates/`** — reusable content templates for Email Generation. Empty until Phase 6.
- **`logs/`** — runtime log output. Ignored by git.
- **`exports/`** — CRM exports/reports. Ignored by git.
- **`src/`** — the TypeScript implementation.
  - `src/config/` — loads and validates all configuration (env vars + the JSON files in `config/`) into one typed `AppConfig`. Fails fast with a specific, actionable error message if anything required is missing.
  - `src/core/` — cross-cutting infrastructure every module depends on: the structured JSON `logger`, the `AppError`/`ConfigError` types, `runSafely`/`runForEachCompany` (the helper that guarantees one company's failure never halts the rest of a run, a rule repeated across every business document), `date.ts` (`toIsoDate`/`addDays`, the CRM's date-column arithmetic), `textValidation.ts` (placeholder/email-format/word-count checks shared by Email Generation and Follow-up Engine's pre-send validation), `jsonResponse.ts` (`extractJson` — markdown-code-fence stripping shared by every module that parses a JSON response from the AI provider), and `manualAction.ts` (`isAutomationBlocked` — the single check every module that can change CRM state or contact a company runs before acting; Manual Action always overrides automation).
  - `src/types/` — shared TypeScript types; `CompanyRecord` is the canonical business model, mapping one-to-one with every CRM column in `docs/08-google-sheet-crm.md`; `confidence.ts` is the shared `Confidence` vocabulary used by both Business Analysis and Decision Maker Discovery. Type-only, no logic.
  - `src/googleSheets/` — the Google Sheets CRM integration: `client.ts` (service-account auth, connects to the "Leads" sheet, creates/validates its schema), `sheetMapping.ts` (the only place that converts between `CompanyRecord` and literal sheet columns), `rootDomain.ts` (public-suffix-aware duplicate-detection identity key), `tags.ts` (case-insensitive tag merge), `aiNotes.ts` (append-only timestamped history), `newCompanyRecord.ts` (new-row defaults), `testUtils.ts` (shared in-memory fake worksheet for tests, excluded from the production build), and `upsertService.ts` (`GoogleSheetsUpsertService` — the one service every future module uses to read/write leads).
  - `src/searchEngine/` — company discovery: `types.ts` (`RawCandidate`/`DiscoveryCriteria`), `discoveryCriteria.ts` (daily region/company-type rotation), `qualification.ts` (lightweight discovery-time qualification), `sources.ts` (the pluggable `SearchSource` interface and the configured-source registry), and `searchEngine.ts` (`runDiscovery` — the orchestrator).
  - `src/ai/` — the AI Provider Interface: `aiProvider.ts` (`AiProviderClient`, the config-driven factory), `claudeProvider.ts` (the real, working Claude adapter via `@anthropic-ai/sdk`), and `geminiProvider.ts` (the real, working Gemini adapter via `@google/genai`).
  - `src/websiteResearch/` — `htmlFetcher.ts` (HTTP fetch + a Playwright-fallback placeholder, composed so an unconnected fallback degrades gracefully), `pageSelection.ts`/`textExtraction.ts` (cheerio-based page discovery and text extraction, stripping nav/footer/cookie-consent DOM elements), `contentCleaning.ts` (boilerplate/duplicate-content removal between extraction and summarization), `contentLimits.ts` (configurable max-pages/max-content-size caps), `businessSummaryFormat.ts` (the structured-Markdown Business Summary contract and parser), `summarize.ts` (the AI research prompt and strict response validation), and `websiteResearchEngine.ts` (`researchCompany`/`runWebsiteResearch` — the orchestrator, with the retry-once-then-Needs-Review rule).
  - `src/businessAnalysis/` — `types.ts` (`BusinessAnalysisResult`; re-exports the shared `Confidence` type), `prompt.ts` (the qualification/service-matching prompt, grounded in the parsed Business Summary, and strict response validation requiring evidence, a 2-sentence cap on Opportunity Reason, and a Primary Contact Angle), and `businessAnalysisEngine.ts` (`analyzeCompany`/`runBusinessAnalysis` — the orchestrator; deliberately excludes any lead-scoring formula; an AI provider exception marks the company Needs Review with the error appended to AI Notes).
  - `src/decisionMakerDiscovery/` — `types.ts` (`DecisionMakerCandidate`/`DecisionMakerSource`), `prompt.ts` (the extraction prompt and strict validation — never invents a name, never accepts an email that doesn't look real), `sources.ts` (`LinkedInDecisionMakerSource` — a connectivity placeholder — and `WebsiteTeamPageSource`, real and working, reusing Website Research's fetch/cheerio pipeline against Team/Leadership/About/Contact pages), and `decisionMakerDiscoveryEngine.ts` (the priority-ordered, per-source-fallback orchestrator).
  - `src/emailGeneration/` — `types.ts`, `templates.ts` (deterministic subject/CTA style selection — "Template selection" — by Best Matching Service/Primary Contact Angle), `prompt.ts` (the email-generation prompt and strict response validation, including verifying the claimed CTA is genuinely present in the body), `validation.ts` (the full pre-send checklist from docs/07), and `emailGenerationEngine.ts` (`generateEmailForCompany`/`runEmailGeneration` — the orchestrator; does not send anything).
  - `src/gmail/` — `mimeMessage.ts` (builds and base64url-encodes the raw RFC 2822 message Gmail's API expects), `emailSender.ts` (the `EmailSender` interface and `DryRunEmailSender`, the `DRY_RUN`-mode no-op that never fabricates a message/thread id), `gmailClient.ts` (`GmailSender`, the real sender via `googleapis`, plus `createEmailSender`/`createConfiguredReplyDetector` — pick real vs. dry-run/no-op from config), `replyDetection.ts` (`GmailReplyDetector` — checks a Gmail thread for a genuine reply, filtering out our own sent messages and bounces/auto-replies via header checks; `NoOpReplyDetector` for `DRY_RUN`), and `gmailIntegrationEngine.ts` (`runGmailIntegration` — sends strictly sequentially, re-validates each email immediately before sending, and applies Decision 9: a Gmail API failure is `Failed` and retry-eligible, never `Needs Review`).
  - `src/followUp/` — `types.ts`, `prompt.ts` (the follow-up prompt — references the previous email without repeating it — and response parsing), `validation.ts` (Rule 4's checklist: shorter than and not identical to the previous email, on top of the shared checks in `src/core/textValidation.ts`), and `followUpEngine.ts` (`runFollowUpEngine` — the daily scheduler: reply check first, then manual-action gating, the 3-email cap, the due-date check, then generate/validate/send one follow-up, strictly sequentially).
  - `src/telegram/` — `types.ts` (`DailyRunResults` — whatever stage results the caller assembles for the day; `CrmSnapshot` — live operational state), `telegramClient.ts` (`TelegramBotNotifier`, the real sender via Node's built-in `fetch` — no SDK needed for a single Bot API call), `crmSnapshot.ts` (`computeCrmSnapshot` — the current Needs Review backlog, manual review alerts, and most-recently-qualified companies, read directly from the CRM), `dailySummary.ts` (`buildDailySummaryMessage` — the pure, fully-tested message formatter), and `telegramNotificationEngine.ts` (`runDailySummaryNotification` — ties the above together; a Telegram outage is reported in the result, never thrown).
  - `src/pipeline/` — the production composition root (Phase 12): `dependencies.ts` (`buildPipelineDependencies` — wires every real client from config: Sheets, Claude, Gmail sender/reply detector, Telegram, search/decision-maker sources, HTML fetcher) and `dailyPipeline.ts` (`runDailyPipeline` — chains all seven stages unconditionally in order, then sends the Telegram summary).
  - `src/server.ts` / `src/index.ts` — a minimal HTTP server (Node's built-in `http`, no framework) with `GET /health` and `POST /run-pipeline` — the latter is what actually runs the pipeline in production; see below.

## Why an HTTP server as the integration seam

n8n orchestrates scheduling and visual flow (`docs/02-technical-architecture.md`); the actual business logic (Sheets access, AI calls, scraping, email sending) is easier to write, test, and version as plain TypeScript than as n8n Code-node snippets, which run sandboxed and can't cleanly import npm packages like `googleapis` or `playwright`. `POST /run-pipeline` is a single entry point running the entire daily workflow (Discovery through Telegram) — an OS-level scheduler (cron, Windows Task Scheduler) can call it directly on a timer, and/or an n8n workflow can call the same route from one HTTP Request node; see `DEPLOYMENT.md` for both. This is a technical implementation choice, not a business rule — it can be swapped for a different integration pattern later without touching any business logic.

## Configuration

1. Copy `.env.example` to `.env` and fill in every value — the app fails fast at startup and names the exact variable that's missing.
2. Adjust `config/business-services.json`, `config/search-sources.json`, or `config/icp.json` only if your target market genuinely differs from the documented defaults.

## Running

```
npm install
npm run dev        # starts the server with auto-reload on http://localhost:3000
curl -X POST http://localhost:3000/run-pipeline   # runs one full daily cycle
```

See `DEPLOYMENT.md` for running this as a scheduled job (cron/Task Scheduler) or from n8n.

## Testing

```
npm test            # runs the full test suite once
npm run test:watch  # re-runs on file changes
npm run typecheck   # type-checks without emitting
```

**Expected result:** all tests pass, `npm run typecheck` reports no errors, and — after `npm run dev` with a filled-in `.env` — `curl http://localhost:3000/health` returns `{"status":"ok"}`.

## Known limitations (deliberate, documented placeholders)

Every phase in `docs/10-claude-code-implementation-rules.md` is complete — this is v1.0, not a partial build. The following are intentional scope decisions, not gaps to be filled later without a project-owner decision first:

Lead scoring (a numeric score/weighting formula) remains unimplemented by design — `config.leadScoring.weights` is still the documented placeholder from Phase 0, and "Top qualified companies" in the Telegram summary is explicitly a most-recently-qualified list, not a score-based ranking, for the same reason.

**`DRY_RUN` defaults to `true`.** Until you explicitly set `DRY_RUN=false` in `.env`, Gmail Integration and Follow-up Engine both generate, validate, and update the CRM exactly as they would on a real send, but never call the real Gmail API and never fabricate a `Gmail Message ID`/`Gmail Thread ID`. Reply detection can't find a reply for a company sent under `DRY_RUN` either, since no real Gmail thread was ever created for it — flip `DRY_RUN` off only once you've verified the pipeline end-to-end.

**LinkedIn as a Decision Maker Discovery source is a placeholder for the same reason as the search sources below** — no public API for compliant, non-scraping lookup, so `LinkedInDecisionMakerSource` throws until a real integration decision is made. The Company Website source is real and working, so a company's own Team/Leadership/About/Contact pages are already a functioning path to a decision maker today; LinkedIn just isn't yet.

**Search source connectivity is intentionally a placeholder.** None of the five documented sources (Google Search, Clutch, Product Hunt, Wellfound, Y Combinator Directory) have a specified integration method in any source document, and two of them (Clutch, Wellfound) have no public API at all. `src/searchEngine/sources.ts` wires all five into the pipeline correctly and each documents exactly what it needs, but each currently throws a `SearchSourceNotConnectedError` until a real API/scraping decision is made — the discovery engine treats this exactly like any other source outage (log it, skip, continue), so nothing else is blocked by it. The approved future connectivity plan (Google Custom Search/SerpAPI, Product Hunt's official API, Y Combinator directory parsing, Clutch/Wellfound via Playwright, LinkedIn for verification only, no automated messaging) is recorded in `docs/00-decision-log.md` but not implemented until a phase requires it.

**GPT and the Playwright fallback in Website Research are placeholders for the same reason** — `src/ai/aiProvider.ts` and `src/websiteResearch/htmlFetcher.ts` wire them into their respective interfaces correctly, but only the Claude/Gemini adapters and the primary HTTP+cheerio fetch path are actually connected right now. Gemini (`src/ai/geminiProvider.ts`, via the official `@google/genai` SDK) is real and working — set `AI_PROVIDER=gemini` and `GEMINI_API_KEY` to use it instead of Claude.
