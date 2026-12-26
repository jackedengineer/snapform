import { formatMoney, plans, prices } from '@snapform/contracts/plans';
import { staticPage } from '../static-page';
import { font, site, styles } from './page';

const count = new Intl.NumberFormat('en-IN'),
  money = (minorUnits: number) => formatMoney('INR', minorUnits),
  { free, pro } = plans,
  monthly = money(prices.monthly.INR),
  yearly = money(prices.annual.INR),
  daily = money(Math.round(prices.monthly.INR / 30 / 100) * 100),
  title = 'Pricing · Snapform',
  description = `Snapform is free to start. Pro is ${monthly} a month: Vicky reads every enquiry, picks the next step and writes the message for you to send.`;
const list = (items: string[]) =>
  `<ul>${items.map((item) => `<li>${item}</li>`).join('')}</ul>`;
const rows: [label: string, pro: string, free: string][] = [
  [
    'Vicky reads the enquiry and writes the next step',
    'Every enquiry',
    `${free.monthlyBriefs} a month`,
  ],
  [
    'Enquiries a month',
    count.format(pro.monthlyResponses),
    count.format(free.monthlyResponses),
  ],
  ['Live forms', 'Unlimited', `${free.liveForms}`],
  ['People in the workspace', `${pro.seats}`, `${free.seats}`],
  ['“Powered by Snapform” badge', 'Removed', 'Shown'],
  ['Embed on your website', 'Yes', 'No'],
  ['Build a form by describing it', 'Yes', 'Yes'],
  ['Conditional questions', 'Yes', 'Yes'],
  ['Email when an enquiry arrives', 'Yes', 'Yes'],
  ['CSV export and webhooks', 'Yes', 'Yes'],
  ['Price', `${monthly} a month`, money(0)],
];
const questions: [question: string, answer: string][] = [
  [
    'What happens when I reach a limit?',
    `Nothing is ever charged automatically. After Vicky’s ${free.monthlyBriefs} enquiries on Free, new ones still arrive in full and you write the next step yourself. At ${count.format(free.monthlyResponses)} enquiries in a month, your forms stop taking new ones until the 1st of the next month, or until you go Pro.`,
  ],
  [
    'Can I cancel?',
    'Any time, from Plan and billing. Pro stays on until the end of the period you paid for, then the workspace moves to Free. Your live forms stay live and nothing is deleted. <a href="/refunds">Read the cancellation and refund policy</a>',
  ],
  [
    'How do I pay?',
    `Through Razorpay, in rupees. ${monthly} a month, or ${yearly} a year, which is two months free.`,
  ],
  [
    'Does Vicky send anything without me?',
    'No. Vicky reads each enquiry, suggests the next step and writes the message. You press Send every time, and you can change any word first.',
  ],
  [
    'Who can see my clients’ answers?',
    'You and your team. Vicky runs on Claude, an AI model from Anthropic, so with Vicky on, Anthropic also receives the answers and your business description. Its terms don’t allow training on them. <a href="/privacy">Read the privacy page</a>',
  ],
  [
    'Is Snapform new?',
    'Yes, so there are no customer stories here yet. Build a form without an account and judge it on your own enquiries.',
  ],
];

