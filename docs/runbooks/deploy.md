# Snapform deployment

Public application: **https://snapform.jacked.dev**. The `snapform-web` Worker
serves hashed assets and TanStack Start pages and forwards `/api/` through its
`API` service binding to `snapform-api`. Both Workers disable `workers.dev` and
preview URLs. Do not add a second public API origin.

## Configuration

- API variables in Wrangler: production mode, exact Better Auth origin,
  transactional sender and public Turnstile site key.
- API secrets: `DATABASE_URL` (restricted runtime login), a dedicated
  `BETTER_AUTH_SECRET`, `RESEND_API_KEY`, `TURNSTILE_SECRET_KEY` and the stable
  `WEBHOOK_ENCRYPTION_KEY` for encrypted endpoint settings.
- Migration ownership remains only in ignored local configuration. Never upload
  `DATABASE_MIGRATION_URL` to an application Worker or Actions secrets.
- The production Turnstile widget allows only `snapform.jacked.dev`, uses
  managed challenges and does not enable pre-clearance.
- GitHub Actions has the explicitly approved `SNAPFORM_DATABASE_URL` and a
  separate CI-only `BETTER_AUTH_SECRET`. It supplies fake email configuration;
  database fixtures roll back in the one existing Neon database.
- Local `.env.production`, `.env.ci` and `.env.qa` are private, ignored and mode 0600. Never print them or include them in a support bundle.

## Reviewed deployment

1. Use a focused branch and inspect the diff. Run `pnpm check` and the production
   dependency audit; resolve failures rather than changing thresholds.
2. Run `pnpm build`. The Vite output config is authoritative for web assets and
   SSR modules. Auxiliary Workers need individual deployment.
3. Deploy API: `pnpm exec wrangler deploy -c apps/api/wrangler.jsonc`.
4. Configure any required secret names using private stdin or ignored files,
   never command-line values. Do this before exposing a new web entry point.
5. Deploy web: `pnpm exec wrangler deploy -c apps/web/dist/server/wrangler.json`.
6. Confirm the deployment version and custom domain. Check homepage and
   `/api/v1/health`, then perform authenticated and respondent journeys with
   owned synthetic data. Check cookies, CSP, no-store, HSTS and rejected writes.

The health endpoint is **liveness**, not evidence that Neon/email/Queues are
healthy. Record separate dependency checks. No real customer data or live
payment belongs in a deployment smoke test.

The Today page (ADR-027) needs this order: apply migration 0049, deploy Jobs,
then API, then web. Jobs claims replies with a function the migration adds, and
an older Jobs would drop the reply messages a newer API sends. To roll back, go
in reverse: web, API, then Jobs. A reply still waiting when Jobs is rolled back
stays unsent until Jobs is deployed again.

Reading enquiries (ADR-028) needs migration 0050 applied before the API is
deployed with `AI_ENQUIRY_ASSISTANT` set to `"on"` in `apps/api/wrangler.jsonc`,
and uses the same `ANTHROPIC_API_KEY` secret as building forms. To switch it off
at once, set it to `"off"` and deploy the API. Today then shows the plain
card, "Your business" disappears from the menu, and what owners saved is kept.
A workspace is read only after its owner turns reading on.

Call times (ADR-030) need migration 0051 applied first. Deploy Jobs, then API,
then web, all with `CALL_TIMES` set to `"off"`. To switch it on, set `"on"` in
`apps/jobs/wrangler.jsonc` and deploy Jobs, then the same for the API; Jobs goes
first because it adds the link to a reply. To switch it off, go in reverse: API,
then Jobs. Links already sent then say that picking a time isn't available, and
booked calls and saved hours are kept.

## Web rollback

Record the current verified version before each deployment. Roll back with:

```sh
pnpm exec wrangler rollback VERSION_ID -c apps/web/wrangler.jsonc --message 'Reason' --yes
```

Verify health and auth after rollback. To restore a verified version:

```sh
pnpm exec wrangler versions deploy VERSION_ID@100 -c apps/web/wrangler.jsonc --message 'Reason' --yes
```

Worker rollback does not roll back database migrations or stored responses.
Keep database changes additive and review a separate recovery plan. Retention,
combined backup/restore and delivery recovery remain separate release gates until
their implementation and evidence are recorded. Operator alerts are described in
[alerts.md](alerts.md).

