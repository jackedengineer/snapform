import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { CancelChoices } from './BillingPage';

const none = () => {};
const buttons = (confirming: boolean) =>
  [
    ...renderToStaticMarkup(
      createElement(CancelChoices, {
        confirming,
        busy: false,
        onAsk: none,
        onKeep: none,
        onCancel: none,
      }),
    ).matchAll(/<button[^>]*class="([^"]*)"[^>]*>([^<]*)</g),
  ].map(([, style, label]) => ({ style, label }));

it('puts Keep Pro where Cancel Pro was, so a second press never cancels', () => {
  expect(buttons(false).map(({ label }) => label)).toEqual(['Cancel Pro…']);
  // A double-click, or Enter twice, lands on the first button both times.
  expect(buttons(true)).toEqual([
    { style: 'button primary compact-button', label: 'Keep Pro' },
    { style: 'text-button', label: 'Cancel at period end' },
  ]);
});
