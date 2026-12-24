import { expect, it } from 'vitest';
import { landingHtml, landingResponse } from './page';

const url = 'https://snapform.example/';
const get = (init?: RequestInit, at = url) =>
  landingResponse(new Request(at, init));

it('answers only the home page, and only reads', () => {
  expect(get()?.status).toBe(200);
  expect(get({ method: 'HEAD' })?.status).toBe(200);
  expect(get({}, `${url}?utm_source=x`)?.status).toBe(200);
  for (const path of ['pricing', 'index.html', 'f/abc', '/'])
    expect(get({}, url + path)).toBeNull();
  for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS'])
    expect(get({ method })).toBeNull();
});

it('sends HTML, without a body for HEAD', async () => {
  const page = get();
  expect(page?.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
  expect(await page?.text()).toBe(landingHtml);
  expect(get({ method: 'HEAD' })?.body).toBeNull();
});

it('asks for compression only when the browser accepts it', () => {
  const encoding = (accepts: string) =>
    get({ headers: { 'Accept-Encoding': accepts } })?.headers.get(
      'Content-Encoding',
    );
  expect(encoding('gzip, deflate, br')).toBe('gzip');
  for (const refused of ['br', 'identity', 'gzip;q=0', 'gzip; q=0.0, br'])
    expect(encoding(refused)).toBeNull();
  expect(get()?.headers.get('Vary')).toBe('Accept-Encoding');
});

it('works under a policy that blocks inline code and other sites', () => {
  const html = landingHtml;
  expect(html).not.toMatch(/\s(style|on[a-z]+)=/i);
  expect(html).not.toMatch(/<style|javascript:/i);
  for (const [, attributes] of html.matchAll(/<script\b([^>]*)>/g))
    expect(attributes).toMatch(/ src="\//);
  // Only the address of the page itself may be absolute.
  const absolute = [...html.matchAll(/(?:src|href)="(https?:[^"]*)"/g)];
  expect(absolute.map(([, address]) => address)).toEqual([
    'https://snapform.jacked.dev/',
  ]);
});

it('has one main heading, unique ids and labels that point at them', () => {
  const html = landingHtml;
  expect(html.match(/<h1\b/g)).toHaveLength(1);
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const [, id] of html.matchAll(
    /(?:aria-labelledby|for|href)="#?([a-z-]+)"/g,
  ))
    expect(ids).toContain(id);
});
