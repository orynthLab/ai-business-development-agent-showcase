# Release Notes — Version 1.0.0

## What this is

A personal, single-user AI Business Development Agent: it discovers prospective companies, researches their websites, decides whether each is a genuine opportunity and which service to pitch, finds a decision maker, writes and sends a personalized outreach email, follows up up to twice if there's no reply, and reports a daily operational summary to Telegram — all against a Google Sheet as the CRM. Built across 12 phases, each independently tested and approved before the next began.

## What's real and working today

- **Google Sheets CRM** — the single source of truth. Duplicate-safe (root-domain matching), with `Manual Action` and `User Notes` structurally protected from any automated overwrite, `AI Notes` as an append-only timestamped history, and case-insensitive `Tags` merging.
- **Company discovery** with configurable ICP filtering (country, company type/industry, employee range) and daily-limit-aware source rotation.
- **Website research** — real HTTP fetch + Cheerio parsing, content cleaning (strips nav/footer/cookie-banner noise), and a structured-Markdown Business Summary consumed by every later stage.
- **Business analysis** — a qualify/disqualify decision, single best-matching-service selection, and a Confidence rating, every recommendation grounded in at least two cited pieces of evidence from the researched site. Never invents a fact.
- **Decision maker discovery** — finds a real, named contact and their email *only if it's written verbatim* on the company's own site (Team/Leadership/About/Contact pages); never guesses or constructs an email address.
- **Email generation** — one personalized email per company, a fixed structure, exactly one call to action, a full pre-send validation checklist.
- **Gmail sending** — real, via a service account-free OAuth2 flow; sequential (no parallel sends); `DRY_RUN` mode lets the entire pipeline run safely with no real email ever sent, for as long as you want to keep testing.
- **Follow-up engine** — up to two follow-ups, reply detection via the Gmail thread, a hard 3-email cap, and full respect for Manual Action throughout.
- **Telegram daily summary** — this run's results plus a live operational snapshot (Needs Review backlog, named manual-review alerts, most-recently-active companies).
- **The production composition root** — `POST /run-pipeline` runs the entire chain in one call, ready for either a plain OS-level scheduler or an n8n workflow to trigger it.
- **Manual Action always overrides automation**, enforced consistently across every module that can change CRM state or contact a company — not just the one module it happened to be built into first.

## What's an intentional, documented placeholder (not a bug)

These were explicitly scoped out, not overlooked — each is wired into its interface and ready to be connected the moment a real integration decision is made:

- **GPT and Gemini** as AI providers (Claude is the only connected one).
- **Playwright** as a fallback website fetcher for JS-rendered sites (the primary HTTP+Cheerio fetch handles the large majority of company sites).
- **Google Search, Clutch, Product Hunt, Wellfound, and the Y Combinator Directory** as discovery sources — none has a documented, verified integration method in the source requirements, and two have no public API at all.
- **LinkedIn** as a decision-maker source — verification-only scope by design; automated LinkedIn messaging was never in scope.
- **Lead scoring** — no numeric scoring formula exists in the original requirements, so `config.leadScoring.weights` stays an explicit `null` rather than an invented default. "Top qualified companies" in the Telegram summary is a most-recently-qualified list, not a score ranking, for the same reason.

## By the numbers

- **12 phases**, each shipped independently, tested, and approved before the next began.
- **69 documented decisions** (`docs/00-decision-log.md`) recording every place a source-document gap, conflict, or ambiguity was resolved — and why.
- **347 tests across 50 test files**, all passing; a clean `npm run typecheck` and `npm run build`.
- **Two production-blocking issues found during Phase 11's dedicated verification pass, both fixed in Phase 12**: Manual Action wasn't enforced before the first email, and no HTTP/CLI entrypoint existed to actually run the pipeline.

## Where to go next

- `README.md` — architecture, folder structure, what's a placeholder and why.
- `DEPLOYMENT.md` — how to configure, run, and schedule this in production.
- `CHANGELOG.md` — what changed in each phase.
- `docs/00-decision-log.md` — the full reasoning behind every non-obvious decision made along the way.
