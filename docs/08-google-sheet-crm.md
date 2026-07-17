# 07 — Google Sheet CRM (Reconciled)

**Status:** Reconciled v2.1 — merges the CRM schema from the original PRD with the Tags addendum (`06 - Google Sheet CRM.pdf.pdf`, itself only a partial update), and adds the Google Sheets Upsert Service spec (Decision 4). The original numbered "06" document never contained a full CRM/sync spec — this document is now that missing piece. v2.1 incorporates four refinements made during Phase 2 review (see `00-decision-log.md`, "Phase 2 refinements"): AI Notes as append-only history, public-suffix-aware root domain normalization, explicit profile-refresh vs. protected-field rules, and a controlled Email Status vocabulary.

## Role

Google Sheets is the system of record for Phase 1 — the single source of truth for every company the system has ever seen. No database is used in Phase 1.

## Schema (Leads sheet)

Company Name, Root Domain, Website, Country, Industry, Employee Range, Business Summary, Detected Problems, Best Matching Service, Primary Contact Angle, Opportunity Reason, Lead Score, Priority, Decision Maker, Role, Business Email, LinkedIn, Status, Manual Action, Email Count, Email Status, First Contact Date, Last Contact Date, Next Follow-up Date, First Found, Last Seen, Times Found, Email Subject, Email Body, LinkedIn Message, Tags, User Notes, AI Notes, Activity Log.

**"Primary Contact Angle" (added per Phase 5 refinement, 2026-07-13):** a short, prospect-facing framing of the opportunity set by Business Analysis (e.g. "Website Modernization", "AI Automation", "Workflow Optimization") — distinct from "Best Matching Service", which names the internal service-catalog entry. Unlike Confidence and Website Quality Signal (informational-only, folded into AI Notes), this is a genuine structured field with its own column because Email Generation (Phase 6) needs to read it reliably as input, not parse it out of a log line. `''` for a disqualified company or before analysis runs.

Additional sheets: **Settings** (holds the configuration values listed in `02-technical-architecture.md`), **Logs** (workflow event log, per `10-claude-code-implementation-rules.md`).

## Manual Action field

Always overrides AI decisions:

- `Pause` → skip until manually resumed
- `High Priority` → top of queue, deeper research, higher-quality outreach
- `Contact Personally` → generate research only; never auto-send emails or follow-ups
- `Do Not Contact` → permanent blacklist
- `None` → default

## User Notes vs AI Notes

Two separate fields. `User Notes` is user-only — the AI may read it but must never overwrite it.

`AI Notes` is workflow-maintained and **append-only** (Reconciled per Phase 2 refinement 1): every write adds a new timestamped entry (`[<ISO timestamp>] <note>`) on a new line; prior entries are never dropped or replaced. This gives a full, readable automation history for the company in one cell (e.g. "[2026-07-01T09:00:00.000Z] Website researched." followed by "[2026-07-01T09:05:00.000Z] Email generated.") instead of only ever showing the most recent event.

## Email Status (controlled vocabulary — Reconciled per Phase 2 refinement 4)

The "Email Status" column is restricted to exactly six values, replacing the earlier free-text treatment: `Pending` (default, no email attempted yet), `Generated` (drafted, not yet sent), `Sent` (confirmed successful send), `Failed` (send attempt failed — never increments `Email Count`, per docs/09-follow-up-engine.md Decision 9), `Needs Review` (pre-send validation failed, per docs/07-email-generation-engine.md), `Replied` (recipient replied, per docs/09-follow-up-engine.md Rule 7). Any other value is treated as a data-integrity error, not silently accepted.

## Tags

Comma-separated values in a single cell (e.g. `Startup, SaaS, AI`). Two origins feed the same column: AI-assigned tags from research (Company Type, Industry, Business Opportunity, Priority, Country taxonomies) and user-entered manual tags.

Rules:
- The AI may append new tags; it must **never remove** an existing (user- or AI-added) tag.
- Duplicates are collapsed to one instance.
- **Case-insensitive comparison (Reconciled per Decision 12):** "AI" and "ai" are treated as the same tag for deduplication purposes. When merging, the casing of whichever occurrence was seen first is preserved — an incoming AI-generated tag that only differs in case from an existing tag is not added again.
- Tags are for filtering/search/manual review only — never the primary decision-making mechanism for outreach logic.

## Google Sheets Upsert Service (new — Decision 4)

A single reusable service that every module uses to read from and write to the Leads sheet. No module talks to the Sheets API directly for lead records — all reads/writes for lead rows go through this service.

**Responsibilities:**

1. **Duplicate detection.** `findByRootDomain(domain)` — normalizes the input domain and looks up the canonical root domain against existing rows. **Reconciled per Phase 2 refinement 2:** normalization is public-suffix-list-aware (not a naive last-two-labels split), so multi-part TLDs normalize correctly — "www.acme.co.uk" and "careers.acme.co.uk" both resolve to "acme.co.uk", not the incorrect "co.uk".
2. **Safe upsert.** `upsert(candidate, fields)`:
   - If no existing row for the root domain: insert a new row, `First Found = Today`, `Last Seen = Today`, `Times Found = 1`.
   - If an existing row is found (**Reconciled per Phase 2 refinement 3**): the profile fields carried on `candidate` — Company Name, Website, Country, Industry, Employee Range — are refreshed if a later discovery run reports different values (a company's details can legitimately improve or change over time); always update `Last Seen` and increment `Times Found`; apply the rest of `fields` (outreach-lifecycle columns such as Status, Lead Score, Email Count, Email Status, contact dates — owned by whichever module passes them, e.g. Business Analysis or the Follow-up Engine). **Never overwrite** `Manual Action` or `User Notes` under any circumstance — not exposed on the write path at all. `Tags` are merged, never replaced (see below). `AI Notes` are appended, never replaced (see above).
3. **Tag merge.** Implements the case-insensitive dedup/append rule described above, used by any module that assigns tags.

**Concurrency:** Phase 1 assumes a single scheduled workflow run at a time (personal, single-user system) — the Upsert Service performs a sequential read-then-write within one run. Overlapping concurrent runs are out of scope for Phase 1; this is a known simplification, not an oversight, consistent with the project's single-user framing.

## Duplicate identity key

Normalized root domain, exactly as defined in `02-technical-architecture.md` and `03-search-engine-company-discovery.md` — this is the one and only place the normalization logic lives (inside the Upsert Service), so every module gets consistent duplicate detection for free. Normalization is public-suffix-list-based (see Phase 2 refinement 2 above), correctly handling multi-part TLDs.
