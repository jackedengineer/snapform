import type Anthropic from '@anthropic-ai/sdk';
import { supportedCurrencyCodes } from '@snapform/contracts/currency';
import type { AssembledContext } from '@snapform/contracts/form-context';
import type { FormDefinition } from '@snapform/contracts/form';
import { keysFor, type KeyMap } from '@snapform/contracts/form-operations';
import { formBuilderInstructions } from './form-builder-prompt.ts';

/**
 * The reply format for every form-building call: a list of operations, held
 * to this JSON schema by structured outputs so a small model cannot emit a
 * malformed one. Each kind of question has its own `add` entry, so a choice
 * question can't arrive without options and only a number carries a
 * currency. Length and key-format limits are not expressible here; the
 * shared contract checks them when each operation is applied.
 */
const text = { type: 'string' } as const;
const strings = { type: 'array', items: text } as const;
const choiceTypes = ['single-choice', 'multiple-choice'] as const;
const plainTypes = [
  'short-text',
  'long-text',
  'email',
  'date',
  'acknowledgment',
  'heading',
  'help',
] as const;
const currency = { type: 'string', enum: supportedCurrencyCodes } as const;
const asked = {
  label: text,
  description: text,
  required: { type: 'boolean' },
} as const;
const placed = { key: text, page: text, after: text } as const;
const operation = (
  op: string,
  properties: Record<string, unknown>,
  required: string[],
) => ({
  type: 'object',
  properties: { op: { type: 'string', const: op }, ...properties },
  required: ['op', ...required],
  additionalProperties: false,
});

export const operationsSchema = {
  type: 'object',
  properties: {
    operations: {
      type: 'array',
      items: {
        anyOf: [
          operation('form', { title: text, description: text }, []),
          operation('add_page', { key: text, title: text, after: text }, [
            'key',
            'title',
          ]),
          operation('page', { page: text, title: text }, ['page', 'title']),
          operation('remove_page', { page: text }, ['page']),
          operation(
            'add',
            {
              ...placed,
              type: { type: 'string', enum: choiceTypes },
              ...asked,
              options: strings,
            },
            ['key', 'page', 'type', 'label', 'options'],
          ),
          operation(
            'add',
            {
              ...placed,
              type: { type: 'string', const: 'number' },
              ...asked,
              currency,
            },
            ['key', 'page', 'type', 'label'],
          ),
          operation(
            'add',
            { ...placed, type: { type: 'string', enum: plainTypes }, ...asked },
            ['key', 'page', 'type', 'label'],
          ),
          operation(
            'edit',
            {
              question: text,
              type: {
                type: 'string',
                enum: [...choiceTypes, 'number', ...plainTypes],
              },
              ...asked,
              options: strings,
              currency,
            },
            ['question'],
          ),
          operation('move', { question: text, page: text, after: text }, [
            'question',
          ]),
          operation('remove', { question: text }, ['question']),
          operation(
            'ending',
            { ending: text, title: text, description: text },
            ['ending'],
          ),
          operation(
            'note',
            {
              kind: { type: 'string', enum: ['left_out', 'assumed'] },
              text,
            },
            ['kind', 'text'],
          ),
        ],
      },
    },
  },
  required: ['operations'],
  additionalProperties: false,
} as const;

/** The draft a new form starts from: one empty page and a default ending. */
export function blankForm(newId: () => string = () => crypto.randomUUID()) {
  const page = newId();
  const ending = newId();
  const definition: FormDefinition = {
    contractVersion: 1,
    title: 'Untitled form',
    description: '',
    presentation: 'page',
    rules: [],
    endings: [{ id: ending, title: 'Thank you', description: '' }],
    defaultEndingId: ending,
    pages: [{ id: page, title: '', blocks: [] }],
  };
  return { definition, keys: keysFor(definition) };
}

/** The current form as the model reads it: every part under its short key. */
export function describeForm(definition: FormDefinition, keys: KeyMap) {
  const keyOf = new Map(Object.entries(keys).map(([key, id]) => [id, key]));
  const quote = (value: string) => JSON.stringify(value);
  const lines = [
    `Title: ${quote(definition.title)}`,
    `Description: ${quote(definition.description)}`,
  ];
  for (const page of definition.pages) {
    lines.push(`${keyOf.get(page.id)} page ${quote(page.title)}`);
    for (const block of page.blocks) {
      const key = keyOf.get(block.id);
      if (block.type === 'heading' || block.type === 'help') {
        lines.push(`  ${key} ${block.type}: ${quote(block.text)}`);
        continue;
      }
      const parts = [
        `  ${key} ${block.type}${block.required ? '' : ', optional'}: ${quote(block.label)}`,
      ];
      if (block.description) parts.push(`help ${quote(block.description)}`);
      if ('options' in block)
        parts.push(
          `options ${block.options.map((option) => quote(option.label)).join(' | ')}`,
        );
      if (block.type === 'number' && block.unit.kind === 'currency')
        parts.push(`currency ${block.unit.code}`);
      lines.push(parts.join('; '));
    }
  }
  for (const ending of definition.endings) {
    lines.push(
      `${keyOf.get(ending.id)} ending ${quote(ending.title)}: ${quote(ending.description)}`,
    );
  }
  return lines.join('\n');
}

export interface FormBuilderInput {
  request: string;
  context: AssembledContext;
  /** The current draft; leave out to build a new form. */
  form?: { definition: FormDefinition; keys: KeyMap };
}

/**
 * The system and message blocks for one call. The fixed instructions come
 * first and the workspace's business card second, each cached; only the
 * request part changes between calls.
 */
export function formBuilderMessages(input: FormBuilderInput): {
  system: Anthropic.TextBlockParam[];
  messages: Anthropic.MessageParam[];
} {
  const cache = { type: 'ephemeral' } as const;
  const system: Anthropic.TextBlockParam[] = [
    { type: 'text', text: formBuilderInstructions, cache_control: cache },
  ];
  if (input.context.business)
    system.push({
      type: 'text',
      text: `<business>\n${input.context.business}\n</business>`,
      cache_control: cache,
    });
  const parts: string[] = [];
  if (input.context.examples.length)
    parts.push(
      `<own_questions>\n${input.context.examples.join('\n')}\n</own_questions>`,
    );
  if (input.context.recent.length)
    parts.push(`<recent>\n${input.context.recent.join('\n')}\n</recent>`);
  if (input.form)
    parts.push(
      `<form>\n${describeForm(input.form.definition, input.form.keys)}\n</form>`,
    );
  parts.push(`<request>\n${input.request}\n</request>`);
  return {
    system,
    messages: [{ role: 'user', content: parts.join('\n\n') }],
  };
}