/** The whole page: no script, and nothing from a request ever goes into it. */
export const pricingHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${site}/pricing">
<meta property="og:type" content="website">
<meta property="og:url" content="${site}/pricing">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="${site}/share.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="preload" href="${font}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${styles}">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="wrap site-head">
<a class="wordmark" href="/" aria-label="Snapform home">snapform<i></i></a>
<nav aria-label="Main"><a href="/pricing" aria-current="page">Pricing</a><a href="/login">Sign in</a></nav>
</header>
<main id="main" class="pricing" tabindex="-1">
<section class="wrap price" aria-labelledby="title">
<h1 id="title">Start free. Pro is ${monthly} a month.</h1>
<p>Build your form and take real enquiries without paying. Go Pro when you want the next step ready for every one of them.</p>
</section>
<div class="wrap plans">
<section class="plan pro" aria-labelledby="pro">
<header><h2 id="pro">Pro</h2><p>For enquiries every week</p></header>
<p class="amount"><b>${monthly}</b> a month</p>
<p class="fine">About ${daily} a day. Or ${yearly} a year, which is two months free.</p>
<a class="btn" href="/app">Get Pro</a>
<p class="fine">Cancel any time. Pro runs to the end of the period you paid for.</p>
${list([
  '<b>Vicky on every enquiry</b>: the next step chosen and the message written',
  `Up to ${count.format(pro.monthlyResponses)} enquiries a month`,
  'Unlimited live forms',
  `${pro.seats} people in the workspace`,
  'No Snapform badge on your forms',
  'Embed forms on your website',
])}
</section>
<section class="plan" aria-labelledby="free">
<header><h2 id="free">Free</h2><p>To try it with real clients</p></header>
<p class="amount"><b>${money(0)}</b></p>
<p class="fine">Free for as long as you like. Forms carry a small “Powered by Snapform” badge.</p>
<a class="btn" href="/start">Build your form</a>
<p class="fine">No card. No account until you publish.</p>
${list([
  `<b>Vicky on ${free.monthlyBriefs} enquiries a month</b>`,
  `Up to ${count.format(free.monthlyResponses)} enquiries a month`,
  `${free.liveForms} live forms`,
  `${free.seats} person`,
  'Share your form by link',
])}
</section>
</div>
<ul class="wrap assure">
<li><b>No card to start</b>No account either, until you publish.</li>
<li><b>Cancel any time</b>Pro runs to the end of the period you paid for.</li>
<li><b>You press Send</b>Vicky never sends anything for you.</li>
</ul>
<section class="wrap one" aria-labelledby="one">
<div>
<h2 id="one">What Pro does with one enquiry.</h2>
<ol>
<li><b>10:12 pm.</b> Farah fills in your form. She wants a logo and menus.</li>
<li><b>Vicky reads it</b> and picks the next step: ask what’s missing.</li>
<li><b>The message is written.</b> In the morning you read it and press Send.</li>
</ol>
<p>On Free, Vicky does this for ${free.monthlyBriefs} enquiries a month. On Pro, for every one.</p>
</div>
<div class="sample" aria-hidden="true">
<p><b>Farah</b><span>10:12 pm</span></p>
<p>A logo and menus</p>
<div><small>Next step</small><b>Ask what’s missing</b><p>Hi Farah, thanks for getting in touch. How many menus do you need, and do you have a date in mind?</p></div>
<i>Send</i>
</div>
</section>
<section class="wrap compare" aria-labelledby="compare">
<h2 id="compare">Free and Pro, side by side.</h2>
<table>
<thead><tr><td></td><th scope="col">Pro</th><th scope="col">Free</th></tr></thead>
<tbody>${rows
  .map(
    ([label, paid, unpaid]) =>
      `<tr><th scope="row">${label}</th><td>${paid}</td><td>${unpaid}</td></tr>`,
  )
  .join('')}</tbody>
</table>
</section>
<section class="wrap facts" aria-labelledby="facts">
<h2 id="facts">Before you pay.</h2>
<div>${questions
  .map(
    ([question, answer]) =>
      `<details><summary>${question}</summary><p>${answer}</p></details>`,
  )
  .join('')}</div>
</section>
</main>
<section class="dusk" aria-labelledby="dusk">
<div class="wrap">
<h2 id="dusk">Start free.<br>Decide later.</h2>
<a class="btn" href="/start">Build your form <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4"/></svg></a>
<p class="fine note">No card. No account until you publish.</p>
</div>
<footer class="wrap site-foot">
<a class="wordmark" href="/" aria-label="Snapform home">snapform<i></i></a>
<nav aria-label="Help and privacy"><a href="/support">Support</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/refunds">Refunds</a><a href="/report-abuse">Report abuse</a></nav>
</footer>
</section>
</body>
</html>
`;

/** Answers `/pricing` without loading the app; null leaves the request to the app. */
export function pricingResponse(request: Request): Response | null {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  return new URL(request.url).pathname.replace(/\/$/, '') === '/pricing'
    ? staticPage(request, pricingHtml)
    : null;
}
