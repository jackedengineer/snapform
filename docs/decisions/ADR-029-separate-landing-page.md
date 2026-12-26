# ADR-029: The landing page is served without the app

Accepted 24 December 2026 by the user, together with the separate size limits below. It amends [ADR-022](ADR-022-route-performance-budgets.md) and [ADR-023](ADR-023-launch-total-js-budget.md), which counted the home page as one of the app's routes.

## Context

The new landing page shows the product moving: a night on a slider, a short film, a dashboard and an example to try. The old page was a route of the React app, so every first visit downloaded about 125 KiB of JavaScript, most of it a runtime the page hardly used. The app's own totals were also almost full (248.48 of 250 KiB JavaScript and 19.96 of 20 KiB CSS), so the new page could not have fitted beside it.

## Decision

**`/` is a page of its own.** The web Worker answers GET and HEAD for `/` with fixed HTML from `apps/web/src/landing/` before the app is asked. Nothing from the request goes into the HTML. Every other address, method and page is unchanged.

**The same protections apply.** The response goes through the same code as every other page: the content security policy, no-store, no-sniff, referrer, permissions and transport headers. The page has no inline script or style, and loads nothing from another site.

**It has its own small budget.** Its script is at most 12 KiB gzip and its styles at most 12 KiB gzip. The app keeps its limits: 250 KiB of JavaScript, 20 KiB of CSS and every per-route limit. The home route's 125 KiB limit goes, because that route no longer exists.

**The two cannot share code.** The page's files are built by themselves and emitted as `assets/landing.js` and `assets/landing.css`. `pnpm check:bundle` counts exactly those two files against the page's budget. It fails if either is missing or empty, if the script imports anything, or if any app file refers to them. So app code cannot be moved out of the app's count this way, and no other file has an exemption.

**It must read without its script.** The headline, the example answers, the setup steps, the questions and every link are in the HTML. The film and the dashboard show a written version instead, and the example to try is left out.

## Extended 25 December 2026: the help and legal pages

`/privacy`, `/terms`, `/refunds`, `/support` and `/report-abuse` are words and links, but each one loaded the whole app to show them. The web Worker now answers GET and HEAD for them with finished HTML as well (`apps/web/src/info/`), through the same security headers. They are still written as React components and use the app's stylesheet, so they look the same, but they are rendered in the Worker and send no script at all.

They leave the app's JavaScript count because no browser downloads any for them. Nothing was moved into a file that the count skips, their styles still count towards the app's CSS, and every limit is unchanged. A page that needs a script belongs in the app.

## Extended 26 December 2026: the pricing page

`/pricing` is answered the same way by `landing/pricing.ts`: finished HTML built once from `packages/contracts/src/plans.ts`, with the landing stylesheet and no script at all. It was an app route that loaded the app to show two lists. The monthly and yearly prices are stated together, so nothing on the page needs a toggle; rupees only, which is what checkout offers. The app route and its component are removed, and links to it are plain links. The page states only what the product does today and the refund policy as written.

## Consequences

- A first visit downloads about 20 KiB of script and styles, instead of about 136 KiB.
- Links between the page and the app load a new document.
- The page repeats a little CSS, such as the reset and the buttons. Colors, type and easing still come from `design/tokens.css`.
- The two files have fixed names, so browsers check for a newer copy on each visit instead of keeping them for good.

## Alternatives considered

- **Keep it as a React route.** One system, but it would not fit the app's totals and would send visitors six times the code.
- **Raise the app's totals.** This would loosen the limit for every screen to pay for one page.
- **Host the page somewhere else.** A second deployment, with its own security headers to keep in step.
