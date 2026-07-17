# Changelog

All notable changes to this project are recorded here, grouped by implementation phase (see `docs/10-claude-code-implementation-rules.md` for the phase plan and `docs/00-decision-log.md` for the full reasoning behind every decision referenced below).

## [Unreleased] — Post-v1.0: Gemini AI Provider (2026-07-14)

Requested directly by the project owner, outside the original 12-phase plan.

### Added
- **Gemini is now a real, working AI provider** — `src/ai/geminiProvider.ts`, via the official `@google/genai` SDK. `AI_PROVIDER=gemini` now works the same way `AI_PROVIDER=claude` does; GPT remains the only unconnected placeholder.
- `GEMINI_MODEL` config value (`AiConfig.geminiModel`, default `gemini-2.0-flash`).
- `tools/generate-refresh-token.ts` — a one-off setup script that performs the Gmail OAuth2 installed-app flow and prints a refresh token, so `GMAIL_REFRESH_TOKEN` never has to be obtained by hand.

### Security
- **Found and fixed: `.env.example` contained real, live secrets** (apparently overwritten from `.env` outside this session) — restored to a safe placeholder-only template. `.env` itself (gitignored) was unaffected.

## [1.0.0] — Phase 12: Production Fixes (2026-07-14)

Resolves the two blocking issues and the remaining needs-attention items from the Phase 11 Production Readiness Report. No new business features.

### Fixed
- **Manual Action is now enforced before every module that can change CRM state or contact a company** — Business Analysis, Decision Maker Discovery, Email Generation, and Gmail Integration all gained the same check Follow-up Engine already had (`isAutomationBlocked`, `src/core/manualAction.ts`). `Pause`, `Contact Personally`, and `Do Not Contact` now fully hold automation for a company; `High Priority` still never blocks anything. Previously, a `Do Not Contact` company's first email was still generated and sent.
- **`dailyEmailLimit` is now enforced** by both Gmail Integration and Follow-up Engine — each caps its own run's sends at the configured limit, leaving remaining candidates untouched for the next run. Previously this config value was loaded but never read anywhere.

### Added
- **The production composition root** (`src/pipeline/`): `dependencies.ts` wires every real client (Google Sheets, Claude, Gmail, Telegram, search/decision-maker sources, HTML fetcher) from configuration; `dailyPipeline.ts` runs all seven business stages in order and sends the Telegram summary. Exposed via `POST /run-pipeline` on the existing HTTP server — the single entry point the app was missing since Phase 1's stated plan ("each future module adds one HTTP route here").
- `manualActionSkippedCount` on `BusinessAnalysisRunResult`, `DecisionMakerDiscoveryRunResult`, `EmailGenerationRunResult`, and `GmailIntegrationRunResult`, for operational visibility into how many companies are currently held by a Manual Action.
- `AiConfig.model` — `ANTHROPIC_MODEL` now loads through the central `AppConfig`/`loadConfig()` path instead of being read directly inside `claudeProvider.ts`.

### Changed
- `extractJson()` (markdown-code-fence stripping before `JSON.parse`) consolidated into `src/core/jsonResponse.ts`, removing five duplicate copies across `businessAnalysis`, `decisionMakerDiscovery`, `emailGeneration`, `followUp` prompt builders, and `websiteResearch/summarize.ts`.
- `decisionMakerDiscovery/prompt.ts`'s local email-format check replaced with the already-shared `isLikelyValidEmailAddress` (`src/core/textValidation.ts`).
- Follow-up Engine's AI Notes now include the Follow-up Number on every attempt (generation error, generation rejection, send failure), not just a successful send.

### Not changed (considered, deliberately left alone)
- `runForEachCompany` (`src/core/runSafely.ts`) remains unused by the seven engines — each engine's loop does materially more than a generic map-with-runSafely (per-outcome CRM updates, counting, control flow), so force-adopting it risked regressions for a cosmetic gain.

## [Phase 11] Final Testing & Production Readiness (2026-07-14)

Verification only — no business rules changed. Produced the initial Production Readiness Report, which found the two issues fixed in Phase 12.

- Added `src/integration/endToEnd.test.ts` — full pipeline chain test (Discovery through Telegram Summary) against a shared in-memory CRM.
- Added `src/integration/manualActionEnforcement.test.ts` — proved Manual Action was enforced only in Follow-up Engine, not the other four modules.
- Extended `src/config/index.test.ts` to verify every required environment variable fails clearly and by name when missing.
- Confirmed failure isolation (search source, website, AI, Gmail, Telegram) and Google Sheets integrity (no duplicates, protected columns, AI Notes append, tag merge) via direct inspection of existing test coverage.
- Measured startup time, per-company processing time, and memory usage; documented approximate API call counts per pipeline cycle.
- Documentation review: fixed two stale README references (`src/core/`'s file list, the `config/` bullet's missing `decision-maker-roles.json`); flagged `ANTHROPIC_MODEL`'s config bypass (fixed in Phase 12).
- Code quality review: flagged the `extractJson()`/email-regex duplication and the unwired composition root (both fixed in Phase 12).

## [Phase 10] Telegram Notifications (2026-07-14)

