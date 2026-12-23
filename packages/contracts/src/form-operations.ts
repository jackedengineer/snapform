import { z } from './zod.ts';
import { isStorableText } from './text.ts';
import { supportedCurrencyCodes } from './currency.ts';
import type { Block, FormDefinition } from './form.ts';
import type { Condition, Rule } from './rules.ts';

/**
 * The small instructions an AI model writes, as a list of JSON objects, to
 * build or change a form (ADR-026). The model never sees real identities: it
 * refers to pages, questions and endings by short keys (p1, q3, e1) and picks
 * new q and p keys for what it adds. Everything here is untrusted input until
 * applyOperations has checked it, and the result still has to pass
 * compileDefinition before an owner sees it.
 */
const text = (max: number) =>
  z
    .string()
    .check(z.maxLength(max), z.refine(isStorableText, 'Use valid text.'));
const pageKey = z.string().check(z.regex(/^p[1-9]\d{0,2}$/));
const questionKey = z.string().check(z.regex(/^q[1-9]\d{0,2}$/));
const endingKey = z.string().check(z.regex(/^e[1-9]\d{0,2}$/));
const questionTypes = [
  'short-text',
  'long-text',
  'email',
  'number',
  'single-choice',
  'multiple-choice',
  'date',
  'acknowledgment',
  'heading',
  'help',
] as const;
const currencies = new Set<string>(supportedCurrencyCodes);
const questionFields = {
  label: z.optional(text(500)),
  description: z.optional(text(2000)),
  required: z.optional(z.boolean()),
  options: z.optional(z.array(text(500)).check(z.maxLength(20))),
  currency: z.optional(z.string().check(z.refine((c) => currencies.has(c)))),
};
const after = z.optional(z.union([questionKey, z.literal('start')]));

export const formOperationSchema = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.literal('form'),
    title: z.optional(text(120)),
    description: z.optional(text(2000)),
  }),
  z.strictObject({
    op: z.literal('add_page'),
    key: pageKey,
    title: text(120),
    after: z.optional(pageKey),
  }),
  z.strictObject({ op: z.literal('page'), page: pageKey, title: text(120) }),
  z.strictObject({ op: z.literal('remove_page'), page: pageKey }),
  z.strictObject({
    op: z.literal('add'),
    key: questionKey,
    page: pageKey,
    after,
    type: z.enum(questionTypes),
    ...questionFields,
    label: text(500),
  }),
  z.strictObject({
    op: z.literal('edit'),
    question: questionKey,
    type: z.optional(z.enum(questionTypes)),
    ...questionFields,
  }),
  z.strictObject({
    op: z.literal('move'),
    question: questionKey,
    page: z.optional(pageKey),
    after,
  }),
  z.strictObject({ op: z.literal('remove'), question: questionKey }),
  z.strictObject({
    op: z.literal('ending'),
    ending: endingKey,
    title: z.optional(text(500)),
    description: z.optional(text(2000)),
  }),
  z.strictObject({
    op: z.literal('note'),
    kind: z.enum(['left_out', 'assumed']),
    text: text(300),
  }),
]);
export type FormOperation = z.infer<typeof formOperationSchema>;
export type KeyMap = Record<string, string>;
export type SkipReason =
  | 'UNKNOWN_SHAPE'
  | 'UNKNOWN_KEY'
  | 'KEY_TAKEN'
  | 'LIMIT'
  | 'LINK'
  | 'SENSITIVE';
export type Note = { kind: 'left_out' | 'assumed'; text: string };
export type ApplyResult = {
  definition: FormDefinition;
  keys: KeyMap;
  changed: string[];
  notes: Note[];
  skipped: { index: number; reason: SkipReason }[];
  droppedRules: number;
};

