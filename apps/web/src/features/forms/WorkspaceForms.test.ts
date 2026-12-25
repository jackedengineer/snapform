import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { WorkspaceForms, updatedAgo } from './WorkspaceForms';
import { deletionKey } from '../deletion/deletion-cache';

vi.mock('../auth/AccountLayout', () => ({
  useAccountUser: () => ({ id: 'qa-user' }),
}));
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  Link: ({
    children,
    to,
    ...rest
  }: {
    children: ReactNode;
    to: string;
    params?: object;
  }) =>
    createElement('a', { 'data-to': to, ...rest, params: undefined }, children),
}));

it('describes when a form was last updated in plain relative words', () => {
  const now = Date.parse('2026-11-13T12:00:00.000Z');
  expect(updatedAgo('2026-11-13T11:59:30.000Z', now)).toBe('just now');
  expect(updatedAgo('2026-11-13T11:15:00.000Z', now)).toBe('45 minutes ago');
  expect(updatedAgo('2026-11-12T10:00:00.000Z', now)).toBe('yesterday');
  expect(updatedAgo('2026-10-30T12:00:00.000Z', now)).toBe('2 weeks ago');
  expect(updatedAgo('2025-11-13T12:00:00.000Z', now)).toBe('last year');
});
vi.mock('../workspaces/use-features', () => ({
  useFeatures: () => features.current,
}));
const features: { current?: { formBuilding: boolean } } = {};
function render(
  role: string,
  forms: object[],
  seed?: (client: QueryClient, workspaceId: string) => void,
) {
  const workspaceId = crypto.randomUUID();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnMount: false } },
  });
  client.setQueryData(['forms', 'qa-user', workspaceId, undefined], {
    workspace: { id: workspaceId, name: 'Synthetic workspace', role },
    forms,
    nextCursor: null,
  });
  seed?.(client, workspaceId);
  try {
    return renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(WorkspaceForms, { workspaceId }),
      ),
    );
  } finally {
    client.clear();
  }
}
const row = (title: string, status: string, responseCount: number) => ({
  id: crypto.randomUUID(),
  title,
  revision: 2,
  updatedAt: new Date(Date.now() - 3 * 86400000).toISOString(),
  status,
  responseCount,
});
it('shows each form as a cover in its own colour, with its first question', () => {
  features.current = { formBuilding: true };
  const html = render('viewer', [
    row('Draft only', 'draft', 0),
    {
      ...row('Collecting', 'live', 1),
      accent: '#8a3318',
      cover: { label: 'What do you need?', options: ['A brand', 'A website'] },
    },
    {
      ...row('Busy form', 'live', 1000),
      cover: { label: 'Why?', options: [] },
    },
    row('Paused', 'stopped', 12),
    row('Quiet', 'live', 0),
    row('  ', 'draft', 0),
  ]);
  for (const text of [
    '>Draft<',
    '>1 answer<',
    '>1,000+ answers<',
    '>Stopped · 12 answers<',
    '>No answers yet<',
    'background:#8a3318',
    'What do you need?',
    '>A brand<',
    '>A website<',
    '>Why?',
    'They’ll type here',
    'No questions yet',
    'Updated 3 days ago',
    'aria-label="Open Collecting"',
    'aria-label="Open Untitled form"',
    'aria-label="Stopped · 12 answers for Paused"',
    '<h1',
  ])
    expect(html).toContain(text);
  expect(html.match(/ answers?<\/a>/g)).toHaveLength(3);
  // Reading is all a viewer can do, and status sits in the count, not a chip.
  for (const text of [
    '<textarea',
    'Blank form',
    '>Live<',
    'Plan usage',
    '>Team<',
    'A head start',
    'Synthetic workspace',
  ])
    expect(html).not.toContain(text);
});
it('asks one question first, with examples and a blank form beside it', () => {
  features.current = { formBuilding: true };
  const html = render('owner', []);
  expect(html).toMatch(
    /<textarea[^>]*placeholder="What do you need to know\?"/,
  );
  for (const text of ['A new project', 'A coaching call', '>Blank form<'])
    expect(html).toContain(text);
  expect(html).not.toContain('Build it');
  expect(html.indexOf('<textarea')).toBeLessThan(html.indexOf('Blank form'));
});
it('still starts a form from an example when Vicky cannot build one', () => {
  features.current = { formBuilding: false };
  const html = render('editor', []);
  expect(html).toContain('>What do you need to know?</h1>');
  for (const text of ['A new project', 'A demo request', '>Blank form<'])
    expect(html).toContain(text);
  expect(html).not.toContain('<textarea');
});
it('says so on the forms page when the plan’s answers have run out', () => {
  features.current = { formBuilding: true };
  const billing = {
    plan: 'free',
    responsesUsed: 50,
    responsesReserved: 0,
    responseLimit: 50,
    liveForms: 1,
    liveFormLimit: 3,
    resetsAt: '2027-01-01T00:00:00.000Z',
  };
  const html = render('owner', [row('Collecting', 'live', 50)], (client, id) =>
    client.setQueryData(['billing', 'qa-user', id], billing),
  );
  expect(html).toContain('role="status"');
  expect(html).toContain('/billing');
  expect(html).not.toContain('<meter');
});
it('explains blocked creation and offers retry without opening data settings', async () => {
  const workspaceId = crypto.randomUUID();
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: Infinity,
        refetchOnMount: false,
        retryOnMount: false,
      },
    },
  });
  client.setQueryData(['forms', 'qa-user', workspaceId, undefined], {
    workspace: { id: workspaceId, name: 'Synthetic workspace', role: 'owner' },
    forms: [],
    nextCursor: null,
  });
  await expect(
    client.fetchQuery({
      queryKey: deletionKey('qa-user', workspaceId, {
        kind: 'workspace',
        targetId: workspaceId,
      }),
      queryFn: () => Promise.reject(new Error('Synthetic unavailable status')),
    }),
  ).rejects.toThrow('Synthetic unavailable status');
  try {
    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(WorkspaceForms, { workspaceId }),
      ),
    );
    expect(html).toContain('We couldn’t confirm this workspace is ready');
    expect(html).toContain('Retry workspace check');
    expect(html.indexOf('Retry workspace check')).toBeLessThan(
      html.indexOf('<details'),
    );
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Blank form/);
    expect(html).not.toContain('Synthetic unavailable status');
  } finally {
    client.clear();
  }
});
