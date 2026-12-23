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
      operations: Record<string, unknown>[];
    };
    for (const operation of operations) {
      expect(formOperationSchema.safeParse(operation).success).toBe(true);
      expect(fits(operation)).toBe(true);
    }
  });
});

type Variant = {
  properties: Record<string, { const?: string; enum?: readonly string[] }>;
  required: readonly string[];
  additionalProperties: boolean;
};
const variants = operationsSchema.properties.operations.items
  .anyOf as readonly Variant[];

/** Whether some variant of the reply format accepts this operation. */
const fits = (operation: Record<string, unknown>) =>
  variants.some(
    (variant) =>
      Object.entries(operation).every(([field, value]) => {
        const rule = variant.properties[field];
        if (!rule) return false;
        if (rule.const !== undefined) return rule.const === value;
        if (rule.enum) return rule.enum.includes(value as string);
        return true;
      }) && variant.required.every((field) => field in operation),
  );

describe('operationsSchema', () => {
  it('has a variant per operation, with a separate one per kind of question', () => {
    expect(variants.map((variant) => variant.properties.op.const)).toEqual([
      'form',
      'add_page',
      'page',
      'remove_page',
      'add',
      'add',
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

  it('cannot express a choice question without options, or a currency on text', () => {
    const base = { op: 'add', key: 'q1', page: 'p1', label: 'Budget' };
    expect(fits({ ...base, type: 'single-choice' })).toBe(false);
    expect(
      fits({ ...base, type: 'single-choice', currency: 'INR', options: ['A'] }),
    ).toBe(false);
    expect(fits({ ...base, type: 'short-text', options: ['A'] })).toBe(false);
    expect(fits({ ...base, type: 'short-text', currency: 'INR' })).toBe(false);
    expect(fits({ ...base, type: 'number', currency: 'XYZ' })).toBe(false);
    expect(fits({ ...base, type: 'number', currency: 'INR' })).toBe(true);
  });

  it('accepts only questions that Snapform can build', () => {
    const blank = blankForm();
    const minimal = variants
      .filter((variant) => variant.properties.op.const === 'add')
      .flatMap((variant) => variant.properties.type.enum ?? [])
      .map((type, index) => ({
        op: 'add',
        key: `q${index + 1}`,
        page: 'p1',
        type,
        label: 'A question',
        ...(type === 'single-choice' || type === 'multiple-choice'
          ? { options: ['Yes', 'No'] }
          : {}),
      }));
    expect(minimal.every(fits)).toBe(true);
    expect(
      applyOperations(blank.definition, blank.keys, minimal).skipped,
    ).toEqual([]);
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
