import { expect, it, vi } from 'vitest';
import {
  formHead,
  pageWait,
  previewDescription,
  readFormPage,
} from './served-form';
import { formFixture } from '../../../../../packages/contracts/test/form-fixture.ts';

const publicId = '3f9a1c2e-0b4d-4e8f-9a7b-112233445566';
const form = {
  publicId,
  versionId: '7c1d2e3f-4a5b-4c6d-8e7f-001122334455',
  definition: formFixture().definition,
  business: { name: 'Northwind Studio' },
  plan: { badge: true, embed: false },
};
const page = (path = '/f/' + publicId, init?: RequestInit) =>
  new Request('https://snapform.test' + path, init);
const api = (respond: (request: Request) => Response | Promise<Response>) => ({
  fetch: vi.fn(async (request: Request) => respond(request)),
});

it('reads the published form for a form page before the page is sent', async () => {
  const backend = api(() => Response.json({ form }));
  expect(await readFormPage(page(), backend)).toEqual({
    form,
    meta: formHead(form),
  });
  expect(backend.fetch.mock.calls[0][0].url).toBe(
    'https://snapform.test/api/v1/public/forms/' + publicId,
  );
});
it('keeps an embedded form page and an upper-case link working', async () => {
  const backend = api(() => Response.json({ form }));
  expect(
    (
      await readFormPage(
        page('/f/' + publicId.toUpperCase() + '?embed=1'),
        backend,
      )
    )?.form,
  ).toEqual(form);
  expect(backend.fetch.mock.calls[0][0].url).toBe(
    'https://snapform.test/api/v1/public/forms/' + publicId,
  );
});
it('titles the page as unavailable, with no form, only when the API says the form is missing', async () => {
  expect(
    await readFormPage(
      page(),
      api(() => Response.json({ error: {} }, { status: 404 })),
    ),
  ).toEqual({ meta: formHead(null) });
});
it('leaves the page to load the form itself when the read fails, is refused or is malformed', async () => {
  for (const respond of [
    () => Response.json({ error: {} }, { status: 429 }),
    () => Response.json({ error: {} }, { status: 503 }),
    () => Response.json({ form: { ...form, definition: { title: 1 } } }),
    () => new Response('<html>', { status: 200 }),
    () => Promise.reject(new Error('offline')),
  ])
    expect(await readFormPage(page(), api(respond))).toBeUndefined();
});
it('gives up after the wait so a sleeping database never holds the page', async () => {
  const backend = api(
    (request) =>
      new Promise<Response>((resolve, reject) => {
        // A database that answers far too late. Its timer also holds the
        // request, as a real fetch does: with nothing holding it, a garbage
        // collection before the wait ends would leave this test hanging.
        const late = setTimeout(() => resolve(Response.json({ form })), 60_000);
        request.signal.addEventListener('abort', () => {
          clearTimeout(late);
          reject(request.signal.reason);
        });
      }),
  );
  expect(await readFormPage(page(), backend, 20)).toBeUndefined();
});
it('keeps a person in a browser waiting far less than a link-preview fetcher', () => {
  const browser = pageWait(
    page(undefined, { headers: { 'sec-fetch-mode': 'navigate' } }),
  );
  const fetcher = pageWait(
    page(undefined, { headers: { 'user-agent': 'WhatsApp/2.23.20.0' } }),
  );
  expect(browser).toBeLessThanOrEqual(1500);
  // A sleeping database took about three seconds to wake when measured.
  expect(fetcher).toBeGreaterThanOrEqual(5000);
  expect(fetcher).toBeLessThanOrEqual(10000);
});
it('asks only for form pages and only on a page load', async () => {
  const backend = api(() => Response.json({ form }));
  for (const request of [
    page('/'),
    page('/f/not-a-form'),
    page('/f/' + publicId + '/extra'),
    page('/workspaces/' + publicId),
    page('/f/' + publicId, { method: 'POST' }),
  ])
    expect(await readFormPage(request, backend)).toBeUndefined();
  expect(backend.fetch).not.toHaveBeenCalled();
});
it('counts the read against the visitor and never forwards their cookies', async () => {
  const backend = api(() => Response.json({ form }));
  await readFormPage(
    page(undefined, {
      headers: {
        'cf-connecting-ip': '203.0.113.7',
        cookie: 'session=secret',
        authorization: 'Bearer secret',
      },
    }),
    backend,
  );
  const sent = backend.fetch.mock.calls[0][0];
  expect(sent.method).toBe('GET');
  expect(sent.headers.get('cf-connecting-ip')).toBe('203.0.113.7');
  expect(sent.headers.get('cookie')).toBeNull();
  expect(sent.headers.get('authorization')).toBeNull();
});

