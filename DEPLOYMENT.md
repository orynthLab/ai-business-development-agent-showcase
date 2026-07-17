# Deployment Guide

This covers taking the AI Business Development Agent from a cloned repo to a running, scheduled daily workflow. Read `README.md` first for what the system does and how it's structured.

## 1. Prerequisites

- **Node.js 18 or later** (the app uses Node's built-in `fetch` — Telegram sending, the primary website fetcher, and Gmail's `googleapis` client all depend on it).
- **A Google Cloud service account** with the Sheets API enabled, and a target Google Sheet shared with that service account's email address (Editor access). Download its JSON key file.
- **A Google Sheet** to use as the CRM. It can be empty — the app creates the `Leads` sheet and its header row automatically on first connection if missing.
- **A Gmail account** to send outreach from, with an OAuth2 "installed app" client (Client ID + Secret) and a refresh token with the `https://www.googleapis.com/auth/gmail.send` and (for reply detection) `https://www.googleapis.com/auth/gmail.readonly` scopes. Generating a refresh token is a one-time interactive OAuth flow — do this locally with any standard Google OAuth2 playground/script, then store the resulting refresh token in `.env`; the app itself never runs the interactive consent flow.
- **A Telegram bot** (create one via [@BotFather](https://t.me/BotFather)) and the numeric chat ID you want the daily summary sent to.
- **An Anthropic API key** (the only connected AI provider today — see "Known limitations" in `README.md`).

## 2. Configuration

1. Copy `.env.example` to `.env` and fill in every value. The app fails fast at startup and names the exact missing variable — there is no way to start it half-configured.
2. Review `config/icp.json`, `config/business-services.json`, `config/search-sources.json`, `config/decision-maker-sources.json`, and `config/decision-maker-roles.json`. These are safe, sane defaults seeded from the source documents — only change them if your target market or service catalog genuinely differs.
3. **Start with `DRY_RUN=true`** (the default). In this mode Gmail Integration and Follow-up Engine generate, validate, and update the CRM exactly as they would on a real send, but never call the real Gmail API and never fabricate a `Gmail Message ID`/`Gmail Thread ID`. Run the full pipeline this way at least once before flipping it off.

## 3. Install, build, verify

```
npm install
npm run typecheck   # should report no errors
npm test            # should report all tests passing
npm run build        # compiles to dist/
```

## 4. Run it

```
npm start            # or: npm run dev (auto-reload, for local iteration)
curl http://localhost:3000/health          # {"status":"ok"}
curl -X POST http://localhost:3000/run-pipeline   # runs one full daily cycle
```

`POST /run-pipeline` runs Discovery → Website Research → Business Analysis → Decision Maker Discovery → Email Generation → Gmail Integration → Follow-up → Telegram Summary, against the configured Google Sheet, and returns the run's combined results as JSON. It's synchronous — the HTTP response only comes back once the full cycle (including the Telegram send) has finished. For a typical daily batch, expect this to take anywhere from under a minute to several minutes, dominated by AI provider and Gmail API latency, not application code (see the Performance section of the Production Readiness Report).

A dependency-wiring or unexpected failure returns HTTP 500 with a clear JSON `message` rather than crashing the process; every per-company failure inside the pipeline is already isolated (logged, skipped, continue) and never surfaces as an HTTP error at all.

## 5. Scheduling

`POST /run-pipeline` is a single entry point deliberately designed to support either of these equally well — pick whichever fits your environment; nothing else in the app needs to change.

### Option A — OS-level scheduler (simplest)

Run the server continuously (e.g. as a systemd service, a Windows service, or under `pm2`), and have cron / Windows Task Scheduler hit the endpoint once a day:

```bash
# crontab -e — runs once daily at 9am
0 9 * * * curl -X POST http://localhost:3000/run-pipeline >> /var/log/agent-pipeline.log 2>&1
```

```powershell
# Windows Task Scheduler — daily trigger, action:
powershell.exe -Command "Invoke-RestMethod -Method Post -Uri http://localhost:3000/run-pipeline"
```

### Option B — n8n

Add an n8n workflow with a Schedule Trigger node (daily) feeding into a single HTTP Request node: `POST http://<host>:3000/run-pipeline`. No further n8n logic is needed — the entire pipeline runs server-side in one call. This is the integration path referenced throughout `docs/02-technical-architecture.md`.

## 6. Monitoring

- The app logs structured JSON events to stdout for every stage transition (`Discovery Started`/`Completed`, `Email Sent`, `Follow-up Engine Completed`, etc.) — redirect this to a log file or your platform's log aggregator.
- The Telegram daily summary is the primary at-a-glance health check: it reports this run's counts per stage, every error encountered, the current Needs Review backlog, and named manual-review alerts. If Telegram itself is unreachable, the pipeline still completes and reports the failure in the JSON response and logs (`Telegram Daily Summary Failed`) — it never blocks or is blocked by the rest of the run.
- The Google Sheet itself is the source of truth for company-level state — `AI Notes` on any row has a full timestamped history of every automated decision made about that company.

## 7. Going live (turning off `DRY_RUN`)

1. Run `POST /run-pipeline` at least once with `DRY_RUN=true` and confirm the Telegram summary and the Sheet's `AI Notes`/`Email Status` columns look correct.
2. Set `DRY_RUN=false` in `.env` and restart the process.
3. Trigger one real run and verify: a real `Gmail Message ID`/`Gmail Thread ID` appears on the sent row, and the email actually arrives (check the recipient's Gmail account or your own sent folder).
4. Set a conservative `DAILY_EMAIL_LIMIT` for the first few days — it's enforced independently by both Gmail Integration and Follow-up Engine (see Decision 65 in `docs/00-decision-log.md`).

## 8. Rollback / troubleshooting

- **Startup fails immediately**: the error names the exact missing/invalid environment variable — fix `.env` and restart. Nothing partially starts.
- **`Could not read Google service account credentials`**: check `GOOGLE_SHEETS_CREDENTIALS_PATH` points to a real, valid JSON key file, and that the sheet is shared with that service account's `client_email`.
- **A single company stuck at `Needs Review`**: check its `AI Notes` column — every module appends a specific, timestamped reason there. This is expected, normal operation for data-quality issues (a malformed AI response, an unreachable website) — not a bug.
- **Nothing being sent at all**: check `Manual Action` isn't set to `Pause`/`Contact Personally`/`Do Not Contact` on the rows in question (Manual Action always overrides automation, per Decision 63), and check `DAILY_EMAIL_LIMIT` hasn't already been reached for the day.
- **Reverting a bad deploy**: the app has no database migrations and no persisted local state beyond the `.env`/`config/*.json` files — reverting to a previous build and restarting the process is always safe. The Google Sheet itself is never destructively modified; every write is either an append (AI Notes) or a same-row field update.
