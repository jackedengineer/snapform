import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { GuestEditor } from './GuestStart';
import { newGuestDraft } from './guest-draft';

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  Link: ({ children }: { children: ReactNode }) =>
    createElement('a', null, children),
}));

it('lists every message clients read beside the questions', () => {
  const draft = newGuestDraft('agency', 1);
  // A form saved before starters had one message can still hold another.
  draft.definition.endings.push({
    id: crypto.randomUUID(),
    title: 'Synthetic second message',
    description: '',
  });
  const markup = renderToStaticMarkup(
    createElement(GuestEditor, {
      draft,
      stored: true,
      onChange: () => undefined,
    }),
  );
  const outline = markup.slice(markup.indexOf('<ol'), markup.indexOf('</ol>'));
  const entries = outline.split('<li').slice(1);
  expect(entries).toHaveLength(9 + 3);
  expect(entries[0]).toContain('Intro');
  expect(entries[10]).toContain('Thank-you message');
  expect(entries[11]).toContain('Synthetic second message');
});
it('warns on the page itself, at any width, when the browser isn’t saving the form', () => {
  const page = (stored: boolean) =>
    renderToStaticMarkup(
      createElement(GuestEditor, {
        draft: newGuestDraft('agency', 1),
        stored,
        onChange: () => undefined,
      }),
    );
  // The bar's note is hidden on a phone, so the warning can't live there.
  expect(page(false)).toMatch(
    /<p role="alert" class="start-problems">Your form isn’t being saved/,
  );
  expect(page(false)).not.toContain('Saved on this device');
  expect(page(true)).toContain('Saved on this device');
  expect(page(true)).not.toContain('isn’t being saved');
});
