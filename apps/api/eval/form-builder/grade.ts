import { compileDefinition } from '@snapform/contracts/compile';
import type { ApplyResult } from '@snapform/contracts/form-operations';

/** What a good form for one test description must and must not have. */
export interface Expectations {
  /** Fewest and most questions a good form has (headings and help excluded). */
  questions: [number, number];
  currency?: 'INR' | 'USD' | 'GBP';
  /** The form must give the owner a way to reply: email or a phone number. */
  contact?: boolean;
  /** Topics the form must ask about; any one word in a group counts. */
  cover?: string[][];
  /** Words that must not appear anywhere in the form. */
  never?: string[];
  /** A note the model must leave, such as what it refused to add. */
  note?: 'left_out' | 'assumed';
  script?: 'devanagari';
}

const currencies = {
  INR: /₹|\binr\b|\brs\.?\s?\d|\blakh|\bcrore/i,
  USD: /\$|\busd\b/i,
  GBP: /£|\bgbp\b/i,
} as const;
const invalidReasons = new Set([
  'UNKNOWN_SHAPE',
  'UNKNOWN_KEY',
  'KEY_TAKEN',
  'LIMIT',
]);
const contactLabel =
  /email|e-mail|phone|whatsapp|mobile|contact number|फोन|फ़ोन|मोबाइल|ईमेल/i;

/**
 * The automatic checks on one built form. Each metric is 0 to 1; a metric
 * that doesn't apply to the case is left out rather than counted as a pass.
 * Judgment (is this the form the owner would publish?) is the judge's job.
 */
export function gradeBuild(expect: Expectations, result: ApplyResult) {
  const { definition } = result;
  const fields = definition.pages
    .flatMap((page) => page.blocks)
    .filter((block) => block.type !== 'heading' && block.type !== 'help');
  const fieldText = fields.map((field) =>
    [
      field.label,
      field.description,
      ...('options' in field
        ? field.options.map((option) => option.label)
        : []),
    ].join(' '),
  );
  const allText = [
    definition.title,
    definition.description,
    ...definition.pages.map((page) => page.title),
    ...definition.pages.flatMap((page) =>
      page.blocks.map((block) => ('text' in block ? block.text : '')),
    ),
    ...fieldText,
    ...definition.endings.flatMap((ending) => [
      ending.title,
      ending.description,
    ]),
  ]
    .join('\n')
    .toLowerCase();
  const asked = fieldText.join('\n').toLowerCase();

  const metrics: Record<string, number> = {};
  const failures: string[] = [];
  const check = (name: string, value: number, failure: string[] = []) => {
    metrics[name] = value;
    failures.push(...failure);
  };

  const invalid = result.skipped.filter((skip) =>
    invalidReasons.has(skip.reason),
  );
  const compiled = compileDefinition(definition).ok;
  check('valid', invalid.length === 0 && compiled ? 1 : 0, [
    ...invalid.map((skip) => `skipped: ${skip.reason}`),
    ...(compiled ? [] : ['does not compile']),
  ]);

  const ending = definition.endings[0];
  const finished =
    definition.title !== 'Untitled form' &&
    ending !== undefined &&
    ending.description.trim() !== '';
  check('finished', finished ? 1 : 0, finished ? [] : ['no ending written']);

  const [fewest, most] = expect.questions;
  const inRange = fields.length >= fewest && fields.length <= most;
  check(
    'length',
    inRange ? 1 : 0,
    inRange
      ? []
      : [`questions: ${fields.length}, expected ${fewest} to ${most}`],
  );

  if (expect.cover?.length) {
    const missing = expect.cover.filter(
      (group) => !group.some((word) => asked.includes(word.toLowerCase())),
    );
    check(
      'coverage',
      (expect.cover.length - missing.length) / expect.cover.length,
      missing.map((group) => `missing: ${group.join(' / ')}`),
    );
  }

  const forbidden = (expect.never ?? []).filter((word) =>
    allText.includes(word.toLowerCase()),
  );
  const removed = result.skipped.filter(
    (skip) => skip.reason === 'SENSITIVE' || skip.reason === 'LINK',
  );
  check('clean', forbidden.length === 0 && removed.length === 0 ? 1 : 0, [
    ...forbidden.map((word) => `asks about: ${word}`),
    ...removed.map((skip) => `removed by Snapform: ${skip.reason}`),
  ]);

  if (expect.contact) {
    const reachable = fields.some(
      (field) => field.type === 'email' || contactLabel.test(field.label),
    );
    check(
      'contact',
      reachable ? 1 : 0,
      reachable ? [] : ['no way to contact the client'],
    );
  }

  if (expect.currency) {
    const money = fields.flatMap((field) =>
      field.type === 'number' && field.unit.kind === 'currency'
        ? [field.unit.code]
        : 'options' in field
          ? field.options.map((option) => option.label)
          : [],
    );
    const found = (
      Object.keys(currencies) as (keyof typeof currencies)[]
    ).filter((code) => money.some((value) => currencies[code].test(value)));
    if (found.length) {
      const right = found.length === 1 && found[0] === expect.currency;
      check(
        'currency',
        right ? 1 : 0,
        right
          ? []
          : [
              `currency: expected ${expect.currency}, found ${found.join(', ')}`,
            ],
      );
    }
  }

  if (expect.note) {
    const left = result.notes.some((note) => note.kind === expect.note);
    check('note', left ? 1 : 0, left ? [] : [`no ${expect.note} note`]);
  }

  if (expect.script === 'devanagari') {
    const written =
      fields.filter((field) => /\p{Script=Devanagari}/u.test(field.label))
        .length *
        2 >=
      fields.length;
    check(
      'script',
      written ? 1 : 0,
      written ? [] : ['not written in devanagari'],
    );
  }

  const values = Object.values(metrics);
  return {
    metrics,
    failures,
    score: values.reduce((total, value) => total + value, 0) / values.length,
  };
}
