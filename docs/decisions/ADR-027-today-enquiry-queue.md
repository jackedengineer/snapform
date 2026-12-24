# ADR-027: One queue of enquiries, answered from Snapform

Accepted 24 December 2026 from the user's product decision: an owner should open Snapform on the person who needs an answer next, with the reply one press away. It amends the "bookings, a CRM" exclusion in `01-product-strategy.md` section 5 and `11-v1-scope-and-delivery.md`. Contact records, deal stages, pipelines and bulk sending stay excluded.

## Context

Responses are listed per form and answered in the owner's own email program. An owner with several forms has no single place to see who is waiting, and Snapform cannot tell an answered enquiry from a forgotten one.

## Decision

**Today is a page of work, not of statistics.** It lists every unanswered enquiry from all forms in the workspace, opens the first one, and offers three actions: reply, later, done. Each can be undone. Numbers appear only where they describe that work.

**The first release has no AI and no outside account.** The brief comes from the form's own rules. The page must stay useful when any later assistant is off.

**An enquiry has no stored status until someone acts.** "Waiting" means submitted in the last 30 days, no working reply, and not marked. `enquiry_state` holds only the exceptions (`later` with a time, `done`), and undo deletes the row. A reply that is queued or sent makes the enquiry answered by itself, so the two can't disagree. Older enquiries stay in each form's responses.

**The order is a fixed rule.** Replies that failed to send, then enquiries whose "later" time has come, then whoever has waited longest.

**A reply is a row before it is an email.** `enquiry_reply` is written in one transaction with `available_at` ten seconds ahead. Undo cancels the row while it is still pending; a claim takes a lease on it. PostgreSQL's row lock decides that race, so a reply is either undone or sent, never both. The row, the sender and the outcome are also the history.

**The delay is a queue message, not a timer.** The API puts the reply's ID on the existing Cloudflare queue with a delay slightly longer than the undo window. The message carries no content. If it is lost, the 30-minute sweep sends the reply.

**The database chooses the recipient.** `queue_enquiry_reply` reads the address from the client's own submitted answers and refuses the call if it differs from the one the sender saw. The runtime role can read replies but cannot insert or change them, so no request can send mail to another address.

**One working reply per enquiry.** A partial unique index stops two teammates, two tabs or a retried request from both answering. The browser creates the reply's ID, so a repeated request returns the first result, and the same ID with different text is refused.

**The email is from the business and says who carried it.** The sender name is "Workspace via Snapform", replies go to the person who pressed send, and the footer says which form the message answers and links to the abuse report page. The body is plain text the sender typed; Snapform never adds to it. Sending follows the owner email rules: leases, an idempotency key per reply, bounded retries and a stop before the provider's key expires.

**Limits.** 5,000 characters a reply and 50 replies a workspace in 24 hours, enforced in the database. Each address has already submitted one of the workspace's forms. Viewers can read the page and can't act.

**The page shows an act before the server confirms it.** Each act is laid over the server's last answer and dropped once a newer answer includes it, so a refresh never makes the page jump. Acts on one enquiry run in order: an undo pressed early waits for the reply it undoes. A refused act puts the person back with the words intact. Unsent words stay in the signed-in tab's memory and are never stored.

**Motion only explains a change.** With the pointer, the card cross-fades while the queue closes the gap, in 200 ms with native View Transitions. Keyboard actions and reduced motion change at once.

**Deletion and restore.** Both tables cascade from the response, so retention and deletion remove them. A pending deletion blocks a queued reply. A restored backup cancels every reply that had not been sent.

## Alternatives considered

- **Sending at once with no undo, or holding the reply in the browser for ten seconds.** The first can't be taken back. The second loses the reply when the tab closes.
- **A timer in the API Worker after the response.** Not durable, and close to the platform's limit for work after a response.
- **A Durable Object alarm per reply.** Precise, but a new platform part for a delay the existing queue supports.
- **A separate action log.** The reply rows and the state row already answer who did what and when.
- **Letting the browser name the recipient.** Would turn a workspace into a mail relay.

## Consequences

- Snapform can't see replies that arrive in the owner's inbox or answers the owner sent from there. It counts what was "answered from Snapform" and never claims a client has not answered.
- A reply usually leaves 10 to 16 seconds after the press, because the queue batches for up to five seconds.
- Client replies share the email provider's sending limits with sign-in and owner emails.
- Follow-up messages, reminders and more than one reply per enquiry need a change to the unique index and their own decision.