export function parseOperation(
  line: string,
):
  | { ok: true; operation: FormOperation }
  | { ok: false; reason: 'EMPTY' | 'TOO_LONG' | 'NOT_JSON' | 'UNKNOWN_SHAPE' } {
  const trimmed = line.trim();
  if (!trimmed) return { ok: false, reason: 'EMPTY' };
  if (trimmed.length > 4000) return { ok: false, reason: 'TOO_LONG' };
  let value: unknown;
  try {
    value = JSON.parse(trimmed);
  } catch {
    return { ok: false, reason: 'NOT_JSON' };
  }
  const parsed = formOperationSchema.safeParse(value);
  return parsed.success
    ? { ok: true, operation: parsed.data }
    : { ok: false, reason: 'UNKNOWN_SHAPE' };
}

/** Short keys for a form, in reading order: p1, q1, q2 …, p2, q3 …, e1. */
export function keysFor(definition: FormDefinition): KeyMap {
  const keys: KeyMap = {};
  let question = 0;
  definition.pages.forEach((page, index) => {
    keys[`p${index + 1}`] = page.id;
    for (const block of page.blocks) keys[`q${++question}`] = block.id;
  });
  definition.endings.forEach((ending, index) => {
    keys[`e${index + 1}`] = ending.id;
  });
  return keys;
}

// Links are typed by the owner, never written by a model, so a generated
// form can't send a client somewhere the owner didn't choose.
const link =
  /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|in|io|co|net|org|app|dev|ai|me|xyz|link|ly|site|shop|store)\b)/i;
// Questions a form must never ask: they are how phishing forms work.
const sensitive =
  /\b(pass ?words?|pass ?codes?|otp|one[- ]time (pass)?code|verification code|cvv|cvc|card (number|details)|(credit|debit) card|bank account|account number|ifsc|routing number|sort code|iban|swift code|aadh?aar|pan (card|number)|social security|ssn|passport number|national id|tax id|(upi|atm|card|bank) pin|pin number)\b/i;

const maxOperations = 60;
const maxFields = 50;
const maxPages = 10;
const choice = (type: string) =>
  type === 'single-choice' || type === 'multiple-choice';
const isField = (block: Block) =>
  block.type !== 'heading' && block.type !== 'help';

