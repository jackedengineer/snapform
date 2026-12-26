# ADR-033: App JavaScript ceiling for changing a form by asking

Status: accepted by the user on 26 December 2026, with the editor's change box.
It supersedes the aggregate ceiling of
[ADR-023](ADR-023-launch-total-js-budget.md); nothing else in that record
changes.

ADR-023 capped all emitted app JavaScript, including lazy routes, at 250 KiB
gzip. With the redesigned Today page, forms list and editor merged or ready,
the app measured 249.50 KiB, so the limit had 0.5 KiB to spare.

ADR-026 puts "ask for a change" in the first release of AI form building. The
editor's part of it is a box that sends the request and the current draft,
shows the form changing, says what changed in one line and offers Undo:

| Measure                 | Before     | After      |
| ----------------------- | ---------- | ---------- |
| All emitted app JS      | 249.50 KiB | 251.17 KiB |
| Editor route (≤190 KiB) | 175.92 KiB | 178.48 KiB |

The box shares the stream reader, error messages and one-at-a-time guard that
building a form already uses, so what it adds is the dialog, the summary of
what changed and the editor's wiring. No unused code was found elsewhere to
make room: the usage meter, the starter forms and the shared screens are all
still used. Fitting under 250 KiB would have meant dropping the summary and
Undo, which are what make a change by a model safe to accept.

The user approved raising only this ceiling, to 252 KiB gzip. Every per-route
budget, the app CSS ceiling of ADR-032, the landing page's budgets, the font
budget and all correctness, security and latency gates are unchanged. The
checker's counting rules are unchanged: every emitted app chunk counts, and no
code is bundled eagerly or left out of the count to fit.

The responses screen is rebuilt next. It replaces code written for the old
layout, so it should leave the total no higher than it finds it. If it cannot,
that is a new decision, not room this one grants.

## Reply from the answers page: 251.39 KiB

Status: the user was shown these figures on 26 December 2026 and chose to open
the change.

The rebuilt responses screen left the total at 251.17 KiB, as this record
asked. A later change on that screen adds a button that opens a waiting person
on Today. It is new behaviour, not a replacement for old code, and adds about
0.22 KiB: Today reads a person from its address and looks for them once, the
answers page gains the button, and the route table gains one search field.

The 252 KiB ceiling does not change, and 0.61 KiB of it remains. Going over it
is a new decision.
