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
