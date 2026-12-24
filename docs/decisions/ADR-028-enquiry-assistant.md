# ADR-028: Claude reads each enquiry and prepares a reply

Accepted 24 December 2026 from the user's product decision, which includes sending clients' answers to Anthropic. It amends [ADR-026](ADR-026-ai-form-building.md), which said clients' answers are never sent to a model, and adds the assistant that [ADR-027](ADR-027-today-enquiry-queue.md) left out of its first release.

## Context

Today shows who is waiting, and the owner still has to read every answer, notice what is missing, compare it with what the business offers and write a reply. That is the slow part. Clients' answers are personal data written by strangers, so they can also be hostile.

## Decision

**The owner turns it on.** Nothing is sent until the workspace's owner saves a short "Your business" page with reading switched on. The page says what is sent and to whom. Only an owner can change it, and turning it off stops new reading and hides what was prepared. A separate operator setting, `AI_ENQUIRY_ASSISTANT`, switches the whole feature off.

**What is sent.** The form's title, its questions, the client's answers, and the business card. Answers to email questions are replaced with "given"; files are only counted. Nothing about other clients, teammates or workspaces is sent. An answer longer than the brief shows is cut.

**What comes back.** One JSON object held to a schema: whether it looks like spam, a one or two sentence summary, up to three points (fits, concern, missing, they ask), and one or two replies, each with an intent from a fixed list. Every summary and point names the answers it came from.

**Claude has no tools and no authority.** It cannot send, book, choose a recipient, change an enquiry or see another one. It only returns text, and a person must press send.

**Code checks the text before anyone sees it.** `checkBrief` in `packages/contracts` drops a point or reply that contains a link, an email address, a blank to fill in, or a number that is not in the client's answers or the business card. A point must cite answers that exist. If the summary fails, the whole result is discarded. These checks catch invented figures, not every wrong sentence, so the client's own words are always one tap away.

**Read on arrival, asked again on opening.** The API starts reading after it has confirmed the client's submission, so a slow or failed model never affects a client. That attempt is not durable. If it is lost, Today asks for whatever is missing for the person being shown and the next two. No queue message, sweep or second key is needed.

**The database decides whether a call may be made.** `claim_enquiry_brief` checks that the assistant is on, that the enquiry is waiting and not being deleted, that nobody else is reading it, and the limits. It then records the call before it is made. A caller is either an owner or editor of the workspace, or the client's own submission, proved by its session capability. The result is saved only by the holder of that claim.

**Limits.** Three attempts per enquiry for each version of the card, 200 calls a workspace and 2,000 across Snapform in 24 hours, enforced in the database. At a limit the page works as it did without the assistant.

**What is stored.** The business card, one checked brief per enquiry, and one `ai_call` row per call with the model, token counts and outcome, and no text. The brief is personal data derived from the response: it cascades from it, so deletion, retention and restore remove it. The card and call rows go with the workspace. Prompts and raw model output are not stored, and none of this text is logged. This changes ADR-026's "never stored" rule for this feature only.

**A changed card makes older briefs stale.** They are hidden and written again when next needed.

**Claude Haiku 5.5 at low effort.** The test set in `apps/api/eval/enquiry-assistant/` decided the model and effort, and is run again before either changes. A refusal, a cut-off or an unreadable result counts as a failed attempt.

**Suspected spam goes last, never away.** It stays in the queue with a label.

**The page never depends on it.** Without a brief, Today shows the same plain brief and empty reply as before. A prepared reply never replaces words the person has typed.

## Alternatives considered

- **Reading in the Jobs Worker.** Retries are built in, but it needs a second copy of the provider key and gives a worker that sends email the job of reading hostile text. Asking again on opening already recovers a lost attempt.
- **Reading only when Today opens.** Cheapest, but the first person on the page would always take seconds.
- **On for every workspace.** Clients gave their answers to the business, so the business decides who else processes them.
- **A lead score.** A number can't be checked or explained. A named concern can.
- **Letting the model quote the client.** Quotes can be subtly altered. The model names the answer and code shows the real one.

## Consequences

- New stored data: `business_card`, `enquiry_brief` and `ai_call` in one migration, reviewed before it is applied.
- The privacy page names Anthropic as a processor of answers for businesses that turn this on.
- The limits bound cost but are not a plan allowance. Allowances are a separate pricing decision, and `ai_call` holds the measurements for it.
- The assistant can still misread someone. The test set measures how often on made-up enquiries, not on real ones.