export function applyOperations(
  input: FormDefinition,
  inputKeys: KeyMap,
  operations: readonly unknown[],
  newId: () => string = () => crypto.randomUUID(),
): ApplyResult {
  const definition = structuredClone(input);
  const keys = { ...inputKeys };
  const changed = new Set<string>();
  const notes: Note[] = [];
  const skipped: ApplyResult['skipped'] = [];
  const retyped = new Set<string>();
  const locate = (key: string) => {
    const id = keys[key];
    for (const page of definition.pages) {
      const index = page.blocks.findIndex((block) => block.id === id);
      if (index >= 0) return { page, index, block: page.blocks[index] };
    }
    return null;
  };
  const pageOf = (key: string) =>
    definition.pages.find((page) => page.id === keys[key]);
  const fieldCount = () =>
    definition.pages.flatMap((page) => page.blocks).filter(isField).length;
  const insert = (
    blocks: Block[],
    position: string | undefined,
    block: Block,
  ) => {
    if (position === 'start') return blocks.unshift(block);
    const index = position
      ? blocks.findIndex((item) => item.id === keys[position])
      : -1;
    if (index < 0) blocks.push(block);
    else blocks.splice(index + 1, 0, block);
  };
  const options = (
    labels: string[],
    previous: { id: string; label: string }[],
  ) =>
    labels.map((label) => {
      const same = previous.find(
        (option) =>
          option.label.trim().toLowerCase() === label.trim().toLowerCase(),
      );
      return { id: same?.id ?? newId(), label };
    });

  operations.forEach((raw, index) => {
    const skip = (reason: SkipReason) => skipped.push({ index, reason });
    if (index >= maxOperations) return skip('LIMIT');
    const parsed = formOperationSchema.safeParse(raw);
    if (!parsed.success) return skip('UNKNOWN_SHAPE');
    const op = parsed.data;
    const words = Object.values(op)
      .flat()
      .filter((value) => typeof value === 'string')
      .join('\n');
    if (op.op !== 'note' && link.test(words)) return skip('LINK');
    if ((op.op === 'add' || op.op === 'edit') && sensitive.test(words))
      return skip('SENSITIVE');

    switch (op.op) {
      case 'note':
        notes.push({ kind: op.kind, text: op.text });
        return;
      case 'form':
        if (op.title !== undefined) definition.title = op.title;
        if (op.description !== undefined)
          definition.description = op.description;
        return;
      case 'add_page': {
        if (keys[op.key]) return skip('KEY_TAKEN');
        if (definition.pages.length >= maxPages) return skip('LIMIT');
        const id = newId();
        const page = { id, title: op.title, blocks: [] };
        const index = op.after
          ? definition.pages.indexOf(pageOf(op.after)!)
          : -1;
        if (op.after && index < 0) return skip('UNKNOWN_KEY');
        definition.pages.splice(
          index < 0 ? definition.pages.length : index + 1,
          0,
          page,
        );
        keys[op.key] = id;
        changed.add(id);
        return;
      }
      case 'page': {
        const page = pageOf(op.page);
        if (!page) return skip('UNKNOWN_KEY');
        page.title = op.title;
        changed.add(page.id);
        return;
      }
      case 'remove_page': {
        const page = pageOf(op.page);
        if (!page) return skip('UNKNOWN_KEY');
        if (definition.pages.length === 1) return skip('LIMIT');
        definition.pages.splice(definition.pages.indexOf(page), 1);
        return;
      }
      case 'add': {
        if (keys[op.key]) return skip('KEY_TAKEN');
        const page = pageOf(op.page);
        if (!page || (op.after && op.after !== 'start' && !locate(op.after)))
          return skip('UNKNOWN_KEY');
        if (isFieldType(op.type) && fieldCount() >= maxFields)
          return skip('LIMIT');
        const block = build(op.type, newId(), op, []);
        if (!block) return skip('LIMIT');
        insert(page.blocks, op.after, block);
        keys[op.key] = block.id;
        changed.add(block.id);
        return;
      }
      case 'edit': {
        const found = locate(op.question);
        if (!found) return skip('UNKNOWN_KEY');
        const current = found.block;
        const type = op.type ?? current.type;
        if (type === 'file') return skip('UNKNOWN_SHAPE');
        const label =
          'label' in current
            ? current.label
            : 'text' in current
              ? current.text
              : '';
        const block = build(
          type,
          current.id,
          {
            label: op.label ?? label,
            description:
              op.description ??
              ('description' in current ? current.description : undefined),
            required:
              op.required ??
              ('required' in current ? current.required : undefined),
            options:
              op.options ??
              ('options' in current
                ? current.options.map((o) => o.label)
                : undefined),
            currency: op.currency,
          },
          'options' in current ? current.options : [],
          current,
        );
        if (!block) return skip('LIMIT');
        if (type !== current.type) retyped.add(current.id);
        found.page.blocks[found.index] = block;
        changed.add(block.id);
        return;
      }
      case 'move': {
        const found = locate(op.question);
        const page = op.page ? pageOf(op.page) : found?.page;
        if (
          !found ||
          !page ||
          (op.after && op.after !== 'start' && !locate(op.after))
        )
          return skip('UNKNOWN_KEY');
        found.page.blocks.splice(found.index, 1);
        insert(page.blocks, op.after, found.block);
        changed.add(found.block.id);
        return;
      }
      case 'remove': {
        const found = locate(op.question);
        if (!found) return skip('UNKNOWN_KEY');
        found.page.blocks.splice(found.index, 1);
        changed.delete(found.block.id);
        return;
      }
      case 'ending': {
        const ending = definition.endings.find(
          (item) => item.id === keys[op.ending],
        );
        if (!ending) return skip('UNKNOWN_KEY');
        if (op.title !== undefined) ending.title = op.title;
        if (op.description !== undefined) ending.description = op.description;
        changed.add(ending.id);
        return;
      }
    }
  });

  const before = definition.rules.length;
  definition.rules = definition.rules.filter((rule) =>
    resolves(rule, definition, retyped),
  );
  const alive = new Set(
    definition.pages.flatMap((page) => [
      page.id,
      ...page.blocks.map((b) => b.id),
    ]),
  );
  return {
    definition,
    keys,
    changed: [...changed].filter(
      (id) => alive.has(id) || definition.endings.some((e) => e.id === id),
    ),
    notes,
    skipped,
    droppedRules: before - definition.rules.length,
  };

  function build(
    type: (typeof questionTypes)[number],
    id: string,
    fields: {
      label: string;
      description?: string;
      required?: boolean;
      options?: string[];
      currency?: string;
    },
    previous: { id: string; label: string }[],
    current?: Block,
  ): Block | null {
    if (type === 'heading') return { id, type, text: fields.label };
    if (type === 'help')
      return { id, type, text: fields.description || fields.label };
    const common = {
      id,
      label: fields.label,
      description: fields.description ?? '',
      required: fields.required ?? true,
      aiEnabled: false,
    };
    if (choice(type)) {
      if (!fields.options?.length) return null;
      const list = options(fields.options, previous);
      return type === 'single-choice'
        ? { ...common, type, options: list }
        : {
            ...common,
            type,
            options: list,
            minSelections: 0,
            maxSelections: list.length,
          };
    }
    if (type === 'short-text' || type === 'long-text')
      return current?.type === type
        ? { ...current, ...common }
        : {
            ...common,
            type,
            minLength: 0,
            maxLength: type === 'short-text' ? 500 : 5000,
          };
    if (type === 'number') {
      const kept = current?.type === 'number' ? current : undefined;
      return {
        ...common,
        type,
        unit: fields.currency
          ? { kind: 'currency', code: fields.currency }
          : (kept?.unit ?? { kind: 'none' }),
        ...(kept?.min !== undefined ? { min: kept.min } : {}),
        ...(kept?.max !== undefined ? { max: kept.max } : {}),
      };
    }
    if (type === 'date')
      return current?.type === 'date'
        ? { ...current, ...common }
        : { ...common, type };
    return { ...common, type };
  }
}

