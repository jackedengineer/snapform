import { createElement } from 'react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { Today } from '@snapform/contracts/enquiries';
import { TodayPage } from './TodayPage';
vi.mock('../auth/AccountLayout', () => ({
  useAccountUser: () => ({
    id: 'user',
    name: 'Ananya',
    email: 'owner@example.invalid',
  }),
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
  expect(page).toMatch(/<h1[^>]*>Asha<\/h1>/);
  expect(page).toContain('<textarea');
  // The address it goes to is always in sight.
  expect(page).toContain('Goes to asha@example.invalid.');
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
  expect(page).toMatch(
    /<h1[^>]*>Asha wants &lt;b&gt;a shop&lt;\/b&gt; by May\.<\/h1>/,
  );
  // The most important thing Vicky found sits under it.
  expect(page).toMatch(/<p[^>]*>Shops are your work\.<\/p>/);
  expect(page).toContain('Suggest a call<');
  expect(page).toContain('Fits');
  expect(page).toContain('A shop, by May');
  expect(page).toMatch(/<textarea[^>]*>Hi Asha,\s+Shall we talk\?/);
  // The sentence at the top is Vicky’s, and the page says so.
  expect(page).toContain('read by Vicky');
  // The bird is the way in to what Vicky found, and says so.
  expect(page).toMatch(
    /<button[^>]*aria-label="What Vicky found"[^>]*>.*perch\.svg#ready/,
  );
});
it('shows Vicky resting only where Vicky reads the enquiries', () => {
  const empty = { ...data, waiting: [], waitingCount: 0 };
  expect(render({ ...empty, assistant: 'on' })).toContain(
    '/vicky/perch.svg#resting',
  );
  // Asleep, her head hangs left of the usual frame; a wider one keeps the beak.
  expect(render({ ...empty, assistant: 'on' })).toMatch(
    /viewBox="10 0 380 400"[^>]*><use href="\/vicky\/perch\.svg#resting"/,
  );
  expect(render(empty)).not.toContain('/vicky/');
});
it('offers to prepare replies only to the owner who can turn it on', () => {
  const offer = 'can have a reply ready for each enquiry';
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
const others = ['Ben', 'Cara', 'Dev'].map((respondent) => ({
  ...data.waiting[0]!,
  id: respondent.toLowerCase(),
  respondent,
}));
it('shows the next two people behind the card and counts the rest', () => {
  const page = render({
    ...data,
    waiting: [...data.waiting, ...others],
    waitingCount: 9,
  });
  expect(page).toMatch(/<h1[^>]*>Asha<\/h1>/);
  expect(page).toContain('<b dir="auto">Ben</b>');
  expect(page).toContain('<b dir="auto">Cara</b>');
  // Everyone after them waits behind the one line, still a click away.
  expect(page).toMatch(/<summary[^>]*>6 more waiting<\/summary>/);
  expect(page).toMatch(/aria-label="Open Dev"/);
  expect(page).not.toContain('<b dir="auto">Dev</b></button>');
});
it('leaves marking as done in reach when there is nobody to write to', () => {
  const page = render({
    ...data,
    waiting: [{ ...data.waiting[0]!, email: null }],
  });
  expect(page).not.toContain('<textarea');
  expect(page).toContain('They didn’t leave an email address');
  expect(page).toMatch(/<button[^>]*class="button primary"[^>]*>Done</);
});
it('makes Vicky a button only when she has more to show than the headline', () => {
  const brief = { ...read.waiting[0]!.brief!, points: [] };
  const only = (summary: typeof brief.summary) =>
    render({
      ...read,
      waiting: [{ ...read.waiting[0]!, brief: { ...brief, summary } }],
    });
  expect(only({ text: 'An advert.', from: [] })).not.toContain(
    'aria-label="What Vicky found"',
  );
  // Their own words behind the headline are still worth opening.
  expect(only({ text: 'An advert.', from: [0] })).toContain(
    'aria-label="What Vicky found"',
  );
});
it('offers to clear what looks like spam, with the reply box still there', () => {
  const page = render({
    ...read,
    waiting: [
      {
        ...read.waiting[0]!,
        brief: { ...read.waiting[0]!.brief!, spam: true, replies: [] },
      },
    ],
  });
  expect(page).toMatch(/<button[^>]*class="button primary"[^>]*>Done</);
  expect(page).toMatch(/<textarea[^>]*placeholder="Write a reply"/);
  expect(page).not.toContain('Send reply');
});
it('opens the answers for someone who can only read', () => {
  expect(render(read)).toContain('aria-expanded="false"');
  const page = render({ ...read, role: 'viewer' });
  expect(page).toContain('aria-expanded="true"');
  expect(page).not.toContain('<textarea');
});
it('tucks calls, later and done into one line', () => {
  const page = render({
    ...data,
    later: [{ ...others[0]!, until: '2030-01-07T09:00:00.000Z' }],
    done: [
      { ...others[1]!, at: '2026-12-24T09:00:00.000Z', by: null, reply: null },
    ],
  });
  expect(page).toMatch(/<summary[^>]*>1 later, 1 done today<\/summary>/);
  // Under the heading Later, the time alone says when.
  expect(page).not.toContain('>Back ');
});