const named = {
  ...form,
  definition: {
    ...form.definition,
    title: 'Start a project',
    description: 'Tell us what you need and we’ll reply within two days.',
  },
};
const content = (meta: ReturnType<typeof formHead>, key: string) => {
  for (const tag of meta)
    if (
      'content' in tag &&
      (('name' in tag && tag.name === key) ||
        ('property' in tag && tag.property === key))
    )
      return tag.content;
  return undefined;
};
const title = (meta: ReturnType<typeof formHead>) =>
  meta.flatMap((tag) => ('title' in tag ? [tag.title] : []))[0];

it('names the form and the business in the page title and link preview', () => {
  const meta = formHead(named);
  expect(title(meta)).toBe('Start a project · Northwind Studio');
  expect(content(meta, 'og:title')).toBe('Start a project · Northwind Studio');
  expect(content(meta, 'description')).toBe(named.definition.description);
  expect(content(meta, 'og:description')).toBe(named.definition.description);
  expect(content(meta, 'og:type')).toBe('website');
  expect(content(meta, 'og:site_name')).toBe('Snapform');
  expect(content(meta, 'twitter:card')).toBe('summary');
});
it('keeps every form out of search engines, whatever was read', () => {
  for (const read of [named, { ...named, business: undefined }, null])
    expect(content(formHead(read), 'robots')).toBe('noindex, nofollow');
});
it('says who the answers go to when the form has no description', () => {
  const meta = formHead({
    ...named,
    definition: { ...named.definition, description: '  \n ' },
  });
  expect(content(meta, 'og:description')).toBe(
    'Share your details with Northwind Studio.',
  );
  expect(
    previewDescription('', 'Studio North Inc.'),
    'a name that ends a sentence is not given a second full stop',
  ).toBe('Share your details with Studio North Inc.');
});
it('shortens a long description at a word and marks the cut', () => {
  const long = 'Tell us about the project. '.repeat(20).trim();
  const short = previewDescription(long, 'Northwind Studio');
  expect(short.length).toBeLessThanOrEqual(200);
  expect(short.endsWith('…')).toBe(true);
  expect(short).not.toMatch(/[\s.]…$/);
  expect(long.startsWith(short.slice(0, -1))).toBe(true);
  expect(previewDescription('One\n\n  two\tthree', 'N')).toBe('One two three');
  expect(
    [...previewDescription('😀'.repeat(300), 'N')].every(
      (character) => character === '😀' || character === '…',
    ),
    'an emoji is never cut in half',
  ).toBe(true);
});
it('keeps the generic title, with no preview, for a form with no title or no named business', () => {
  for (const unnamed of [
    { ...named, business: undefined },
    { ...named, definition: { ...named.definition, title: '   ' } },
  ]) {
    const meta = formHead(unnamed);
    expect(title(meta)).toBe('Your response · Snapform');
    expect(content(meta, 'og:title')).toBeUndefined();
    expect(content(meta, 'og:description')).toBeUndefined();
  }
});
it('says a missing form is unavailable and previews nothing', () => {
  const meta = formHead(null);
  expect(title(meta)).toBe('Form unavailable · Snapform');
  expect(content(meta, 'og:title')).toBeUndefined();
});
