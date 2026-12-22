import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it } from 'vitest';
import type { PublicForm } from '@snapform/contracts/public-form';
import { formFixture } from '../../../../../packages/contracts/test/form-fixture.ts';
import { useIntake } from './use-intake';

const publicId = '3f9a1c2e-0b4d-4e8f-9a7b-112233445566';
function Label({ served }: { served?: PublicForm }) {
  const intake = useIntake(publicId, served);
  return createElement(
    'p',
    null,
    `${intake.business?.name ?? 'unnamed'} / embed ${String(intake.plan?.embed)}`,
  );
}
const firstRender = (served?: PublicForm) =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(Label, { served }),
    ),
  );

it('names the business and knows the plan from the first render when the page arrived with its form', () => {
  expect(
    firstRender({
      publicId,
      versionId: '7c1d2e3f-4a5b-4c6d-8e7f-001122334455',
      definition: formFixture().definition,
      business: { name: 'Northwind Studio' },
      plan: { badge: true, embed: false },
    }),
  ).toBe('<p>Northwind Studio / embed false</p>');
});

it('stays unnamed until the form loads when the page arrived without it', () => {
  expect(firstRender()).toBe('<p>unnamed / embed undefined</p>');
});
