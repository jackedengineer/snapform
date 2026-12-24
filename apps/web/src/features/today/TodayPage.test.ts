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
