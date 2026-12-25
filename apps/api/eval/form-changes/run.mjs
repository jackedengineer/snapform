#!/usr/bin/env node
// Runs every made-up change request through a model exactly as the API does,
// applies the reply with the shared contract and grades it with grade.ts.
// Every run spends real API credit: get a yes for the run first.
//
//   node --env-file=apps/api/.dev.vars apps/api/eval/form-changes/run.mjs \
//     --model claude-sonnet-5-6 --effort low --reps 1
import Anthropic from '@anthropic-ai/sdk';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { assembleContext } from '@snapform/contracts/form-context';
import { applyOperations } from '@snapform/contracts/form-operations';
import {
  blankForm,
  formBuilderMessages,
  operationsSchema,
} from '../../src/form-builder-request.ts';
import { gradeChange } from './grade.ts';

const { values: options } = parseArgs({
  options: {
    model: { type: 'string', default: 'claude-sonnet-5-6' },
    effort: { type: 'string', default: 'low' },
    reps: { type: 'string', default: '1' },
    only: { type: 'string' },
    out: { type: 'string', default: '.claude/hillclimb/form-changes' },
  },
});
const { forms, cases } = JSON.parse(
  readFileSync(new URL('./cases.json', import.meta.url), 'utf8'),
);
const client = new Anthropic({ maxRetries: 2, timeout: 120_000 });
const started = (name) => {
  const blank = blankForm();
  const { definition, keys } = applyOperations(
    blank.definition,
    blank.keys,
    forms[name],
  );
  return { definition, keys };
};

async function run(item, rep) {
  const start = started(item.form);
  const began = performance.now();
  const message = await client.beta.messages
    .stream({
      model: options.model,
      max_tokens: 16000,
      ...formBuilderMessages({
        request: item.request,
        context: assembleContext({ request: item.request }),
        form: start,
      }),
      thinking: { type: 'adaptive' },
      output_config: {
        effort: options.effort,
        format: { type: 'json_schema', schema: operationsSchema },
      },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    })
    .finalMessage();
  const text = message.content.find((block) => block.type === 'text')?.text;
  const operations =
    message.stop_reason === 'end_turn' ? JSON.parse(text).operations : [];
  const result = applyOperations(start.definition, start.keys, operations);
  return {
    id: item.id,
    rep,
    tags: item.tags,
    stop: message.stop_reason,
    // Differs from the model asked for when the API fell back to another one.
    model: message.model,
    seconds: Math.round((performance.now() - began) / 100) / 10,
    usage: message.usage,
    operations,
    notes: result.notes,
    skipped: result.skipped,
    ...gradeChange(item.expect, start, result, operations.length),
  };
}

const jobs = cases
  .filter((item) => !options.only || options.only.split(',').includes(item.id))
  .flatMap((item) =>
    Array.from({ length: Number(options.reps) }, (_, rep) => [item, rep]),
  );
const rows = [];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let job; (job = jobs.shift());)
      rows.push(
        await run(...job).catch((error) => ({
          id: job[0].id,
          rep: job[1],
          score: 0,
          checks: {},
          failed: String(error?.message ?? error).slice(0, 200),
        })),
      );
  }),
);
rows.sort((a, b) => a.id.localeCompare(b.id) || a.rep - b.rep);
mkdirSync(options.out, { recursive: true });
const file = `${options.out}/${options.model}-${options.effort}.json`;
writeFileSync(file, JSON.stringify({ ...options, rows }, null, 2));
for (const row of rows) {
  const missed = Object.entries(row.checks)
    .filter(([, value]) => !value)
    .map(([name]) => name);
  console.log(
    `${row.score === 1 ? 'pass' : 'FAIL'}  ${row.id.padEnd(18)} ${row.failed ?? missed.join(', ')}`,
  );
}
const sum = (pick) => rows.reduce((total, row) => total + (pick(row) ?? 0), 0);
console.log(
  `\n${rows.filter((row) => row.score === 1).length}/${rows.length} passed · ` +
    `${sum((row) => row.usage?.input_tokens)} tokens in, ` +
    `${sum((row) => row.usage?.cache_read_input_tokens)} read from cache, ` +
    `${sum((row) => row.usage?.output_tokens)} out · ${file}`,
);