- Added `src/telegram/`: `telegramClient.ts` (`TelegramBotNotifier`, real Bot API sender via `fetch`), `crmSnapshot.ts` (`computeCrmSnapshot` — Needs Review backlog, manual review alerts, most-recently-qualified companies), `dailySummary.ts` (`buildDailySummaryMessage`), `telegramNotificationEngine.ts` (`runDailySummaryNotification`).
- Daily summary combines this run's pipeline results with a live CRM snapshot — operational visibility, not just success notifications.
- "Top qualified companies" is explicitly a most-recently-qualified list, not a score-based ranking (Lead Scoring remains unimplemented).

## [Phase 9] Follow-up Engine (2026-07-13)

- Added `src/followUp/` and `src/gmail/replyDetection.ts`.
- Daily scheduler: reply detection first (via Gmail Thread ID), then Manual Action gating, the 3-email cap, the due-date check, then generate/validate/send one follow-up.
- A follow-up generation or delivery failure leaves `Status` unchanged (unlike Business Analysis/Email Generation's Needs Review pattern) so reply detection keeps running for that company.
- Added `Gmail Thread ID` as a CRM column (retroactive Phase 8 refinement).

## [Phase 8] Gmail Integration (2026-07-13)

- Added `src/gmail/`: `mimeMessage.ts`, `emailSender.ts` (`EmailSender`, `DryRunEmailSender`), `gmailClient.ts` (`GmailSender`, real sender via `googleapis`), `gmailIntegrationEngine.ts`.
- Sequential sending only, no parallel sends.
- `DRY_RUN` mode (default `true`): generates, validates, and updates the CRM exactly as a real send, but never calls the real Gmail API.
- `Gmail Message ID` stored after every confirmed send.
- A Gmail API failure is `Email Status = Failed` (retry-eligible), never `Needs Review`.

## [Phase 7] Decision Maker Discovery (2026-07-13)

- Added `src/decisionMakerDiscovery/` — inserted as its own phase after Email Generation was already complete, per project-owner instruction that it was a missing business module.
- Configurable source priority (`config/decision-maker-sources.json`) and role priority (`config/decision-maker-roles.json`).
- `WebsiteTeamPageSource` is real and working; `LinkedInDecisionMakerSource` is a connectivity placeholder (verification-only scope, never automated messaging).
- Never guesses or synthesizes an email address — only reports one found verbatim in source text.

## [Phase 6] Email Generation (2026-07-12)

- Added `src/emailGeneration/`.
- Fixed 6-part email structure; exactly one service pitched, exactly one call to action, verified as a genuine substring of the body.
- Full pre-send validation checklist (`validation.ts`): company name, valid recipient, no placeholders, length, duplicate-outreach prevention.
- An AI provider exception marks the company Needs Review with the error appended to AI Notes.

## [Phase 5] Business Analysis & Service Matching (2026-07-12)

- Added `src/businessAnalysis/`.
- Qualify/disqualify decision, best-matching-service selection, Primary Contact Angle, Confidence (High/Medium/Low), each recommendation requiring at least two evidence points.
- Deliberately excludes any lead-scoring formula — no source document defines the weighting, so `config.leadScoring.weights` remains an explicit `null` placeholder.

## [Phase 4] Website Research (2026-07-12)

- Added `src/websiteResearch/`.
- Content-cleaning layer strips navigation/footer/cookie-banner/duplicate text before summarization.
- Business Summary stored as structured Markdown (four required sections) for reuse by later phases.
- Retries once on failure before marking a company Needs Review.

## [Phase 3] Search Engine (2026-07-12)

- Added `src/searchEngine/`.
- Configurable source priority, lightweight discovery-time qualification, duplicate detection via the Upsert Service.
- All five documented sources (Google Search, Clutch, Product Hunt, Wellfound, Y Combinator Directory) wired behind the `SearchSource` interface but not yet connected — each throws a clear `SearchSourceNotConnectedError`, treated as a normal source outage.

## [Phase 2] Google Sheets CRM Integration (2026-07-12)

- Added `src/googleSheets/`.
- `GoogleSheetsUpsertService`: root-domain-based duplicate detection, AI Notes as append-only timestamped history, case-insensitive Tags merge, `Manual Action`/`User Notes` structurally un-overwritable (not exposed on `UpsertFields` at all).
- Public-suffix-aware root domain normalization (`.co.uk`, `.com.au`, etc.) via `tldts`.
- Controlled vocabulary for `Email Status` (`Pending`/`Generated`/`Sent`/`Failed`/`Needs Review`/`Replied`).

## [Phase 1] Project Structure & Configuration (2026-07-12)

- Initial project structure, `AppConfig`/`loadConfig()` (env vars + `config/*.json`), `CompanyRecord` as the canonical business model mapping one-to-one to every CRM column.
- Lead scoring formula left as an explicit, documented placeholder rather than an invented default.

## [Phase 0] Documentation Reconciliation (2026-07-12)

- Reconciled conflicting/missing requirements across the original source documents into `docs/00-decision-log.md` through `docs/10-claude-code-implementation-rules.md`.
- Established the phase plan, the canonical Technical Architecture doc, and the foundational decisions (AI provider abstraction, two-stage qualification, LinkedIn scope, Gmail-based reply detection, and others) that every later phase builds on.
