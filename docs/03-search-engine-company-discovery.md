# 03 — Search Engine & Company Discovery (Reconciled)

**Status:** Reconciled v2.0 — supersedes `03 - Search Engine & Company Discovery.pdf.pdf`. See `00-decision-log.md`.

## Purpose

Discover companies likely to become paying clients, before any deep research or outreach occurs. This module behaves like an experienced Business Development Executive, not a scraper — it prioritizes lead quality over quantity, and it does **only lightweight qualification** (Decision 3). Full qualification, service matching, and lead scoring happen later, in `05-business-analysis-and-service-matching.md`, after website research.

## Data sources (priority order, reconfigurable)

1. **Google Search** — primary discovery source; queries are dynamically generated and continuously varied to avoid re-finding the same companies (e.g. "Software development company in Canada," "AI startup Australia").
2. **Clutch** — primary source for agencies (web/software/mobile/product studios/AI consulting). Collect Company Name, Website, Country, Services, Employee Size, Short Description. Ignore agencies larger than the configured employee limit.
3. **Product Hunt** — newly launched SaaS/AI startups. Collect Company, Website, Product Category, Launch Date, Description.
4. **Wellfound** — early-stage startups. Collect Company, Industry, Website, Employee Estimate, Funding Stage (if available).
5. **Y Combinator Directory** — funded startups; continue only if the company matches the ICP. Collect Company, Website, Industry, Description, Location.

> **Reconciled per Decision 6:** LinkedIn is **not** a discovery source and is removed from this priority list. The original document ranked it #3 here while also stating elsewhere that it should never be a first-discovery source — an internal contradiction. LinkedIn is now used exclusively as a post-discovery verification and decision-maker-lookup step (see `05-business-analysis-and-service-matching.md` and the Decision Maker Discovery module), run against companies already found via the sources above.

6. **Official Company Website** — every candidate company's website is visited during the dedicated Website Research step (`04-website-research-engine.md`), not during discovery itself.

## Lightweight qualification only (Reconciled per Decision 3)

Discovery-time qualification is intentionally shallow. A candidate is accepted into the pipeline if **all** of the following hold:

- Matches the configured ICP company types (Early-stage/Seed/Bootstrapped Startups, SaaS, Software, Product Companies, Digital/Web/Mobile Agencies, Software Consulting Firms, AI Startups, Healthcare Tech, Insurtech, Logistics, Fintech, etc.)
- Employee size within the configured range (default: min 1, max 30)
- Country within the configured target list (default: US, Canada, UK, Australia, Germany, Netherlands, India, Singapore, UAE)
- Not a duplicate — checked via the Google Sheets Upsert Service (`08-google-sheet-crm.md`) against normalized root domain. Duplicates are skipped, not treated as failures; `Last Seen`/`Times Found` are updated on the existing record.

Everything that used to happen at discovery time in the original spec — the 7-question qualification, service matching, and the "business email is likely obtainable" gate — has moved downstream, to run only after the company's website has actually been researched (see `05-business-analysis-and-service-matching.md`). This avoids paying for deep research/LLM analysis on companies that fail even a basic ICP/size/country/duplicate check.

## Output schema (per accepted candidate)

Company Name, Root Domain, Website, Country, Industry (if known from the source), Employee Estimate, `CRM Status = New`.

## Search rotation

Rotate countries, industries, company types, search queries, and sources daily rather than repeating patterns. Example weekly rotation (illustrative, not a hard requirement): Mon = USA Startups, Tue = UK Agencies, Wed = Healthcare Companies, Thu = Product Hunt, Fri = Indian SaaS, Sat = Canadian AI Companies, Sun = Australian Agencies.

## Exit condition (Reconciled per Decision 10)

Continue searching until **20 qualified companies** (configurable — `Daily Lead Limit`) are collected, or all configured sources are exhausted, whichever comes first.

- If the daily target is reached: stop discovery and proceed to the rest of the pipeline for the collected companies.
- **If fewer than the target are found after every configured source has been exhausted: end the discovery run gracefully.** This is not an error condition — log the actual count found, proceed with whatever companies were collected, and report the shortfall in the end-of-run Telegram summary (`01-business-prd.md`, end-of-run notification requirements).

## Error handling

If a given source is unavailable or rate-limited, skip that source for the run, log it, and continue with the remaining sources — consistent with the project-wide rule that no single failure halts the workflow.

## Implementation note (Phase 3)

No document in this set specifies *how* each source is actually queried (official API vs. scraping vs. a third-party provider), and Clutch and Wellfound have no public API at all. `src/searchEngine/sources.ts` implements the full pipeline — `SearchSource` interface, priority-ordered registry driven by `config/search-sources.json` — but each of the five sources currently throws a `SearchSourceNotConnectedError` documenting exactly what it needs, until a real connectivity decision is made per source. The discovery engine treats an unconnected source exactly like the "source unavailable" case above: log it, skip it, continue. See the Phase 3 report (project changelog) for the full reasoning.
