import { publicFormEnvelopeSchema } from '@snapform/contracts/public-form';
import type { PublicForm } from '@snapform/contracts/public-form';
import { documentTitle, responseTitle, unavailableTitle } from './titles';

type HeadTag =
  | { title: string }
  | { name: string; content: string }
  | { property: string; content: string };
/**
 * What the server hands a form's page before sending it: its title and link
 * preview, and the published form when there is one. Built on the server so
 * none of this code is sent to browsers.
 */
export type FormPage = { meta: HeadTag[]; form?: PublicForm };
const formPath =
  /^\/f\/([a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/i;
/**
 * The line under the title in a link preview: the form's own introduction, or
 * who is asking when it has none. Chat apps cut long text mid-word, so a long
 * introduction is cut here at a word instead.
 */
export function previewDescription(description: string, business: string) {
  const text = description.replace(/\s+/g, ' ').trim();
  if (!text)
    return `Share your details with ${business}${/[.!?]$/.test(business) ? '' : '.'}`;
  if (text.length <= 200) return text;
  // Half of an emoji is never left behind.
  const start = text.slice(0, 199).replace(/[\uD800-\uDBFF]$/, '');
  const space = start.lastIndexOf(' ');
  return (
    (space > 120 ? start.slice(0, space) : start).replace(
      /[\s.,;:!?–—-]+$/,
      '',
    ) + '…'
  );
}
/**
 * A form's page title and link preview. A form with a named business is
 * introduced by both; one without keeps the generic title, as the browser
 * does. Forms never invite search engines.
 */
export function formHead(form: PublicForm | null): HeadTag[] {
  const robots = { name: 'robots', content: 'noindex, nofollow' };
  if (!form) return [{ title: unavailableTitle }, robots];
  const business = form.business?.name,
    heading = form.definition.title.trim();
  if (!business || !heading) return [{ title: responseTitle }, robots];
  const title = documentTitle(heading, business),
    description = previewDescription(form.definition.description, business);
  return [
    { title },
    robots,
    { name: 'description', content: description },
    { property: 'og:title', content: title },
    { property: 'og:description', content: description },
    { property: 'og:type', content: 'website' },
    { property: 'og:site_name', content: 'Snapform' },
    { name: 'twitter:card', content: 'summary' },
  ];
}
/**
 * How long a form's page may wait for its form, in milliseconds. Someone
 * watching a browser gets the page quickly and sees it load the form itself if
 * the database is slow. A link-preview fetcher shows nobody a blank page and
 * never runs the page, so it is worth waiting for a sleeping database to wake.
 * Browsers mark a page load with Sec-Fetch-Mode; fetchers send no such header.
 */
export const pageWait = (request: Request) =>
  request.headers.get('sec-fetch-mode') === 'navigate' ? 1200 : 8000;
/**
 * Reads the published form while its page is prepared. Link previews read only
 * the HTML, so the page has to name the form itself; the form then also opens
 * without a second request. Anything short of a clear answer returns nothing
 * and the page loads the form in the browser, as it always could.
 */
export async function readFormPage(
  request: Request,
  api: { fetch: (request: Request) => Promise<Response> },
  wait = pageWait(request),
): Promise<FormPage | undefined> {
  const url = new URL(request.url);
  const id =
    request.method === 'GET' ? url.pathname.match(formPath)?.[1] : undefined;
  if (!id) return undefined;
  // The API limits public reads per visitor, so it is told who is asking.
  // Nothing else of the visitor's request is passed on.
  const visitor = request.headers.get('cf-connecting-ip');
  try {
    const response = await api.fetch(
      new Request(new URL('/api/v1/public/forms/' + id.toLowerCase(), url), {
        headers: visitor ? { 'cf-connecting-ip': visitor } : undefined,
        signal: AbortSignal.timeout(wait),
      }),
    );
    if (response.status === 404) return { meta: formHead(null) };
    if (!response.ok) return undefined;
    const envelope = publicFormEnvelopeSchema.safeParse(await response.json());
    if (!envelope.success) return undefined;
    const form = envelope.data.form;
    return { meta: formHead(form), form };
  } catch {
    return undefined;
  }
}
