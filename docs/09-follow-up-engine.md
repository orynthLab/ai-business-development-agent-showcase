# 08 — Follow-up Engine (Reconciled)

**Status:** Reconciled v2.0 — supersedes `07 - Follow-up Engine.pdf.pdf`. Cadence, caps, and manual-override behavior are unchanged; reply detection and failed-send handling are now explicit (Decisions 8, 9).

## Purpose

Automatically follow up with companies that have not replied to an outreach email, while never sending more than the allowed maximum, never following up after a reply, and always respecting manual overrides.

## Rule 1 — First email sent

After the first email is confirmed sent: `Status = Waiting Reply`, `Email Count = 1`, `Last Email Date = Today`, `Next Follow-up Date = Today + 30 Days`.

## Implementation note (Phase 8 — Gmail Integration)

Phase 8 implements the **first send** described in Rule 1 (the follow-up sends in Rule 5 are Phase 9 / Follow-up Engine, see the implementation note after Rule 9). Refinements from the project owner, applied in `src/gmail/`:

- **`DRY_RUN` mode** (env var `DRY_RUN`, default `true`): the email is still generated, validated, and the CRM is still updated exactly as on a real send — only the actual Gmail API call is replaced with a no-op that never fabricates a message id (`gmailMessageId = ''`) or thread id (`gmailThreadId = ''`). This makes the whole pipeline safely testable end-to-end before any real email goes out.
- **`Gmail Message ID` and `Gmail Thread ID`**: both stored on the CRM record after every confirmed real send (`src/gmail/gmailClient.ts`), so a sent email can always be traced back to the exact Gmail API object, and so Follow-up Engine's reply detection (Rule 7) has a thread to check. Left `''` for dry-run sends and for any company not yet sent.
- **Sequential sending only**: companies are sent to strictly one at a time (a plain `for` loop, never `Promise.all`) — parallel sending is explicitly out of scope for Phase 1.
- **Validation failure vs. send failure, both per the existing rules**: a pre-send validation failure (docs/07's checklist) is a *content* problem — `Status = Needs Review`, not automatically retried. A Gmail API failure is a *delivery* problem — per Decision 9, `Email Status = Failed` only, `Status` and `Email Count` are left untouched, and the company remains eligible for another send attempt on the next run.
- **Candidate selection**: a company is picked up for sending when `Status = Qualified`, `Email Count = 0`, and `Email Status` is `Generated` or `Failed` (the latter being a retry of a prior delivery failure, not a validation rejection — those move to `Needs Review` and are not retried automatically).
- **Every send event is appended to AI Notes with a timestamp** (`src/googleSheets/aiNotes.ts`'s existing append-only mechanism), including the Gmail Message ID and Thread ID on success, and an explicit "no email was actually sent" statement during `DRY_RUN`.

## Rule 2 — Daily eligibility check

At the start of every workflow run, a company is eligible for follow-up if `Status = Waiting Reply` **and** `Next Follow-up Date <= Today`.

## Rule 3 — Pre-send gating

Before generating a follow-up, verify all of: `Manual Action` is not `Pause`, `Contact Personally`, or `Do Not Contact`; `Status` is not `Replied`; `Email Count < 3`. If any check fails, skip the company.

## Rule 4 — Follow-up content constraints

Must reference the previous email politely; must not repeat it word-for-word; must be shorter than the first email; max 120 words; friendly, professional, respectful tone; never pressure the recipient.

## Rule 5 — Post-send CRM update (Reconciled per Decision 9)

- **On confirmed successful send:** increment `Email Count`, update `Last Email Date`, set `Next Follow-up Date = Today + 30 Days`, set `Status = Follow-up Sent`.
- **On a failed send:** do **not** increment `Email Count`, do **not** advance `Next Follow-up Date`, do **not** change `Status`. Log the failure. The company remains eligible and will be retried automatically on the next run in which it's due (Rule 2), without being penalized for the failure.

## Rule 6 — Maximum emails

Hard cap: 3 total emails per company (first + 2 follow-ups). When `Email Count` reaches 3 with no reply: `Status = Closed`, `Reason = No Response`. The company must never receive another automated outreach.

## Rule 7 — Reply detection (Reconciled per Decision 8)

Reply detection uses the **Gmail API**: the thread containing the sent outreach email is monitored (via the Gmail API's thread/history mechanism) for any new message from the recipient's address that isn't a bounce/auto-reply. The moment a valid reply is detected — checked at the start of every workflow run, and not gated by the 30-day follow-up timer — immediately set `Status = Replied`, clear `Next Follow-up Date`, and stop all future automated outreach to that company. This check runs independently of, and takes priority over, the follow-up eligibility check in Rule 2.

## Rule 8 — Manual override (always takes precedence)

- `Pause` → do not send follow-ups
- `Contact Personally` → AI stops all outreach
- `Do Not Contact` → company permanently skipped
- `High Priority` → no change to follow-up timing; only affects priority for new outreach

## Rule 9 — Daily summary

At the end of each run, report via Telegram: follow-ups sent, companies skipped, companies closed, companies replied, failed sends (Decision 9), and any errors.

## Implementation note (Phase 9 — Follow-up Engine)

Phase 9 implements Rules 2–8 in full — the daily scheduler, reply detection, follow-up generation/send, the 3-email cap, and manual-action/CRM handling — in `src/followUp/` and `src/gmail/replyDetection.ts`. Rule 9 (the Telegram daily summary) is explicitly deferred to Phase 10; this phase logs the same information (via the structured logger and each run's returned counts) but does not send it anywhere yet.

- **Reply detection runs first, exactly per Rule 7**, and is skipped (not treated as an error) for a company whose `Gmail Thread ID` is `''` — the signature of a company whose first email was sent under `DRY_RUN`, which never created a real Gmail thread to check. Detection distinguishes a genuine reply from a bounce/auto-reply/mailing-list message using the `Auto-Submitted`, `Precedence`, and `From` headers (`src/gmail/replyDetection.ts`) — a documented heuristic, since no source document specifies exact bounce-detection logic.
- **A generation or send failure during Follow-up Engine deliberately does not change `Status`** — unlike Business Analysis/Email Generation's Needs-Review pattern (Decisions 30, 33), which pulls a company out of its current stage entirely. A company here is already mid-conversation (`Waiting Reply`/`Follow-up Sent`); yanking it to `Needs Review` would stop Rule 7's reply check from ever running for it again. Instead, only `Email Status` changes (`Needs Review` for a generation/validation problem, `Failed` for a delivery problem — Decision 9), the error is appended to AI Notes, and the company keeps being reply-checked and retried on its next eligible run.
- **The 3-email cap is enforced two ways**: defensively, any company already at or over the cap when picked up is closed immediately without attempting a send (covers stale data); primarily, immediately after a follow-up send brings `Email Count` to the cap, `Status = Closed` is set in the same CRM update, with the reason folded into AI Notes (no dedicated "Reason" column exists in the schema — the same treatment as Confidence/Business Email Source, Decisions 23/41).
- **Follow-up content validation** (`src/followUp/validation.ts`) reuses the same structural checks as Email Generation (company-name reference, valid recipient, no placeholders — now shared via `src/core/textValidation.ts`) plus two follow-up-specific checks: the generated body must be shorter (by word count) than the previous email, and must not be verbatim-identical to it — the two checks Rule 4 makes possible to verify structurally.
- **Sequential processing only**, matching Gmail Integration (Phase 8) — a plain loop, never `Promise.all`.

## Notes carried over unchanged

- The 30-day interval and 3-email cap are fixed business rules, not implementation details — they are not to be changed without explicit approval.
- The engine must be safely re-runnable: a run that is stopped and restarted should not double-send or corrupt CRM state (this is a property the Google Sheets Upsert Service and the reply-check-first ordering in Rule 7 are designed to support).
