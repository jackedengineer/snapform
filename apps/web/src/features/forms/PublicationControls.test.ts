import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import {
  EmailOffer,
  EmbedOffer,
  PublicationControls,
  embedAllowed,
  embedCode,
  whatsAppShare,
} from './PublicationControls';
import { request } from './api';

vi.mock('../auth/AccountLayout', () => ({
  useAccountUser: () => ({ id: 'qa-user' }),
}));
// Router links render as plain anchors; the router itself is not under test.
vi.mock('@tanstack/react-router', () => ({
  Link: ({
    to,
    params,
    children,
  }: {
    to: string;
    params: { workspaceId: string };
    children: string;
  }) =>
    createElement(
      'a',
      { href: to.replace('$workspaceId', params.workspaceId) },
      children,
    ),
}));

function render(enabled: boolean, owner: boolean) {
  const workspaceId = crypto.randomUUID(),
    formId = crypto.randomUUID();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnMount: false } },
  });
  client.setQueryData(['email-notifications', 'qa-user', workspaceId, formId], {
    settings: { enabled, revision: enabled ? 1 : 0 },
    deliveries: [],
  });
  try {
    return renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(EmailOffer, {
          workspaceId,
          formId,
          userId: 'qa-user',
          owner,
        }),
      ),
    );
  } finally {
    client.clear();
  }
}
it('says a first publish turned emails on, what they carry and how to stop them', () => {
  const html = render(true, true);
  expect(html).toContain(
    'New responses are emailed to you, with the client’s answers.',
  );
  expect(html).toContain('>Turn off emails<');
  expect(html).not.toContain('type="checkbox"');
  expect(render(true, false)).toContain(
    'New responses are emailed to the workspace owner, with the client’s answers.',
  );
});
it('shows when emails are off and turns them back on in one step', () => {
  const html = render(false, true);
  expect(html).toContain('New responses are not emailed to you.');
  expect(html).toContain('>Turn on emails<');
});
function offer(embed: boolean | null) {
  const workspaceId = crypto.randomUUID();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnMount: false } },
  });
  if (embed !== null)
    client.setQueryData(['embed', 'qa-user', workspaceId], embed);
  try {
    return {
      workspaceId,
      html: renderToStaticMarkup(
        createElement(
          QueryClientProvider,
          { client },
          createElement(EmbedOffer, {
            workspaceId,
            userId: 'qa-user',
            children: createElement('textarea', { 'aria-label': 'Embed code' }),
          }),
        ),
      ),
    };
  } finally {
    client.clear();
  }
}
it('shows the embed snippet only to Pro workspaces and a one-line upgrade to Free', () => {
  expect(offer(true).html).toBe(
    '<textarea aria-label="Embed code"></textarea>',
  );
  const free = offer(false);
  expect(free.html).not.toContain('textarea');
  expect(free.html).toBe(
    `<p class="embed-upsell">Embed this form on your website with Snapform Pro. <a href="/workspaces/${free.workspaceId}/billing">Upgrade</a></p>`,
  );
  // Until the plan is known, neither is offered.
  expect(offer(null).html).toBe('');
});
it('reads the embed flag from the billing API and rejects anything else', async () => {
  const workspaceId = crypto.randomUUID();
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ billing: { plan: 'pro', features: { embed: true } } }),
    )
    .mockResolvedValueOnce(Response.json({ billing: { features: {} } }));
  vi.stubGlobal('fetch', fetcher);
  try {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const read = () =>
      client.fetchQuery({
        queryKey: ['embed-read', crypto.randomUUID()],
        queryFn: () =>
          request(
            `/api/v1/workspaces/${workspaceId}/billing`,
            {},
            embedAllowed,
          ),
      });
    expect(await read()).toBe(true);
    await expect(read()).rejects.toMatchObject({ code: 'unavailable' });
    expect(fetcher.mock.calls[0][0]).toBe(
      `/api/v1/workspaces/${workspaceId}/billing`,
    );
  } finally {
    vi.unstubAllGlobals();
  }
});
it('gives a paste-ready embed snippet for the current Snapform origin', () => {
  const publicId = '11111111-1111-4111-8111-111111111111';
  expect(embedCode('https://snapform.jacked.dev', publicId)).toBe(
    `<div data-snapform="${publicId}"></div>\n<script async src="https://snapform.jacked.dev/embed.js"></script>`,
  );
  expect(embedCode('http://127.0.0.1:5173', publicId)).toContain(
    'src="http://127.0.0.1:5173/embed.js"',
  );
});

it('opens WhatsApp with a message the owner can edit, carrying the exact form link', () => {
  const link = 'https://snapform.test/f/3f9a1c2e-0b4d-4e8f-9a7b-112233445566';
  const share = new URL(whatsAppShare(link));
  expect(share.origin + share.pathname).toBe('https://wa.me/');
  expect([...share.searchParams.keys()]).toEqual(['text']);
  expect(share.searchParams.get('text')).toBe(
    'Please fill in this form: ' + link,
  );
  // Anything unusual in a link is carried as text, never as a second parameter.
  expect(
    new URL(
      whatsAppShare('https://snapform.test/f/x?a=1&text=other#top'),
    ).searchParams.get('text'),
  ).toBe(
    'Please fill in this form: https://snapform.test/f/x?a=1&text=other#top',
  );
});
it('says first, and in the title, when publishing an edit did not work', () => {
  vi.stubGlobal('window', { location: { origin: 'https://example.invalid' } });
  const client = new QueryClient();
  const panel = (failed: boolean) =>
    renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(PublicationControls, {
          publication: {
            query: { isPending: false, isError: false },
            publication: null,
            status: 'changes',
            message: failed ? 'We couldn’t confirm that request.' : '',
            failed,
            phase: { kind: 'publish', state: 'idle' },
            editable: true,
            userId: 'qa-user',
            workspaceId: crypto.randomUUID(),
            formId: crypto.randomUUID(),
            run: async () => false,
          } as never,
          issues: [],
          note: '',
          onIssue: () => {},
          emailOffer: null,
        }),
      ),
    );
  try {
    const html = panel(true);
    expect(html).toContain('>Your changes aren’t live yet.</h2>');
    expect(html).not.toContain('It’s live.');
    expect(html).toMatch(
      /<\/h2><p role="alert" class="request-error">Publishing didn’t work\. We couldn’t confirm that request\.<\/p>/,
    );
    // Without a failure the panel is as it was.
    expect(panel(false)).toContain('>It’s live.</h2>');
  } finally {
    vi.unstubAllGlobals();
    client.clear();
  }
});