Sources: [Vite auxiliary Workers](https://developers.cloudflare.com/workers/vite-plugin/reference/api/),
[custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/),
[secrets](https://developers.cloudflare.com/workers/configuration/secrets/).

## Response transport Worker

Deploy `apps/jobs/wrangler.jsonc` separately. Its `DATABASE_URL` uses the restricted
`snapform_jobs` identity; never copy API auth secrets or the migration owner.
Owner notifications also require the sending-only `RESEND_API_KEY` and dedicated
`RESEND_WEBHOOK_SECRET`. `EMAIL_FROM` is public configuration. Owner emails are
on from a form's first publish and carry the client's answers, so apply
migration 0048 before deploying Jobs. They reach every owner: the QA-only
`EMAIL_ALLOWED_RECIPIENT` was removed from production on 19 November 2026, when
no delivery was pending and no form had email on. Setting it again holds every
other owner's email as `needs_action`. Each new response sends one email, so
watch the Resend plan's daily and monthly sending limits.
Cron and Queue configuration live in Wrangler. Cron runs every 30 minutes for
retries, deletions and anything missed; a submit wakes Jobs at once through the
private `/dispatch/responses` binding, so owner emails and webhooks still go out
within seconds. Do not shorten the Cron below the database's 5-minute sleep
delay: a minute-by-minute Cron kept the Free-plan database awake around the
clock and exhausted its monthly compute in about 17 days. Confirm an owned
synthetic event reaches a durable transport receipt, then inspect queue backlog,
retries and the `snapform-response-dead` queue. Cron propagation can take up to
15 minutes. A transport receipt does not prove provider notification delivery.

The API's private `JOBS` binding forwards only `/api/v1/hooks/resend` to the jobs
receipt handler and the read-only `/api/v1/status` to the alert status. Resend
calls the public app hostname; Jobs has no public route of its own. Jobs also
binds the private `snapform-operations` bucket, which must exist before a deploy.
Deploy the receiving API before enabling the new sender on the already existing
jobs Worker, then deploy the web controls. Verify a real signed callback and the
matching durable status; an unsigned POST must return 401. Provider acceptance,
mail-server delivery and human reading are distinct.

For a form-specific incident, opt out from its inbox first. A jobs rollback stops
new email claims but can also remove its receipt handler; preserve/restore callback
processing during recovery and reconcile accepted work. Rollback cannot retract
sent mail or undo database/provider history. Do not reset IDs, recipients or retry
windows to make an uncertain message look new. See production evidence 0066 for
verified versions and rollback points.

## Outbound webhook configuration

Outbound preflight, guarded sends/retries and delivery history are deployed
and verified (evidence 0084–0085). Deploy Jobs before the producing API and web
controls; its service binding has no public route.
`WEBHOOK_ENCRYPTION_KEY` is a 32-byte random key encoded as canonical base64.
API, local Jobs and production must use the same value because their endpoint
configurations live in one database. Keep it in private Worker secrets/ignored
mode-0600 files and encrypted recovery material; never rotate it by overwriting
configuration without an explicit re-encryption/rollback plan. The production Jobs copy is installed. Template values remain placeholders.

Webhook delivery uses the immutable configuration and exact stored payload from
the original attempt. Endpoint edits disable delivery and cancel old queued work;
they never retarget it. Disabling cannot retract an in-flight request. Tests and
2xx acknowledgements must be distinguished from real submissions/business success.
Unknown outcomes require explicit safe replay/reconciliation, with receiver-side
deduplication by webhook-id. Do not reset event IDs or attempt counts to replay.

Current verified webhook release and rollback versions are recorded in evidence 0085. For an incident, disable the affected endpoint in its inbox first; a request
already in flight may still arrive. Roll back Jobs to the prior email/receipt
version to stop new webhook claims without deleting its ledger, then roll back
API/web if needed. Preserve the expanded schema and signing material. Expired
sending leases become Unknown; reconcile before explicitly replaying them.
A code rollback cannot undo an external receiver's action.

## AI form building

Owners build forms from a description through `POST /api/v1/workspaces/:id/forms/build`
(ADR-026). It runs only when `AI_FORM_BUILDING` is `"on"` in
`apps/api/wrangler.jsonc` **and** the `ANTHROPIC_API_KEY` secret is set;
`GET /api/v1/features` tells the browser whether to show the box.

- The key belongs to the **Snapform** workspace in the Claude Console, which has
  a monthly spend limit. Never use a key from another workspace, or the limit
  doesn't apply. Set it with `wrangler secret put` from private stdin.
- To switch it off at once, set `AI_FORM_BUILDING` to `"off"` and deploy the API,
  or delete the secret. The box disappears; nothing else changes.
- When the limit is reached, Anthropic refuses requests and owners see "Couldn't
  build it this time". Logs carry the `ai_form_build` event with token counts,
  never the description or the form.
- Changing a form by asking, in the editor, is a second route,
  `POST /api/v1/workspaces/:id/forms/change`, with its own switch:
  `AI_FORM_CHANGES`, `"on"` in `apps/api/wrangler.jsonc`. Set it to `"off"`
  and deploy the API to hide the box in the editor; building is not affected.
  It uses the same key, limit and write rate limit, reads at most 20,000
  characters of form, and logs the same event with `change: true`.
