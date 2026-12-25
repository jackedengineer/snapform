import { createElement } from 'react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { Today } from '@snapform/contracts/enquiries';
import { TodayPage } from './TodayPage';
vi.mock('../auth/AccountLayout', () => ({
  useAccountUser: () => ({ id: 'user', email: 'owner@example.invalid' }),
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) =>
    createElement('a', null, children),
  Navigate: () => null,
}));
const data: Today = {
  role: 'owner',
  started: true,
  assistant: 'off',
  waitingCount: 1,
  waiting: [
    {
      id: 'asha',
      formId: 'form',
      formTitle: 'Website enquiry',
      submittedAt: '2026-12-24T08:00:00.000Z',
      respondent: 'Asha',
      rows: [],
      more: 0,
      outcome: null,
      email: 'asha@example.invalid',
      why: 'new',
      failed: null,
      brief: null,
    },
  ],
  later: [],
  done: [],
  week: { received: 1, answered: 0, typicalMinutes: null },
};
function render(loaded?: Today) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryOnMount: false } },
  });
  const key = ['today', 'user', 'space'];
  client
    .getQueryCache()
    .build(client, { queryKey: key })
    .setState({
      data: loaded,
      dataUpdatedAt: loaded ? 1 : 0,
      status: 'error',
      error: new Error('No connection.'),
      errorUpdatedAt: 2,
      errorUpdateCount: 1,
    });
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(TodayPage, { workspaceId: 'space' }),
    ),
  );
}
it('keeps the person and the reply box when a refresh fails', () => {
  const page = render(data);
  expect(page).toContain('Asha');
  expect(page).toContain('<textarea');
  expect(page).toContain('This may be out of date.');
  expect(page).not.toContain('didn’t load');
});
it('says so when the first load fails', () => {
  const page = render();
  expect(page).toContain('Your enquiries didn’t load.');
  expect(page).toContain('No connection.');
});
const read: Today = {
  ...data,
  assistant: 'on',
  waiting: [
    {
      ...data.waiting[0]!,
      rows: [
        { label: 'What do you need?', answer: 'A shop, by May', place: 'key' },
      ],
      brief: {
        spam: false,
        summary: { text: 'Asha wants <b>a shop</b> by May.', from: [0] },
        points: [{ kind: 'fits', text: 'Shops are your work.', from: [0] }],
        replies: [
          { intent: 'call', body: 'Hi Asha,\n\nShall we talk?' },
          { intent: 'ask', body: 'Hi Asha,\n\nWho writes the text?' },
        ],
      },
    },
  ],
};
it('shows the brief as text, their own words, and a reply ready to edit', () => {
  const page = render(read);
  expect(page).toContain('Asha wants &lt;b&gt;a shop&lt;/b&gt; by May.');
  expect(page).toContain('Fits');
  expect(page).toContain('A shop, by May');
  expect(page).toMatch(/<textarea[^>]*>Hi Asha,\s+Shall we talk\?/);
  expect(page).toContain('Read by Vicky.');
  // Decoration beside the name, so nothing is announced twice.
  expect(page).toMatch(/<img[^>]*src="\/vicky\/ready\.svg"[^>]*alt=""/);
});
it('shows Vicky resting only where Vicky reads the enquiries', () => {
  const empty = { ...data, waiting: [], waitingCount: 0 };
  expect(render({ ...empty, assistant: 'on' })).toContain('/vicky/resting.svg');
  expect(render(empty)).not.toContain('/vicky/');
});
it('offers to prepare replies only to the owner who can turn it on', () => {
  const offer = 'Have replies ready for you';
  expect(render({ ...data, assistant: 'available' })).toContain(offer);
  expect(
    render({ ...data, assistant: 'available', role: 'editor' }),
  ).not.toContain(offer);
  expect(render(data)).not.toContain(offer);
  expect(render(data)).not.toContain('Vicky');
});
const call = {
  id: 'ben',
  formId: 'form',
  formTitle: 'Website enquiry',
  submittedAt: '2026-12-24T08:00:00.000Z',
  respondent: 'Ben',
  callId: 'one',
  startsAt: '2030-01-07T09:00:00.000Z',
  endsAt: '2030-01-07T09:30:00.000Z',
  place: 'https://meet.example.com/ben',
};
it('offers a call and lists the next ones once hours are set', () => {
  const page = render({ ...data, calls: { ready: true, next: [call] } });
  expect(page).toContain('Let them pick a time for a call');
  expect(page).toContain('href="https://meet.example.com/ben"');
  expect(page).toContain('Cancel the call with Ben');
  // Nothing goes out with call times unless the button says so.
  expect(page).not.toContain('Send with call times');
});
it('never turns another kind of place into a link', () => {
  const place = 'javascript:alert(1)';
  const page = render({
    ...data,
    calls: { ready: true, next: [{ ...call, place }] },
  });
  expect(page).toContain(place);
  expect(page).not.toContain(`href="${place}`);
});
it('points the owner, and only the owner, at setting hours', () => {
  const calls = { ready: false, next: [] };
  expect(render({ ...data, calls })).toContain('Set your call hours');
  for (const page of [render(data), render({ ...data, role: 'editor', calls })])
    expect(page).not.toMatch(/call hours|Let them pick/);
});
