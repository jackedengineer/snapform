import { describe, expect, it } from 'vitest';
import { compileDefinition } from '@snapform/contracts/compile';
import { assembleContext } from '@snapform/contracts/form-context';
import {
  applyOperations,
  formOperationSchema,
  keysFor,
} from '@snapform/contracts/form-operations';
import { formBuilderInstructions } from '../src/form-builder-prompt.ts';
import {
  blankForm,
  describeForm,
  formBuilderMessages,
  operationsSchema,
} from '../src/form-builder-request.ts';

const examplePart = formBuilderInstructions.slice(
  formBuilderInstructions.indexOf('{"operations":['),
);

describe('the worked example in the instructions', () => {
  it('builds a form that passes every check from a blank draft', () => {
    const { operations } = JSON.parse(examplePart) as {
      operations: unknown[];
    };
    const blank = blankForm();
    const result = applyOperations(blank.definition, blank.keys, operations);
    expect(result.skipped).toEqual([]);
    expect(result.definition.pages.map((page) => page.blocks.length)).toEqual([
      5, 4,
    ]);
    expect(compileDefinition(result.definition).ok).toBe(true);
  });

  it('only uses fields the reply schema allows', () => {
    const { operations } = JSON.parse(examplePart) as {
      operations: { op: string }[];
    };
    const variants = operationsSchema.properties.operations.items.anyOf;
    for (const operation of operations) {
      expect(formOperationSchema.safeParse(operation).success).toBe(true);
      const variant = variants.find(
        (candidate) => candidate.properties.op.const === operation.op,
      );
      expect(variant).toBeDefined();
      for (const field of Object.keys(operation))
        expect(Object.keys(variant!.properties)).toContain(field);
      for (const field of variant!.required)
        expect(Object.keys(operation)).toContain(field);
    }
  });
});

describe('operationsSchema', () => {
  it('has one variant per operation the contract accepts, with no extras', () => {
    const variants = operationsSchema.properties.operations.items.anyOf;
    expect(variants.map((variant) => variant.properties.op.const)).toEqual([
      'form',
      'add_page',
      'page',
      'remove_page',
      'add',
      'edit',
      'move',
      'remove',
      'ending',
      'note',
    ]);
    for (const variant of variants)
      expect(variant.additionalProperties).toBe(false);
  });
});

describe('describeForm', () => {
  it('lists every page, question and ending under its key', () => {
    const blank = blankForm();
    const built = applyOperations(blank.definition, blank.keys, [
      { op: 'form', title: 'Start a project', description: 'Two minutes.' },
      { op: 'page', page: 'p1', title: 'Your project' },
      {
        op: 'add',
        key: 'q1',
        page: 'p1',
        type: 'single-choice',
        label: 'What’s your budget?',
        description: 'A range is fine.',
        options: ['Under ₹50,000', 'Not sure yet'],
      },
      {
        op: 'add',
        key: 'q2',
        page: 'p1',
        type: 'number',
        label: 'Exact budget?',
        currency: 'INR',
        required: false,
      },
      {
        op: 'add',
        key: 'q3',
        page: 'p1',
        type: 'help',
        label: 'Read this',
        description: 'Takes two minutes.',
      },
      {
        op: 'ending',
        ending: 'e1',
        title: 'Thanks',
        description: 'We’ll be in touch.',
      },
    ]);
    expect(describeForm(built.definition, keysFor(built.definition))).toBe(
      [
        'Title: "Start a project"',
        'Description: "Two minutes."',
        'p1 page "Your project"',
        '  q1 single-choice: "What’s your budget?"; help "A range is fine."; options "Under ₹50,000" | "Not sure yet"',
        '  q2 number, optional: "Exact budget?"; currency INR',
        '  q3 help: "Takes two minutes."',
        'e1 ending "Thanks": "We’ll be in touch."',
      ].join('\n'),
    );
  });
});

describe('formBuilderMessages', () => {
  it('builds a new form from the instructions and the request alone', () => {
    const { system, messages } = formBuilderMessages({
      request: 'enquiry form for my bakery',
      context: assembleContext({ request: 'enquiry form for my bakery' }),
    });
    expect(system).toEqual([
      {
        type: 'text',
        text: formBuilderInstructions,
        cache_control: { type: 'ephemeral' },
      },
    ]);
    expect(messages).toEqual([
      {
        role: 'user',
        content: '<request>\nenquiry form for my bakery\n</request>',
      },
    ]);
  });

  it('caches the business card and sends questions, history and the form', () => {
    const blank = blankForm();
    const { system, messages } = formBuilderMessages({
      request: 'make the budget optional',
      context: assembleContext({
        request: 'make the budget optional',
        profile: {
          version: 1,
          fields: { offer: { text: 'Custom cakes in Pune', source: 'owner' } },
        },
        ownQuestions: [
          { label: 'What’s your budget?', publishedAt: '2026-12-01' },
        ],
        recent: ['add a delivery date'],
      }),
      form: blank,
    });
    expect(system[1]).toEqual({
      type: 'text',
      text: '<business>\nWhat we do: Custom cakes in Pune\n</business>',
      cache_control: { type: 'ephemeral' },
    });
    expect(messages[0].content).toBe(
      [
        '<own_questions>\nWhat’s your budget?\n</own_questions>',
        '<recent>\nadd a delivery date\n</recent>',
        `<form>\n${describeForm(blank.definition, blank.keys)}\n</form>`,
        '<request>\nmake the budget optional\n</request>',
      ].join('\n\n'),
    );
  });
});