function isFieldType(type: string) {
  return type !== 'heading' && type !== 'help';
}

// A rule survives only if everything it points at still exists and no field
// it tests changed type, so a generated change never leaves logic dangling.
function resolves(
  rule: Rule,
  definition: FormDefinition,
  retyped: Set<string>,
) {
  const pages = new Set(definition.pages.map((page) => page.id));
  const options = new Set<string>();
  const fields = new Set<string>();
  for (const page of definition.pages)
    for (const block of page.blocks) {
      if (isFieldType(block.type)) fields.add(block.id);
      if ('options' in block) for (const o of block.options) options.add(o.id);
    }
  const field = (id: string) => fields.has(id) && !retyped.has(id);
  const condition = (c: Condition): boolean => {
    if (c.op === 'and' || c.op === 'or') return c.conditions.every(condition);
    if (c.op === 'not') return condition(c.condition);
    if (!field(c.fieldId)) return false;
    if (c.op === 'contains') return options.has(c.optionId);
    if ((c.op === 'eq' || c.op === 'neq') && typeof c.value === 'string')
      return !looksLikeId(c.value) || options.has(c.value);
    return true;
  };
  const action = rule.action;
  const target =
    action.type === 'show'
      ? field(action.fieldId)
      : action.type === 'go-to'
        ? pages.has(action.fromPageId) && pages.has(action.pageId)
        : pages.has(action.fromPageId) &&
          definition.endings.some((ending) => ending.id === action.endingId);
  return target && condition(rule.condition);
}
const looksLikeId = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
