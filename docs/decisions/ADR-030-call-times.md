# ADR-030: Clients pick a call time from the owner's hours

Accepted 24 December 2026 from the user's product decision. It continues [ADR-027](ADR-027-today-enquiry-queue.md), which amended the V1 exclusion of bookings, and adds calls to the replies described there.

## Context

The most common good answer to an enquiry is "let's talk". Agreeing a time then takes several emails, and Snapform can't see any of them. The owner already answers from Today, so the reply can carry the choice of times.

## Decision

**The owner states their hours once.** A workspace has one set: a time zone, one range of hours for each weekday, a call length, the shortest notice, and where the call happens (a link or a few words). Only an owner can change it. Until it is saved, nothing about calls appears elsewhere.

**An offer travels with a reply.** The sender chooses "Let them pick a time" beside the reply. The email then has the sender's words, unchanged, followed by a button. An offer has no life of its own: undoing the reply undoes it, and a reply has at most one.

**Picking a time books it.** The client sees the open times of the next 14 days in their own time zone, presses one and confirms. There is no second approval, because the owner already said yes by offering. The client can move or cancel the call from the same link until it starts. The owner can cancel it from Today, and the client can then pick again.

**Snapform does not see the owner's calendar yet.** It only avoids its own calls. The settings page says so in plain words, and a booked call can be cancelled in two presses. Checking a calendar is a separate decision.

**Open times are worked out, never stored.** One pure function in `packages/contracts` turns the hours, the booked calls and the current time into a list. The page shows that list, and the API works it out again before booking. A time that a clock change skips is never offered, and one that happens twice is offered once.

**The database decides who gets a time.** Booking locks the workspace's hours, so two clients take turns. It refuses a time that overlaps another call, and one worked out from hours that have since changed. Repeating the same request books once and emails once.

**The link is the permission, so it is treated as a secret.** It is 32 bytes derived from the reply's ID and an existing server key, so it is never stored: the database holds only its hash. It sits after the `#`, which browsers don't send, and reaches the API in a header. Opening the page changes nothing, so an email scanner can't book. A link works for 30 days, or until its call has ended, because that is when the client needs to know where to go.

**What a link shows.** The business's name, the form's title, the open times and the client's own call. It never shows other clients, or why a time is missing.

**Two new emails.** When a call is booked or moved, both people get the time in their own time zone, with a calendar file. When one side cancels, the other is told. Each is a row before it is an email and follows the same leases, retries and provider key as replies. A newer change cancels an older message that has not left, and nobody is told about a change to a call they never heard of.

**Limits.** Ten changes to one call, after which the page asks the client to reply to the email instead. The existing request limits apply to the public page.

**Deletion and restore.** Calls and their emails cascade from the response. Hours go with the workspace. A restored backup cancels every email that had not been sent.

**A switch.** `CALL_TIMES` turns the whole feature off. Links already sent then say they are not available.

## Alternatives considered

- **The owner approves each pick.** Safer without a calendar, but it brings back the waiting this removes.
- **The owner chooses three times for each reply.** More presses for every enquiry, and the times go stale while the client thinks.
- **Storing the link, or a random token.** Jobs needs the same link again when it retries an email. Deriving it avoids keeping a working secret in the database and its backups.
- **An exclusion constraint against overlaps.** It needs a database extension. The lock already makes bookings in one workspace take turns.
- **A date and time-zone library.** `Intl` has the same rules, and one tested function covers what is needed.

## Consequences

- New stored data: the workspace's hours and time zone, each call's time and place, and the client's time zone.
- Without a calendar, a client can pick a time when the owner is busy elsewhere.
- One range of hours a day can't express a lunch break. Days off need the day switched off.
- Deleting a response also deletes its call, and nobody is told.
- A question that asks for a preferred time inside a form is separate work on these rules.
