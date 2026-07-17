# 05 — Business Analysis & Service Matching (New — Reconciled per Decision 3)

**Status:** No single source document previously covered this as one coherent module — the qualification questions, service matching, and lead scoring were scattered across the PRD, both technical architecture drafts, and the Search Engine document (which also duplicated this logic at discovery time). This document consolidates them into the single authoritative qualification step, repositioned to run **after** Website Research, per Decision 3.

## Purpose

Given a company that passed lightweight discovery qualification (`03-search-engine-company-discovery.md`) and has a completed Website Research record (`04-website-research-engine.md`), decide: is this a real opportunity, which service should we pitch, and how strong is the lead. This is the point at which a company can still be disqualified — discovery-time acceptance is provisional, not final.

## Inputs required

- Lightweight discovery record (Company Name, Root Domain, Website, Country, Industry, Employee Estimate)
- Website Research record (Business Summary, Detected Signals, Website Quality Signal)

If the Website Research record indicates `Status = Needs Review` (failed twice — Decision 11), this module does not run; the company stays in `Needs Review` for manual attention.

## Qualification questions

All must be answerable from the Website Research record and discovery data. If any cannot be answered, or the answer indicates no realistic opportunity, the company is disqualified.

1. What does the company do?
2. Who are its customers?
3. What business problems are visible from its website/positioning?
4. Which of our services (see the master catalog in `01-business-prd.md`) would address those problems?
5. Is there a realistic opportunity for us to help, given company size/stage/maturity?
6. Which service should be pitched first?
7. Does the company already appear to have modern tooling / AI / automation in the relevant area? (Useful to avoid pitching something they visibly already have — informs question 6, does not by itself disqualify.)

If no answer exists for questions 1–5, or no service matches at all: **`Status = Disqualified`**, with the specific reason stored (e.g., "No visible business problem our services address," "Company already has this capability").

## Service matching

Match against the master service catalog in `01-business-prd.md`. Exactly one service is selected as the answer to question 6 above — this becomes `Best Matching Service`, the required input to Email Generation (`07-email-generation-engine.md`). If no service in the catalog is a genuine fit, the company is disqualified — never pitch a service that doesn't fit just to have something to send.

## Lead scoring

Factors (from `01-business-prd.md`): Service Match, Company Size, Growth Potential, Technology Maturity, Website Quality (from the Website Research record), Revenue Potential, Decision Maker Availability, International Market Fit.

Bands: **80–100 High Priority**, **50–79 Good Lead**, **0–49 Skip**. A written explanation of the score is always stored alongside the number.

> Open item, not decided in this reconciliation pass: the exact weighting formula across the eight factors is not yet defined anywhere in the source material. Treat this as a configurable rubric in Phase 5 implementation with a documented, sensible placeholder weighting, and flag it for your review rather than treating any particular weighting as final.

## Output

Company record updated with: Business Summary, Detected Problems, Best Matching Service, Opportunity Reason, Lead Score, Lead Score Explanation, `Status` (`Qualified` or `Disqualified` + reason).

Qualified companies proceed to Decision Maker Discovery, then Email Generation. Disqualified companies are written to the CRM with their reason and are never contacted.

## Implementation note (Phase 5)

Per project-owner direction, Phase 5 implements Business Analysis, Best Service Selection, Opportunity Reason, the Qualification Decision, and a **Confidence** rating (`High`/`Medium`/`Low`) — deliberately **excluding** the Lead Scoring formula above, which remains the open item it already was (`config.leadScoring.weights` stays `null`; no Phase 5 code reads or computes a numeric score).

**Confidence** has no dedicated CRM column (docs/08's schema doesn't define one) — like Website Quality Signal in Phase 4, it's folded into the AI Notes entry the orchestrator appends (e.g. "Business Analysis: Qualified — Workflow Automation (Confidence: High). Evidence: ..."), rather than adding a new sheet column without approval.

**Evidence** (project-owner requirement: "every recommendation must include evidence from the website") is enforced structurally: the AI's response must include a non-empty `evidence` array citing specific facts from the Website Research record, or the response is rejected outright (treated as malformed, `Status = Needs Review`) — same strict-validation posture as Website Research's response parsing.

No retry-once rule is applied here (unlike Website Research's Decision 11) — a malformed/ungrounded AI response goes straight to `Needs Review`. This wasn't specified either way in the source documents; retrying without a documented reason to believe a second attempt would behave differently felt like inventing behavior, so this is flagged as a design choice open to revision.

## Implementation note (Phase 5 refinements, approved after initial Phase 5 review, 2026-07-13)

1. **Primary Contact Angle** — a new, genuine CRM column (unlike Confidence/Website Quality Signal): a short, prospect-facing framing of the opportunity (e.g. "Website Modernization", "AI Automation", "Workflow Optimization"), distinct from `Best Matching Service`. Required (non-empty) when Qualified; `''` when Disqualified. See `docs/08-google-sheet-crm.md`.
2. **Opportunity Reason capped at 2 sentences** — enforced structurally; a response exceeding this is rejected as malformed, not truncated.
3. **At least 2 evidence points required** — raised from the original "at least 1."
4. **Rejection reason always stored on disqualification** — was already enforced (`opportunityReason` is validated non-empty regardless of qualify/disqualify), reconfirmed and the AI Notes wording now explicitly labels it "Rejection reason:".
5. **AI provider exceptions now mark the company `Needs Review` with the error appended to AI Notes**, superseding the original Phase 5 design (which only recorded the exception in the run-level error list, per the "no retry loop" reasoning above). The workflow still never stops for one failed company — the run continues to the next.
