import font from '../../../../design/fonts/geist-latin-variable.woff2?url';
import hero from './hero.html?raw';
import film from './film.html?raw';
import board from './board.html?raw';
import demo from './demo.html?raw';
import setup from './setup.html?raw';
import questions from './questions.html?raw';
import closing from './closing.html?raw';

const site = 'https://snapform.jacked.dev';
const title = 'Snapform: the next step for each enquiry, ready to send';
const description =
  'An enquiry form for freelancers, agencies and coaches. It asks clients what you need to know, suggests what to do next and writes the message for you to check and send.';
// The build puts both in place under fixed names (see vite.config.ts).
const [styles, script] = import.meta.env.DEV
  ? ['/src/landing/landing.css', '/src/landing/landing.ts']
  : ['/assets/landing.css', '/assets/landing.js'];

/** The whole page. Nothing from a request ever goes into it. */
export const landingHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${site}/">
<meta property="og:type" content="website">
<meta property="og:url" content="${site}/">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="${site}/share.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Clients fill in your form. Your next step is ready.">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="preload" href="${font}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${styles}">
<script type="module" blocking="render" src="${script}"></script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
${hero}<main>
${film}${board}${demo}${setup}${questions}</main>
${closing}</body>
</html>
`;

function acceptsGzip(request: Request) {
  // Cloudflare rewrites Accept-Encoding and keeps the visitor's own here.
  const accepted =
    request.cf?.clientAcceptEncoding ?? request.headers.get('Accept-Encoding');
  return /\bgzip\b(?!\s*;\s*q=0(\.0*)?\s*(,|$))/.test(String(accepted ?? ''));
}

/** Answers `/` without loading the app; null leaves the request to the app. */
export function landingResponse(request: Request): Response | null {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  if (new URL(request.url).pathname !== '/') return null;
  const headers = new Headers({
    'Content-Type': 'text/html; charset=utf-8',
    Vary: 'Accept-Encoding',
  });
  // The Workers runtime compresses the body to match this header.
  if (acceptsGzip(request)) headers.set('Content-Encoding', 'gzip');
  return new Response(request.method === 'HEAD' ? null : landingHtml, {
    headers,
  });
}
