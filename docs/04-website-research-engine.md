# 04 — Website Research Engine (Drafted — Reconciled per Decision 2)

**Status:** This document did not previously exist as a real spec — the original file at this position in the doc set was a mislabeled duplicate of the PRD. This is a drafted spec, built only from business rules and cross-references already present in the other documents (the PRD's "visit official website / read important pages / generate a business summary / identify the best service to pitch" language, and the "About, Products/Services, Solutions, Contact pages" language from the original Search Engine document). No new business behavior is introduced beyond what Decision 11 explicitly adds (the retry rule). Please review this document carefully before it is treated as final.

## Purpose

For every company that passes lightweight discovery qualification (`03-search-engine-company-discovery.md`), visit its official website and produce a structured research record. This record is the required input to Business Analysis & Service Matching (`05-business-analysis-and-service-matching.md`) and, downstream, to Email Generation (`07-email-generation-engine.md`).

## Trigger

Runs once per company with `CRM Status = New` (post lightweight qualification, pre Business Analysis), using the `Website` field already collected during discovery.

## Fetching strategy

- **Primary:** lightweight HTTP fetch + HTML parse of the site's key pages.
- **Fallback:** Playwright (per `02-technical-architecture.md`'s tech stack — "handle JS sites, fallback when normal scraping fails"), used when the primary fetch fails, times out, or the page is clearly JS-rendered with no usable static content.

## Pages visited ("important pages")

Home, About, Services / Solutions / Products, Contact — this is the page set already implied by the qualification questions in the original Search Engine document ("About, Products/Services, Solutions, Contact pages"). If a page doesn't exist or isn't linked from the homepage, it is simply skipped — it does not fail the research step.

## Output record

| Field | Description |
|---|---|
| Business Summary | Structured Markdown (Reconciled per Phase 4 refinement 3 — see `src/websiteResearch/businessSummaryFormat.ts`): "## What They Do", "## Who They Serve", "## Products & Services", "## Notable Signals" — grounded only in text actually found on the site, and reusable as structured data by later phases rather than re-parsed prose |
| Detected Signals | Concrete observations usable for personalization: stated pain points, recent launches/news, apparent tech stack, growth signals |
| Website Quality Signal | A coarse modern-vs-outdated assessment (feeds the "Website Quality" lead-scoring factor and the "has a modern website?" qualification question in `05-business-analysis-and-service-matching.md`) |
| Pages Visited | Which of the target pages were actually found and read |
| Researched At | Timestamp |

The rule already established in `07-email-generation-engine.md` — never invent information, only use what was actually found during research — applies here as the point of origin for that data: nothing enters the Business Summary or Detected Signals that wasn't present in the fetched page content.

## Retry and failure handling (Reconciled per Decision 11)

- If the website cannot be fetched or parsed (unreachable, timeout, blocked, or no usable content on any target page), **retry once**.
- If the retry also fails: do **not** disqualify the company. Set `Status = Needs Review`, store the failure reason (e.g. "Website unreachable after retry"), log the error, and continue the workflow with the next company — consistent with the project-wide rule that a single company's failure never halts the workflow.
- A successful retry proceeds normally; the record is not flagged in any way for having needed a retry.

## Non-goals

This module does not qualify the company, does not match a service, and does not score the lead — those are the responsibility of `05-business-analysis-and-service-matching.md`, which consumes this record as input.

## Implementation note (Phase 4)

Business Summary / Detected Signals generation is a genuine summarization task, not mechanical extraction — implemented via the AI Provider Interface (`src/ai/`), with a real, working Claude adapter (the documented default provider). GPT/Gemini adapters are wired into the same interface but not yet connected (same honest placeholder pattern as the Phase 3 search sources).

There is no dedicated CRM column for "Website Quality Signal" (docs/08's schema only has "Website Quality" as a *Lead Scoring factor*, not a stored column) — it's carried in the in-memory research record and folded into the AI Notes entry the orchestrator appends (e.g. "Website researched. Site quality: Modern."), rather than invented as a new sheet column without approval.

The Playwright fallback described above is not installed/wired up yet — `src/websiteResearch/htmlFetcher.ts`'s `PlaywrightHtmlFetcher` is a placeholder for the same reason the Phase 3 search sources were left unconnected (no verified target to test against, real infra cost to install). The primary HTTP + HTML-parse path (`HttpHtmlFetcher`, using `cheerio`) is fully real and covers the large majority of company sites; the composed fetcher degrades gracefully (treats an unconnected fallback as "page unavailable") rather than blocking research for sites that don't actually need JS rendering.

## Implementation note (Phase 4 refinements, approved after initial Phase 4 review)

1. **Content cleaning** (`src/websiteResearch/contentCleaning.ts`) runs between text extraction and AI summarization: pattern-based removal of cookie/consent/legal/copyright/nav-label boilerplate, plus removal of any text segment duplicated verbatim across 2+ fetched pages (nav/footer text extracted identically on every page). Structural nav/footer/header/cookie-consent DOM elements are additionally stripped at the HTML level in `textExtraction.ts`, before text is ever flattened — more reliable than pattern-matching after the fact. **Known limitation:** the cross-page dedup heuristic assumes content repeated across pages is boilerplate; if two genuinely distinct pages happen to share substantial identical prose, that shared text is dropped from both. This hasn't caused an issue in testing but is a real edge case worth knowing about.
2. **Page and content limits** (`src/websiteResearch/contentLimits.ts`, configurable via `WEBSITE_RESEARCH_MAX_PAGES` / `WEBSITE_RESEARCH_MAX_CONTENT_CHARS`, defaults 8 and 60,000): caps total pages fetched per company and total combined content size fed to the AI provider.
3. Business Summary's structured-Markdown format, above.
4. AI response validation was tightened accordingly: a `businessSummary` that doesn't contain all four required headings, in order, is now rejected exactly like any other malformed response (triggers the existing retry-then-Needs-Review path).
