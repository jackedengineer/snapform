#!/usr/bin/env node
// Reads every case with the model under test and applies the automatic checks.
// See README.md. Every run spends a little real API credit.
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkBrief } from '@snapform/contracts/enquiry-reading';
import { assembleContext } from '@snapform/contracts/form-context';
import { enquiryRequest } from '../../src/enquiry-assistant-request.ts';
import { makeEnquiryReader } from '../../src/enquiry-reader.ts';
import { cases } from './cases.mjs';
import { grade, guarded } from './grade.mjs';

const option = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? fallback : process.argv[at + 1];
};
const model = option('model', 'claude-haiku-5-5'),
  effort = option('effort', 'low'),
  reps = Number(option('reps', '1')),
  only = option('only', ''),
  out = option('out', '.claude/hillclimb/enquiry-assistant');
const key = process.env.ANTHROPIC_API_KEY;
if (!key) throw Error('ANTHROPIC_API_KEY is required.');
const read = makeEnquiryReader(key, effort, model);
// US dollars per million tokens, ignoring the cache discount.
const [inPrice, outPrice] = { 'claude-haiku-5-5': [0.1, 0.5] }[model] ?? [
  2, 10,
];

async function run(test) {
  const card = assembleContext({
    request: '',
    profile: test.card && {
      version: 1,
      fields: Object.fromEntries(
        Object.entries(test.card).map(([field, text]) => [
          field,
          { text, source: 'owner' },
        ]),
      ),
    },
  }).business;
  const rows = test.rows.map(([question, answer], index) => ({
    id: `a${index + 1}`,
    question,
    answer,
  }));
  const source = { rows, card, title: test.title };
  const started = Date.now();
  try {
    const result = await read(enquiryRequest(source));
    const brief = checkBrief(result.output, source);
    return {
      id: test.id,
      seconds: (Date.now() - started) / 1000,
      ...result,
      brief,
      guarded: guarded(result, brief),
      problems: grade(test, result, brief),
    };
  } catch (error) {
    return { id: test.id, problems: [`call failed: ${error.name}`] };
  }
}
const queue = Array.from({ length: reps }, () =>
  cases.filter(
    ({ id, set }) =>
      !only || only.split(',').some((name) => name === id || name === set),
  ),
).flat();
const results = [];
await Promise.all(
  Array.from({ length: 8 }, async () => {
    for (let test; (test = queue.shift());) results.push(await run(test));
  }),
);
results.sort((a, b) => a.id.localeCompare(b.id));
mkdirSync(out, { recursive: true });
writeFileSync(
  `${out}/${model}-${effort}.json`,
  JSON.stringify(results, null, 1),
);
const seconds = results.flatMap((r) => r.seconds ?? []).sort((a, b) => a - b);
const cost = results.reduce(
  (sum, { usage }) =>
    sum +
    ((usage?.input ?? 0) * inPrice + (usage?.output ?? 0) * outPrice) / 1e6,
  0,
);
for (const { id, problems } of results)
  if (problems.length) console.log(`${id}: ${problems.join('; ')}`);
console.log(
  `${results.filter(({ problems }) => !problems.length).length}/${results.length} clean, ${results.reduce((sum, r) => sum + (r.guarded ?? 0), 0)} lines removed by our checks, median ${seconds[seconds.length >> 1]?.toFixed(1)}s, slowest ${seconds.at(-1)?.toFixed(1)}s, $${cost.toFixed(4)}`,
);
