import type { FormDefinition } from '@snapform/contracts/form';

// The same content always reads the same here, whatever order its fields
// arrived in: the API hands a form back with its fields in its own order.
const text = (value: unknown) =>
  JSON.stringify(value, (_, part: unknown) =>
    part && typeof part === 'object' && !Array.isArray(part)
      ? Object.fromEntries(
          Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : part,
  );
const count = (verb: string, n: number, noun = 'question') =>
  n ? `${verb} ${n} ${noun}${n > 1 ? 's' : ''}` : '';

/**
 * What a change did, as the line the owner reads, and the questions to mark
 * in the row: the ones added or changed, in reading order.
 */
export function whatChanged(before: FormDefinition, after: FormDefinition) {
  const was = new Map(
    before.pages.flatMap((page) =>
      page.blocks.map((block) => [block.id, text(block)]),
    ),
  );
  const now = after.pages.flatMap((page) => page.blocks);
  const added = now.filter((block) => !was.has(block.id));
  const edited = now.filter(
    (block) => (was.get(block.id) ?? '') !== text(block),
  );
  const parts = [
    count('added', added.length),
    count('changed', edited.length - added.length),
    count('removed', was.size - now.length + added.length),
  ].filter(Boolean);
  const said = parts.join(', ');
  const rules = count('', before.rules.length - after.rules.length, 'rule');
  const line = said
    ? `${said[0]!.toUpperCase()}${said.slice(1)}.${rules && `${rules} that used it ${rules.endsWith('s') ? 'were' : 'was'} removed too.`}`
    : text(before) === text(after)
      ? ''
      : 'Updated the form.';
  return { text: line, ids: edited.map((block) => block.id) };
}
