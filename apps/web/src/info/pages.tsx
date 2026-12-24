import type { ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { staticPage } from '../static-page';
import { Privacy } from './privacy';
import { Refunds } from './refunds';
import { ReportAbuse } from './report-abuse';
import { Support } from './support';
import { Terms } from './terms';
// Words and links only, so a reader is sent finished HTML and no script.
const pages = new Map<string, [title: string, page: ComponentType]>([
  ['/privacy', ['Privacy', Privacy]],
  ['/terms', ['Terms of service', Terms]],
  ['/refunds', ['Cancellation and refund policy', Refunds]],
  ['/support', ['Support', Support]],
  ['/report-abuse', ['Report abuse', ReportAbuse]],
]);
const render = (title: string, Page: ComponentType, stylesheet: string) =>
  `<!doctype html>${renderToStaticMarkup(
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{`${title} · Snapform`}</title>
        <link rel="stylesheet" href={stylesheet} />
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
      </head>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <Page />
      </body>
    </html>,
  )}`;
/** Answers the help and legal pages; null leaves the request to the app. */
export function infoResponse(
  request: Request,
  stylesheet: string,
): Response | null {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  const page = pages.get(new URL(request.url).pathname.replace(/\/$/, ''));
  return page ? staticPage(request, render(...page, stylesheet)) : null;
}
