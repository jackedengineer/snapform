import { createElement } from 'react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { Business } from '@snapform/contracts/business';
import { businessKey } from './api';
import { BusinessPage } from './BusinessPage';
vi.mock('../auth/AccountLayout', () => ({
  useAccountUser: () => ({ id: 'user', email: 'owner@example.invalid' }),
}));
vi.mock('../today/WorkspaceNav', () => ({ WorkspaceNav: () => null }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) =>
    createElement('a', null, children),
  useBlocker: () => undefined,
}));
function render(business: Business) {
  const client = new QueryClient();
  client.setQueryData(businessKey('user', 'space'), business);
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(BusinessPage, { workspaceId: 'space' }),
    ),
  );
}
const off: Business = { canEdit: true, readsEnquiries: false, profile: null };
it('says who receives the answers before the owner turns reading on', () => {
  const page = render(off);
  expect(page).toContain('Claude isn’t reading your enquiries.');
  expect(page).toContain('Anthropic');
  expect(page).toContain('Save and turn on');
  expect(page.indexOf('Anthropic')).toBeLessThan(
    page.indexOf('Save and turn on'),
  );
});
it('lets the owner turn reading off again', () => {
  const page = render({ ...off, readsEnquiries: true });
  expect(page).toContain('Claude reads new enquiries as they arrive.');
  expect(page).toContain('Save and turn off');
});
it('shows anyone else the page without letting them change it', () => {
  const page = render({ ...off, canEdit: false });
  expect(page).toContain('Only the workspace’s owner can change this page.');
  expect(page).toContain('<fieldset disabled="">');
  expect(page).not.toContain('<button');
});
