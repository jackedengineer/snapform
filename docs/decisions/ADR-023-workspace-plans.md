# ADR-023: Workspace plans replace the creator trial

Accepted 13 November 2026 from the user's launch pricing decision. Supersedes the trial clock and lifetime allowance in [ADR-019](ADR-019-trial-response-reservations.md); its reservation, lock and counter rules stay.

**Plans.** Billing is per workspace. Free allows 3 live forms, 100 submitted responses per calendar month, 1 seat and shows a "Powered by Snapform" badge. Pro costs ₹1,499 or $19 a month, or ₹14,990 or $190 a year, and allows unlimited live forms, 2,000 responses a month and 3 seats, with branding, uploads and embed flags for later features. The rules live in `packages/contracts/src/plans.ts`; migration 0041 repeats the limits because the database enforces them.

**Usage window.** A month is the UTC calendar month: usage resets at 00:00 UTC on the 1st for every workspace. Consumed responses are counted per workspace and month in a counter that deleting responses does not reduce. A start reserves capacity for 15 minutes as before; used plus unexpired reservations may not reach the limit. A full workspace answers `FORM_NOT_ACCEPTING` instead of a silent 404.

**Entitlement.** A workspace with no plan row is Free. Pro lasts exactly while a paid Razorpay period has not ended, so cancellation, halted payment or completion keeps Pro until the period end and then falls back to Free without a job. A downgrade never unpublishes or deletes: live forms stay live and updatable, new forms beyond the Free limit cannot go live, and responses continue up to the Free allowance.

**Provider.** Razorpay Subscriptions in test mode only. Webhooks are verified with HMAC-SHA256 over the raw body, deduplicated by event ID and applied by a SECURITY DEFINER function; out-of-order events can only extend a paid period, and status follows the newest event. Checkout success is never treated as payment proof. Billing tables have no runtime grants.

**Consequences.** Creators past the old 14 days or 50 responses collect again. Free can be multiplied by creating workspaces; that abuse risk is accepted for launch and should be watched. The old `trial_response_usage` table is no longer written and can be dropped in a later contract migration.

## Free allowances raised (26 December 2026)

Free now allows 5 live forms and 1,000 submitted responses a month, decided by the owner. Pro, seats, the badge and the monthly reset are unchanged. Migration 0052 replaces `workspace_plan_limits` with the new numbers; `packages/contracts/src/plans.ts` carries the same ones. The figures in the first paragraph above are the original decision.

## Vicky's readings on Free (26 December 2026)

Vicky was the same on both plans. Free now has 20 enquiries read a UTC calendar month and Pro has every one, decided by the owner. The count sits beside the month's responses (`workspace_response_usage.briefs_used`), goes up once when Vicky first begins an enquiry and is never given back, so a retry, a re-read after the business page changes, or a deletion doesn't change it. `reserve_enquiry_brief` (migration 0053) refuses a new enquiry at the limit; the signed-in claim answers `limit` and Today says so, with the enquiry still shown in full. The daily safety caps on AI calls are unchanged and apply to both plans. A meter of readings used is not on Plan and billing yet.

## Pro responses raised (26 December 2026)

Pro now allows 10,000 submitted responses a month, up from 2,000, decided by the owner. With Free at 1,000, the old figure left the paid plan only double the free one; reading every enquiry is what Pro is for, so responses need not be scarce on it. Free, seats and the monthly reset are unchanged. Migration 0054 replaces `workspace_plan_limits` again; `plans.ts` carries the same number.
