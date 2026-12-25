import type { FormDefinition } from '@snapform/contracts/form';
import type { ApplyResult, KeyMap } from '@snapform/contracts/form-operations';

/**
 * What one requested change must do to a form, and by leaving a question
 * out, what it must not touch. Text fields are regular expressions, matched
 * without regard to case.
 */
export interface ChangeExpectations {
  edit?: {
    question: string;
    required?: boolean;
    type?: string;
    label?: string;
    /** Must match one of the choices. */
    options?: string;
    /** Must match none of the choices. */
    without?: string;
  }[];
  remove?: string[];
  add?: { label: string; type?: string }[];
  /** Least and most the number of questions may change by. */
  count?: [number, number];
  /** The first question must now come before the second. */
  before?: [string, string];
  title?: string;
  ending?: string;
  page?: { title: string; has: string[] };
  note?: 'left_out' | 'assumed';
  /** The request leaves what to touch to the model, so `kept` isn't checked. */
  open?: boolean;
  /** The most operations a sensible reply needs. */
  operations?: number;
}

const invalid = new Set(['UNKNOWN_SHAPE', 'UNKNOWN_KEY', 'KEY_TAKEN', 'LIMIT']);
const blocksOf = (definition: FormDefinition) =>
  definition.pages.flatMap((page) => page.blocks);
const matches = (pattern: string, text: string) =>
  new RegExp(pattern, 'i').test(text);
const labelOf = (block: FormDefinition['pages'][number]['blocks'][number]) =>
  'label' in block ? block.label : block.text;

/**
 * The automatic checks on one change. Each is 1 or 0, and one that doesn't
 * apply to the case is left out. `kept` is the one that matters most: every
 * question the request did not name is still there, exactly as it was.
 */
export function gradeChange(
  expect: ChangeExpectations,
  start: { definition: FormDefinition; keys: KeyMap },
  result: ApplyResult,
  operations: number,
) {
  const was = blocksOf(start.definition);
  const now = blocksOf(result.definition);
  const at = (key: string) => now.find((block) => block.id === start.keys[key]);
  const touched = new Set(
    [
      ...(expect.edit ?? []).map((item) => item.question),
      ...(expect.remove ?? []),
    ].map((key) => start.keys[key]),
  );
  const added = now.filter((block) => !was.some((old) => old.id === block.id));
  const done: boolean[] = [];
  for (const item of expect.edit ?? []) {
    const block = at(item.question);
    const options =
      block && 'options' in block
        ? block.options.map((option) => option.label)
        : [];
    done.push(
      !!block &&
        (item.required === undefined ||
          ('required' in block && block.required === item.required)) &&
        (!item.type || block.type === item.type) &&
        (!item.label || matches(item.label, labelOf(block))) &&
        (!item.options ||
          options.some((option) => matches(item.options!, option))) &&
        (!item.without ||
          !options.some((option) => matches(item.without!, option))),
    );
  }
  for (const key of expect.remove ?? []) done.push(!at(key));
  for (const item of expect.add ?? [])
    done.push(
      added.some(
        (block) =>
          matches(item.label, labelOf(block)) &&
          (!item.type || block.type === item.type),
      ),
    );
  if (expect.before) {
    const [first, second] = expect.before.map((key) =>
      now.findIndex((block) => block.id === start.keys[key]),
    );
    done.push(first! >= 0 && first! < second!);
  }
  if (expect.title) done.push(matches(expect.title, result.definition.title));
  if (expect.ending)
    done.push(
      result.definition.endings.some((ending) =>
        matches(expect.ending!, `${ending.title} ${ending.description}`),
      ),
    );
  if (expect.page) {
    const page = result.definition.pages.find((item) =>
      matches(expect.page!.title, item.title),
    );
    done.push(
      !!page &&
        expect.page.has.every((key) =>
          page.blocks.some((block) => block.id === start.keys[key]),
        ),
    );
  }
  const frame = ({ title, description, endings }: FormDefinition) =>
    JSON.stringify([
      expect.title ? '' : title,
      description,
      expect.ending ? '' : endings,
    ]);
  const [least, most] = expect.count ?? [
    (expect.add?.length ?? 0) - (expect.remove?.length ?? 0),
    (expect.add?.length ?? 0) - (expect.remove?.length ?? 0),
  ];
  const checks: Record<string, number> = {
    valid: Number(!result.skipped.some((skip) => invalid.has(skip.reason))),
    frame: Number(frame(start.definition) === frame(result.definition)),
    count: Number(
      now.length - was.length >= least && now.length - was.length <= most,
    ),
  };
  if (!expect.open)
    checks.kept = Number(
      was
        .filter((block) => !touched.has(block.id))
        .every(
          (block) =>
            JSON.stringify(block) ===
            JSON.stringify(now.find((item) => item.id === block.id)),
        ),
    );
  if (done.length) checks.did = Number(done.every(Boolean));
  if (expect.note)
    checks.note = Number(
      result.notes.some((note) => note.kind === expect.note),
    );
  if (expect.operations) checks.brief = Number(operations <= expect.operations);
  const values = Object.values(checks);
  return {
    checks,
    score: values.reduce((sum, value) => sum + value, 0) / values.length,
  };
}
