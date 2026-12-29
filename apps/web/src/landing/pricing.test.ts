import { expect, it } from 'vitest';
import { plans, prices } from '@snapform/contracts/plans';
import { pricingHtml, pricingResponse } from './pricing';

const url = 'https://snapform.example/pricing';
const get = (init?: RequestInit, at = url) =>
  pricingResponse(new Request(at, init));
const text = pricingHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

it('answers only the pricing page, and only reads', async () => {
  expect(get()?.status).toBe(200);
  expect(get({}, `${url}/`)?.status).toBe(200);
  expect(get({}, `${url}?utm_source=x`)?.status).toBe(200);
  expect(await get()?.text()).toBe(pricingHtml);
  expect(get({ method: 'HEAD' })?.body).toBeNull();
  for (const path of ['', '/pricing/pro', '/pricings', '/app'])
    expect(get({}, 'https://snapform.example' + path)).toBeNull();
  for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS'])
    expect(get({ method })).toBeNull();
});

it('states the plans as the plan rules have them', () => {
  expect(prices.monthly.INR).toBe(149900);
  for (const said of [
    'Start free. Pro is ₹1,499 a month.',
    'About ₹50 a day. Or ₹14,990 a year, which is two months free.',
    `Vicky on ${plans.free.monthlyBriefs} enquiries a month`,
    'Up to 1,000 enquiries a month',
    `${plans.free.liveForms} live forms`,
    'Up to 10,000 enquiries a month',
    `${plans.pro.seats} people in the workspace`,
    'Vicky reads the enquiry and writes the next step Every enquiry 20 a month',
    'Enquiries a month 10,000 1,000',
    'Live forms Unlimited 5',
    'Price ₹1,499 a month ₹0',
  ])
    expect(text).toContain(said);
  expect(plans.pro.monthlyBriefs).toBeNull();
  expect(plans.pro.liveForms).toBeNull();
  // Nothing the product does not do yet.
  expect(text).not.toMatch(/coming soon|guarantee|money back|upload/i);
});

it('sends people to start free or to upgrade, and nowhere else to buy', () => {
  const buttons = [
    ...pricingHtml.matchAll(/<a class="btn" href="([^"]+)">([^<]+)/g),
  ].map(([, href, label]) => [href, label.trim()]);
  expect(buttons).toEqual([
    ['/app?plan=pro', 'Get Pro'],
    ['/start', 'Build your form'],
    ['/start', 'Build your form'],
  ]);
});

it('works with no script, under a policy that blocks inline code and other sites', () => {
  expect(pricingHtml).not.toMatch(/<script|<style|javascript:/i);
  expect(pricingHtml).not.toMatch(/\s(style|on[a-z]+)=/i);
  const absolute = [...pricingHtml.matchAll(/(?:src|href)="(https?:[^"]*)"/g)];
  expect(absolute.map(([, address]) => address)).toEqual([
    'https://snapform.jacked.dev/pricing',
  ]);
});

it('has one main heading, unique ids and labels that point at them', () => {
  expect(pricingHtml.match(/<h1\b/g)).toHaveLength(1);
  const ids = [...pricingHtml.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const [, id] of pricingHtml.matchAll(
    /(?:aria-labelledby|href)="#?([a-z-]+)"/g,
  ))
    expect(ids).toContain(id);
});
