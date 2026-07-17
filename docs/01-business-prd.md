# 01 — Business PRD (Reconciled)

**Status:** Reconciled v2.0 — supersedes `01 - Business PRD.pdf.pdf`. See `00-decision-log.md`.

## Objective

An autonomous, personal AI Business Development Agent that discovers, qualifies, scores, and generates personalized outreach (email; LinkedIn is research-only, see Decision 6) to prospective B2B clients for the owner's software/AI services business, while maintaining a Google Sheets CRM and preventing duplicate contact.

This is **personal use only** — not a SaaS product, not multi-tenant, one user.

The AI's core question for every company is: **"Which of our services can create the highest value for this company?"** — never assume the answer is always AI. The company's full service catalog must always be considered.

## Services offered (master catalog — single source of truth)

AI Agents, AI Automation, Workflow Automation, Website Development, Mobile App Development, SaaS Development, Custom Software Development, OCR Solutions, Document AI, Business Dashboards, Internal Business Tools, API Integrations, White-label Development Partnership.

> Reconciliation note: the two technical architecture drafts each carried a slightly different, abbreviated subset of this list. This master list (from the original PRD) is now the only place the catalog is defined — the Technical Architecture and Business Analysis documents reference it rather than repeating it, removing the source of the earlier contradiction.

## Ideal Customer Profile

- Early-stage / pre-seed / seed / bootstrapped startups, small businesses, growing companies, software/product/digital agencies, SaaS companies, companies actively investing in tech.
- Employee range: **0–30** by default, configurable.
- High-priority industries: SaaS, AI, Healthcare, Insurance, Logistics, Real Estate, Legal, Finance, E-commerce, Manufacturing, Education, HR Tech.
- Service agencies (web/software/mobile/design/product studios) are tracked separately — potential white-label partners.
- International targeting is a goal, with region-based scheduling: India, USA, Canada, UK, Australia, Europe, Custom.

## Automatic exclusions

Fortune 500 companies, government organizations, universities, non-profits (unless manually approved), closed companies, blacklisted companies, and any company marked `Do Not Contact`.

## Functional requirements

- Discover companies daily; continue until the configured daily qualified-company target is reached, or all sources are exhausted (see `03-search-engine-company-discovery.md` for the exit condition, Decision 10).
- Collect per company: Company Name, Website, Country, Industry, Employee Estimate, Business Description.
- Full qualification and service matching happen after website research (see Decision 3, detailed in `05-business-analysis-and-service-matching.md`). Non-qualifying companies get `Status = Disqualified` with a stored reason.
- Lead scoring factors: Service Match, Company Size, Growth Potential, Technology Maturity, Website Quality, Revenue Potential, Decision Maker Availability, International Market Fit. Bands: **80–100 High Priority**, **50–79 Good Lead**, **0–49 Skip**. The AI must always output a written explanation for the score.
- Duplicate prevention is mandatory. Identity key = normalized root domain (`company.com`, `www.company.com`, `careers.company.com` all map to one company). See `08-google-sheet-crm.md` (Upsert Service, Decision 4) for the mechanism. A duplicate updates `Last Seen` / `Times Found` instead of creating a new record. The first outreach is never sent twice.
- Google Sheets is the CRM — full schema in `08-google-sheet-crm.md`. Every workflow run must update it.
- **Manual Override** field, always takes precedence over AI decisions:
  - `Pause` → skip until manually resumed
  - `High Priority` → top of queue, deeper research, higher-quality outreach
  - `Contact Personally` → generate research only, never send automated emails or follow-ups
  - `Do Not Contact` → permanent blacklist
  - `None` → default
- **Email personalization**: every email must include company understanding, a specific observation, the relevant business challenge, the matching service, a value proposition, and a simple CTA. No placeholders, no generic marketing language. Full spec in `07-email-generation-engine.md`.
- **LinkedIn (Reconciled per Decision 6):** used only to verify company information and discover the relevant decision-maker (name, title). LinkedIn message drafts may be generated for the user to review, but **automated LinkedIn sending is out of scope for Phase 1** — this replaces the earlier, ToS-risky "automatically send a LinkedIn message" requirement.
- **Pre-send verification**: checks company name, recipient, grammar, absence of placeholders, correct personalization. If quality is low, do not send; `Status = Needs Review`.
- **Follow-up sequence**: Initial email → wait 30 days → if no reply, Follow-up 1 → wait 30 days → if no reply, Follow-up 2 → wait 30 days → if still no reply, `Status = Closed`, `Reason = No Response`. Maximum outreach attempts = 3 (initial + 2 follow-ups). Full rules, including the reply-detection mechanism and failed-send handling, in `09-follow-up-engine.md` (Decisions 8, 9).
- **Reply detection**: on any valid reply, stop all future automated outreach immediately, update CRM, `Status = Replied`.
- **Scheduling**: regional outreach modes (India, USA, Canada, UK, Australia, Europe, Custom); emails scheduled per the recipient's local business hours, not the user's timezone.
- **Daily workflow pipeline** (updated order, Decision 3): discover (lightweight qualification) → dedupe → research website → full business analysis & service matching → lead scoring → find decision maker → generate personalized outreach → send emails → update CRM → schedule follow-up → send summary notification.
- **End-of-run summary notification**: companies discovered, qualified leads, disqualified leads, emails sent, duplicates skipped, follow-ups sent, errors, total processing time, and (Decision 10) whether the daily target was reached.
- **Error handling**: a single company's failure never halts the workflow. Every error is logged; the workflow moves to the next company.

## Compliance (Reconciled per Decision 7)

CAN-SPAM / GDPR / CASL compliance management (unsubscribe mechanisms, consent basis, data-retention rules) is **explicitly out of scope for Phase 1**. This is a known limitation, not an oversight, and is tracked as a named future enhancement (see `10-claude-code-implementation-rules.md`, Out of Scope section).

## Future-ready (explicitly out of scope for Phase 1)

PostgreSQL CRM migration, Dashboard, Analytics, reply sentiment analysis, proposal generation, calendar/meeting booking, multi-agent collaboration, voice calling, WhatsApp integration, additional services, compliance management (see above). Phase 1's architecture should not preclude these, but none of them are built now.
