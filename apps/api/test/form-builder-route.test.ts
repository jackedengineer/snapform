import { httpServerHandler } from 'cloudflare:node';
import express from 'express';
import { expect, it } from 'vitest';
import {
  handleFormBuilderRequest,
  type WriteForm,
} from '../src/form-builder.ts';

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
  handleFormBuilderRequest(req, res, { workspaceId: req.params.id }, settings),
);
app.listen(3101);
const serve = httpServerHandler({ port: 3101 }).fetch!;
const post = (id: string, body: unknown) => {
  const text = JSON.stringify(body);
  return serve(
    new Request(`http://local/build/${id}`, {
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
    handleFormBuilderRequest(req, res, route, { ...settings, enabled: false }),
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
