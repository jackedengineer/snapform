import { describe, expect, it } from 'vitest';
import { operationReader } from '../src/form-builder-stream.ts';

const reply = JSON.stringify({
  operations: [
    {
      op: 'form',
      title: 'Plan your “big” day {soon}',
      description: 'A \\"quote\\" ]',
    },
    {
      op: 'add',
      key: 'q1',
      page: 'p1',
      type: 'single-choice',
      label: 'Budget',
      options: ['[a]', '{b}'],
    },
    { op: 'ending', ending: 'e1', title: 'Thanks' },
  ],
});

describe('operationReader', () => {
  it('hands over each operation as soon as its closing brace arrives', () => {
    const read = operationReader();
    const seen: unknown[][] = [];
    for (const character of reply) seen.push(read(character));
    const found = seen.flat();
    expect(found).toEqual(JSON.parse(reply).operations);
    const firstEnds = reply.indexOf('},{') + 1;
    expect(seen.findIndex((batch) => batch.length > 0)).toBe(firstEnds - 1);
  });

  it('reads chunks that split strings, escapes and brackets anywhere', () => {
    for (const size of [2, 3, 7, 50, reply.length]) {
      const read = operationReader();
      const found: unknown[] = [];
      for (let start = 0; start < reply.length; start += size)
        found.push(...read(reply.slice(start, start + size)));
      expect(found).toEqual(JSON.parse(reply).operations);
    }
  });

  it('passes on an object it cannot parse so the contract can count it', () => {
    const read = operationReader();
    expect(
      read('{"operations":[{"op":"form","title":"x"}, {"op":"add" "key":1}]}'),
    ).toEqual([{ op: 'form', title: 'x' }, undefined]);
  });

  it('ignores anything outside the operations list', () => {
    const read = operationReader();
    expect(read('{"operations":[]}')).toEqual([]);
    expect(read('')).toEqual([]);
  });
});
