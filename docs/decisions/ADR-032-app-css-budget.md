# ADR-032: App CSS ceiling for the redesigned signed-in app

Status: accepted by the user on 25 December 2026, during the Today redesign.

The first-slice budgets capped all emitted app CSS at 20 KiB gzip. Before the
redesign the app measured 19.91 KiB, so the limit had 0.09 KiB to spare.

The redesign gives every signed-in page one frame: a top bar with a Today/Forms
switch, an account menu, and a sky behind Today that follows the hour. With the
first screen rebuilt the app measures 20.60 KiB:

| Stylesheet          | Before    | After     |
| ------------------- | --------- | --------- |
| Shared app styles   | 10.40 KiB | 10.95 KiB |
| Today               | 2.38 KiB  | 2.59 KiB  |
| All emitted app CSS | 19.91 KiB | 20.60 KiB |

Declarations the new frame made dead were removed first. No other unused rules
were found, and the canonical tokens of ADR-025 were left alone. Fitting under
20 KiB would have meant cutting the sky, the sliding marker in the switch and
the menu's opening animation, which are the redesign.

The user approved raising only this ceiling, to 21 KiB gzip. The landing page's
own 12 KiB CSS budget, every JavaScript budget, the font budget and all
correctness, security and latency gates are unchanged. The checker still counts
every app stylesheet it emits, including those of lazy routes.

The forms list, the editor and the responses screen are rebuilt next. Each
replaces styles written for the old layout, so each should leave the total no
higher than it found it. If one cannot, that is a new decision, not room this
one grants.

## Forms page: 20.83 KiB

Status: accepted by the user on 25 December 2026, during the forms redesign.

The rebuilt forms page leaves the app at 20.83 KiB, which is 0.23 KiB above the
figure this record asked later screens to keep to. The 21 KiB ceiling does not
change.

| Stylesheet          | After Today | After Forms |
| ------------------- | ----------- | ----------- |
| Shared app styles   | 10.95 KiB   | 10.59 KiB   |
| Forms page          | not kept    | 1.67 KiB    |
| All emitted app CSS | 20.60 KiB   | 20.83 KiB   |

The page gained one large question that grows as it is typed, pill buttons, a
cover for each form in its own colour and a light focus ring for dark skies.
About 210 lines written for the old list, the starter cards and the workspace
heading were removed, and a whole-word scan found no other unused class.
Fitting under 20.60 KiB would have meant cutting the cover's hover lift, the
entrance of each written question and that focus ring.

The editor and the responses screen follow. The same rule holds from this
figure: each should leave the total no higher than it found it, and going over
is a new decision.

## Reply from the answers page: 20.84 KiB

Status: the user was shown this figure on 26 December 2026 and chose to open
the change.

The rebuilt responses screen left the total at 20.83 KiB. The reply button
added afterwards needs a row that holds it beside "More answers" and wraps on a
phone, which adds 0.01 KiB. The 21 KiB ceiling does not change.

## Audit polish: ceiling raised to 22 KiB

Status: accepted by the user on 28 December 2026, after seeing the measured
figure.

The audit's fixes had brought the total to exactly 21.00 KiB. The polish pass
that followed measures 21.48 KiB, 0.48 KiB over. What it adds: one drop-down
arrow for every select, dialogs that ease in and out, the currency sign inside
the client's number box, Send held in reach on a long review, the Share
panel's alignment, and spacing fixes across the account pages.

A whole-word scan of every class in the app's stylesheets found none unused, so
fitting under 21 KiB would have meant removing something in use. The user chose
to raise only this ceiling, to 22 KiB gzip, which leaves 0.52 KiB. The landing
page's own limits do not change. The same rule holds: going over is a new
decision.
