import type { Block, FormDefinition } from '@snapform/contracts/form';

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
/** One question is named, so the owner knows which; more are counted. */
const say = (verb: string, blocks: Block[]) => {
  const [only] = blocks,
    label = only && 'label' in only ? only.label.trim() : '';
  return blocks.length === 1 && label && label.length <= 60
    ? `${verb} “${label}”`
    : count(verb, blocks.length);
};

/**
 * What a change did, as the line the owner reads, and the questions to mark
 * in the row: the ones added or changed, in reading order.
 */
export function whatChanged(before: FormDefinition, after: FormDefinition) {
  const old = before.pages.flatMap((page) => page.blocks),
    was = new Map(old.map((block) => [block.id, text(block)]));
  const now = after.pages.flatMap((page) => page.blocks),
    kept = new Set(now.map((block) => block.id));
  const added = now.filter((block) => !was.has(block.id));
  const edited = now.filter(
    (block) => (was.get(block.id) ?? '') !== text(block),
  );
  const parts = [
    say('added', added),
    say(
      'changed',
      edited.filter((block) => was.has(block.id)),
    ),
    say(
      'removed',
      old.filter((block) => !kept.has(block.id)),
    ),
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
