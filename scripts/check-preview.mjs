import assert from 'node:assert/strict';

const base = 'http://127.0.0.1:5173';
const response = await fetch(base);
assert.equal(response.status, 200);
assert.match(response.headers.get('cache-control') || '', /no-transform/);
const html = await response.text();
// The landing page is served without the app, under the same headers.
assert.match(html, /Your next step is&nbsp;ready\./);
assert.match(html, /A simplified example\. Nothing is really sent\./);
assert.equal(response.headers.get('content-type'), 'text/html; charset=utf-8');
assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
assert.match(response.headers.get('permissions-policy') || '', /camera=\(\)/);
assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)/, 'no inline script on /');
for (const [path, type] of [
  ['/assets/landing.js', /javascript/],
  ['/assets/landing.css', /css/],
  ['/share.png', /png/],
]) {
  assert.ok(html.includes(path), `/ must refer to ${path}`);
  const file = await fetch(base + path);
  assert.equal(file.status, 200, `${path} must be served`);
  assert.match(file.headers.get('content-type') || '', type);
}
for (const [, font] of html.matchAll(/href="([^"]+\.woff2)"/g))
  assert.equal((await fetch(base + font)).status, 200, `${font} must exist`);
const head = await fetch(base, { method: 'HEAD' });
assert.equal(head.status, 200);
assert.equal(await head.text(), '');
for (const [path, title] of [
  ['/support', 'A little help, a clear next step.'],
  ['/privacy', 'Your information, explained.'],
  ['/report-abuse', 'Report a concern.'],
  ['/terms', 'The terms for using Snapform.'],
  ['/refunds', 'Cancelling and refunds.'],
]) {
  const page = await fetch(base + path);
  assert.equal(page.status, 200, `${path} must render without authentication`);
  const content = await page.text();
  assert.ok(
    content.includes(title),
    `${path} must render its page content on the server`,
  );
  assert.ok(
    content.includes('mailto:trainwithchirag@gmail.com'),
    `${path} must expose the monitored contact`,
  );
  assert.ok(
    !page.headers
      .get('content-security-policy')
      ?.includes('challenges.cloudflare.com'),
  );
}
const missing = await fetch(base + '/privacy/missing');
assert.equal(missing.status, 404);
const missingHtml = await missing.text();
assert.equal(
  /<main[^>]*\bid="main"/.test(missingHtml),
  true,
  '404 must preserve the global skip-link target',
);
assert.deepEqual(
  missingHtml.match(/<title>[^<]*<\/title>/g),
  ['<title>Page not found · Snapform</title>'],
  '404 must be served with its own title, not the landing page’s',
);
assert.doesNotMatch(
  missingHtml,
  /<meta name="description"/,
  '404 must not carry another page’s description',
);
const appPage = await fetch(base + '/login');
const appHtml = await appPage.text();
const nonce = appPage.headers
  .get('content-security-policy')
  ?.match(/'nonce-([^']+)'/)?.[1];
assert.ok(nonce, 'production HTML must have a CSP nonce');
const inlineScripts = [
  ...appHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g),
].filter(([, attributes, body]) => !attributes.includes('src=') && body.trim());
assert.ok(inlineScripts.length > 0, 'SSR must include hydration scripts');
for (const [, attributes] of inlineScripts)
  assert.ok(
    attributes.includes(`nonce="${nonce}"`),
    'every inline hydration script must use the response nonce',
  );
assert.ok(
  !response.headers
    .get('content-security-policy')
    .includes('challenges.cloudflare.com'),
  'private/marketing pages must not authorize the challenge provider',
);
// style-src 'self' blocks style attributes, so server HTML must carry none:
// the browser would refuse them and log a violation on every visit.
assert.match(
  response.headers.get('content-security-policy'),
  /style-src 'self'(;|$)/,
);
for (const path of [
  '/',
  '/start',
  '/pricing',
  '/login',
  '/signup',
  '/terms',
  '/refunds',
]) {
  const body = path === '/' ? html : await (await fetch(base + path)).text();
  assert.ok(
    !/<[^>]+\sstyle="/.test(body),
    `${path} must not render style attributes that the CSP blocks`,
  );
}
assert.match(
  response.headers.get('content-security-policy'),
  /frame-ancestors 'none'/,
  'pages other than public forms must refuse framing',
);
const collector = await fetch(base + '/f/11111111-1111-4111-8111-111111111111');
assert.equal(collector.status, 200);
assert.match(
  collector.headers.get('content-security-policy'),
  /frame-src 'self' https:\/\/challenges\.cloudflare\.com/,
);
assert.match(
  collector.headers.get('content-security-policy'),
  /frame-ancestors \*;/,
  'public forms must be embeddable on any site',
);
const embedScript = await fetch(base + '/embed.js');
assert.equal(embedScript.status, 200);
assert.match(embedScript.headers.get('content-type') || '', /javascript/);
assert.ok((await embedScript.text()).length < 2048);
const collectorPage = await collector.text();
assert.match(collectorPage, /Opening your form/);
// The form's page asks the API for its form before it is sent. Nothing is
// published under this identity, so the page says so and previews nothing.
assert.match(collectorPage, /<title>Form unavailable · Snapform<\/title>/);
assert.match(collectorPage, /<meta name="robots" content="noindex, nofollow"/);
assert.doesNotMatch(collectorPage, /og:title/);
const second = await fetch(base);
assert.notEqual(
  second.headers.get('content-security-policy'),
  response.headers.get('content-security-policy'),
  'nonces must be request-scoped',
);
const review = await fetch(`${base}/api/v1/brief/review`, {
  method: 'POST',
  headers: { Origin: base, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    goal: 'A synthetic consulting project.',
    budget: 0,
    currency: 'INR',
    targetDate: '2028-02-29',
  }),
});
assert.equal(
  review.status,
  200,
  'same-origin service binding must reach Express',
);
assert.deepEqual(await review.json(), {
  brief: {
    goal: 'A synthetic consulting project.',
    budget: 0,
    currency: 'INR',
    targetDate: '2028-02-29',
  },
});
console.log(
  'Production SSR, unique CSP nonces and the same-origin Express service binding passed.',
);
const download = await fetch(
  `${base}/api/v1/workspaces/11111111-1111-4111-8111-111111111111/forms/22222222-2222-4222-8222-222222222222/response-export?versionId=33333333-3333-4333-8333-333333333333`,
  { headers: { Accept: 'text/html' } },
);
assert.equal(download.status, 401);
assert.match(download.headers.get('Content-Type'), /text\/html/);
assert.equal(download.headers.get('Content-Disposition'), null);
assert.match(await download.text(), /Sign in to download/);
console.log(
  'Native export authorization errors render through the real web-to-API Worker boundary.',
);
const receiptPath = `${base}/api/v1/hooks/resend`;
const unsignedReceipt = await fetch(receiptPath, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: '{}',
});
assert.equal(unsignedReceipt.status, 401);
assert.equal(unsignedReceipt.headers.get('Cache-Control'), 'no-store');
assert.equal(await unsignedReceipt.text(), '');
const receiptGet = await fetch(receiptPath);
assert.equal(receiptGet.status, 405);
assert.equal(receiptGet.headers.get('Allow'), 'POST');
assert.equal(await receiptGet.text(), '');
console.log(
  'Provider callbacks reach the private jobs Worker and reject unsigned or wrong-method requests.',
);
