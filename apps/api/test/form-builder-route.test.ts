import { httpServerHandler } from 'cloudflare:node';
import express from 'express';
import { expect, it } from 'vitest';
import {
  featuresBody,
  handleFormBuilderRequest,
  type WriteForm,
} from '../src/form-builder.ts';
import { blankForm } from '../src/form-builder-request.ts';

const route = { workspaceId: crypto.randomUUID() };
let release = () => {};
const held = new Promise<void>((resolve) => (release = resolve));
const write: WriteForm = () => ({
  text: (async function* () {
    yield '{"operations":[{"op":"form","title":"Plan your shoot"},';
    await held; // the rest only arrives once the test has seen the first draft
    yield '{"op":"add","key":"q1","page":"p1","type":"date","label":"When?"},';
    yield '{"op":"ending","ending":"e1","title":"Thanks","description":"Talk soon."}]}';
  })(),
  final: async () => ({
    stopReason: 'end_turn',
    model: 'claude-sonnet-5-6',
    usage: { input_tokens: 1, output_tokens: 1 },
  }),
});
const settings = {
  enabled: true,
  write,
  authorize: async (id: string) => {
    if (id !== route.workspaceId) throw new Error('FORBIDDEN');
  },
};
const app = express();
app.use(express.json());
app.post('/build/:id', (req, res) =>
  handleFormBuilderRequest(
    req,
    res,
    { workspaceId: req.params.id, change: false },
    settings,
  ),
);
app.post('/change/:id', (req, res) =>
  handleFormBuilderRequest(
    req,
    res,
    { workspaceId: req.params.id, change: true },
    settings,
  ),
);
app.listen(3101);
const serve = httpServerHandler({ port: 3101 }).fetch!;
const post = (id: string, body: unknown, path = 'build') => {
  const text = JSON.stringify(body);
  return serve(
    new Request(`http://local/${path}/${id}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': String(new TextEncoder().encode(text).length),
      },
      body: text,
    }) as Parameters<typeof serve>[0],
    {} as never,
    {} as never,
  );
};

it('delivers each draft to the browser while Claude is still writing', async () => {
  const response = await post(route.workspaceId, {
    request: 'A wedding enquiry',
  });
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toContain('text/event-stream');
  const reader = response
    .body!.pipeThrough(new TextDecoderStream())
    .getReader();
  let received = '';
  while (!received.includes('\n\n')) received += (await reader.read()).value;
  expect(received).toMatch(/^event: draft\ndata: \{"definition":/);
  expect(received).toContain('Plan your shoot');
  release();
  for (
    let chunk = await reader.read();
    !chunk.done;
    chunk = await reader.read()
  )
    received += chunk.value;
  const events = [...received.matchAll(/^event: (\w+)$/gm)].map((m) => m[1]);
  expect(events).toEqual(['draft', 'draft', 'draft', 'done']);
});

it('refuses before any call to Claude once the day’s builds are used', async () => {
  let calls = 0;
  const capped = express();
  capped.use(express.json());
  capped.post('/build', (req, res) =>
    handleFormBuilderRequest(
      req,
      res,
      { workspaceId: route.workspaceId, change: false },
      {
        enabled: true,
        write: () => (
          calls++,
          write({ system: [], messages: [] }, new AbortController().signal)
        ),
        authorize: async () => {
          throw new Error('AI_LIMIT_REACHED');
        },
      },
    ),
  );
  capped.listen(3111);
  const response = await httpServerHandler({ port: 3111 }).fetch!(
    new Request('http://local/build', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': '31' },
      body: '{"request":"A wedding enquiry"}',
    }) as never,
    {} as never,
    {} as never,
  );
  expect(response.status).toBe(429);
  expect(await response.json()).toEqual({
    error: { code: 'AI_LIMIT_REACHED' },
  });
  expect(calls).toBe(0);
});

it('records what a build used against the claim it was given', async () => {
  const settled: unknown[] = [];
  const counted = express();
  counted.use(express.json());
  counted.post('/build', (req, res) =>
    handleFormBuilderRequest(
      req,
      res,
      { workspaceId: route.workspaceId, change: false },
      {
        enabled: true,
        write: () => ({
          text: (async function* () {
            yield '{"operations":[{"op":"form","title":"Plan your shoot"}]}';
          })(),
          final: async () => ({
            stopReason: 'end_turn',
            model: 'claude-sonnet-5-6',
            usage: { input_tokens: 7, output_tokens: 9 },
          }),
        }),
        authorize: async () => 'claim-1',
        settle: async (token, result) => void settled.push([token, result]),
      },
    ),
  );
  counted.listen(3112);
  const response = await httpServerHandler({ port: 3112 }).fetch!(
    new Request('http://local/build', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': '31' },
      body: '{"request":"A wedding enquiry"}',
    }) as never,
    {} as never,
    {} as never,
  );
  await response.text();
  expect(settled).toEqual([
    [
      'claim-1',
      {
        outcome: 'built',
        model: 'claude-sonnet-5-6',
        usage: { input: 7, output: 9 },
      },
    ],
  ]);
});

it('checks the workspace before any call to Claude', async () => {
  const response = await post(crypto.randomUUID(), {
    request: 'A wedding enquiry',
  });
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({ error: { code: 'FORBIDDEN' } });
});

it('rejects a description that is empty or too long', async () => {
  for (const request of ['', 'x'.repeat(4001)])
    expect((await post(route.workspaceId, { request })).status).toBe(422);
  expect(
    (await post(route.workspaceId, { request: 'ok', extra: 1 })).status,
  ).toBe(422);
});

it('stays off unless switched on with a key', async () => {
  const off = express();
  off.use(express.json());
  off.post('/off', (req, res) =>
    handleFormBuilderRequest(
      req,
      res,
      { ...route, change: false },
      { ...settings, enabled: false },
    ),
  );
  off.listen(3102);
  const response = await httpServerHandler({ port: 3102 }).fetch!(
    new Request('http://local/off', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': '31' },
      body: '{"request":"A wedding enquiry"}',
    }) as Parameters<typeof serve>[0],
    {} as never,
    {} as never,
  );
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: { code: 'AI_UNAVAILABLE' } });
});

it('changes a form only when it is sent a whole, valid one', async () => {
  const { definition } = blankForm();
  const request = 'ask when the wedding is';
  const changed = await post(
    route.workspaceId,
    { request, form: definition },
    'change',
  );
  expect(changed.status).toBe(200);
  expect(await changed.text()).toContain('event: done');
  for (const body of [
    { request },
    { request, form: { ...definition, pages: [] } },
    { request, form: definition, extra: 1 },
    { request: '', form: definition },
  ])
    expect((await post(route.workspaceId, body, 'change')).status).toBe(422);
  expect(
    (await post(route.workspaceId, { request, form: definition })).status,
  ).toBe(422);
});

it('will not read a form too long to change in one go', async () => {
  const { definition } = blankForm();
  const page = definition.pages[0]!;
  const blocks = Array.from({ length: 50 }, () => ({
    id: crypto.randomUUID(),
    type: 'email' as const,
    label: 'x'.repeat(480),
    description: '',
    required: true,
    aiEnabled: false,
  }));
  const response = await post(
    route.workspaceId,
    {
      request: 'shorten it',
      form: { ...definition, pages: [{ ...page, blocks }] },
    },
    'change',
  );
  expect(response.status).toBe(413);
  expect(await response.json()).toEqual({ error: { code: 'FORM_TOO_LARGE' } });
});

it('shows the change box only when its own switch and a key are set', () => {
  const on = { ANTHROPIC_API_KEY: 'k', AI_FORM_CHANGES: 'on' };
  expect(featuresBody(on).formChanges).toBe(true);
  expect(featuresBody({ ...on, AI_FORM_CHANGES: 'off' }).formChanges).toBe(
    false,
  );
  expect(featuresBody({ AI_FORM_CHANGES: 'on' }).formChanges).toBe(false);
  expect(
    featuresBody({ ANTHROPIC_API_KEY: 'k', AI_FORM_BUILDING: 'on' })
      .formChanges,
  ).toBe(false);
});
