import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { newBlock } from './new-form';
import { newStarterDefinition } from './starters';
import type { PreviewPlace } from './preview-state';

const loaded = vi.hoisted(() => ({ styles: false }));
vi.mock('./preview.css', () => {
  loaded.styles = true;
  return {};
});
const { PreviewForm } = await import('./DraftPreview');

const definition = newStarterDefinition('agency');
const show = (place?: PreviewPlace, business = 'Synthetic Studio') =>
  renderToStaticMarkup(
    createElement(PreviewForm, { definition, business, place }),
  );

it('brings its own styles to every screen that opens it', () => {
  expect(loaded.styles).toBe(true);
});
it('opens on the welcome screen clients see, under the business name', () => {
  const markup = show();
  expect(markup).toContain('class="intake-shell"');
  expect(markup).toContain('class="intake-business">Synthetic Studio<');
  expect(markup).toContain(definition.title);
  expect(markup).toContain('Your answers go to Synthetic Studio.');
  expect(markup).toContain('>Start<');
  expect(markup).toContain('Powered by Snapform');
});
it('shows a question exactly as the live form does', () => {
  const markup = show({ screen: 'question', stepId: '' });
  expect(markup).toContain('intake-card-question');
  expect(markup).toContain('role="progressbar"');
  expect(markup).toContain('1 of 9');
  expect(markup).toContain('class="intake-key" aria-hidden="true">A<');
});
it('ends on the owner’s own thank-you message', () => {
  expect(show({ screen: 'review' })).toContain('Review your answers');
  const ending = definition.endings.find(
    (item) => item.id === definition.defaultEndingId,
  )!;
  expect(show({ screen: 'receipt' })).toContain(ending.title);
});
it('leaves the page’s own landmarks alone and offers nothing to clear', () => {
  for (const screen of ['welcome', 'receipt'] as const) {
    const markup = show({ screen });
    expect(markup).not.toContain('<main');
    expect(markup).not.toContain('id="main"');
    expect(markup).not.toContain('Clear saved answers');
  }
});
it('previews an untitled form and names anything else still missing', () => {
  const page = definition.pages[0];
  const render = (blocks: typeof page.blocks) =>
    renderToStaticMarkup(
      createElement(PreviewForm, {
        definition: {
          ...definition,
          title: ' ',
          rules: [],
          pages: [{ ...page, blocks }],
        },
      }),
    );
  // With nothing else to show, the one blank question is named.
  expect(render([newBlock('email')])).toContain('Write question 1.');
  // A blank question among finished ones is left out, and the rest shows.
  const partly = render([...page.blocks, newBlock('email')]);
  expect(partly).toContain('>Start<');
  expect(partly).not.toContain('Almost ready to preview');
  expect(render([])).toContain('Add at least one answer field.');
  const untitled = render(page.blocks);
  expect(untitled).toContain('Untitled form');
  expect(untitled).toContain('>Start<');
});
