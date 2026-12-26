import { SELF } from 'cloudflare:test';
import express from 'express';
import { httpServerHandler } from 'cloudflare:node';
import { expect, it, vi } from 'vitest';
import {
  enquiryBody,
  handleEnquiryRequest,
  matchEnquiryRoute,
} from '../src/enquiries.ts';
import type { EnquiryCommands } from '../src/enquiries.ts';
import { isPrivatePath } from '../src/private-routes.ts';
const workspace = crypto.randomUUID(),
  response = crypto.randomUUID(),
  reply = crypto.randomUUID();
const base = `/api/v1/workspaces/${workspace}`;
const paths = {
  today: `${base}/today`,
  state: `${base}/enquiries/${response}`,
  brief: `${base}/enquiries/${response}/brief`,
  replies: `${base}/enquiries/${response}/replies`,
  reply: `${base}/enquiries/${response}/replies/${reply}`,
  call: `${base}/enquiries/${response}/calls/${reply}`,
};
const page = {
  role: 'owner' as const,
  started: false,
  assistant: 'off' as const,
  waitingCount: 0,
  waiting: [],
  later: [],
  done: [],
  week: { received: 0, answered: 0, typicalMinutes: null },
};
let current: EnquiryCommands;
const app = express();
app.use(enquiryBody, async (req, res) => {
  const route = matchEnquiryRoute(req.path);
  if (route) await handleEnquiryRequest(req, res, route, current);
  else res.status(404).end();
});
app.listen(3102);
const handler = httpServerHandler({ port: 3102 }).fetch!;
function serve(overrides: Partial<EnquiryCommands> = {}) {
  const commands = {
    today: vi.fn(async () => page),
    setState: vi.fn(async () => ({ state: 'done' as const })),
    reply: vi.fn(async () => ({ id: reply, status: 'pending' as const })),
    undo: vi.fn(async () => ({ undone: true })),
    sendSoon: vi.fn(),
    brief: vi.fn(async () => ({ state: 'none' as const })),
    cancelCall: vi.fn(async () => {}),
    ...overrides,
  };
  current = commands;
  return {
    commands,
    call: async (path: string, method = 'GET', body?: unknown) => {
      const text = body === undefined ? undefined : JSON.stringify(body);
      return handler(
        new Request(`http://local${path}`, {
          method,
          ...(text === undefined
            ? {}
            : {
                headers: {
                  'Content-Type': 'application/json',
                  'Content-Length': String(
                    new TextEncoder().encode(text).length,
                  ),
                },
                body: text,
              }),
        }) as Parameters<typeof handler>[0],
        {} as never,
        {} as never,
      );
    },
  };
}
const input = { id: reply, to: 'client@example.invalid', body: 'Hello' };
it('requires a signed-in person for every enquiry route', async () => {
  for (const [path, method] of [
    [paths.today, 'GET'],
    [paths.state, 'PUT'],
    [paths.replies, 'POST'],
    [paths.reply, 'DELETE'],
    [paths.call, 'DELETE'],
    [paths.brief, 'POST'],
  ]) {
    expect(isPrivatePath(path)).toBe(true);
    const result = await SELF.fetch(`https://snapform.jacked.dev${path}`, {
      method,
      ...(method === 'GET' || method === 'DELETE'
        ? {}
        : {
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
          }),
    });
    expect(result.status).toBe(401);
    expect(result.headers.get('Cache-Control')).toBe('no-store');
  }
  for (const path of [
    `${base}/enquiries`,
    `${base}/enquiries/one`,
    `${paths.today}/more`,
    `${paths.reply}/again`,
    `${paths.brief}/${reply}`,
    `${paths.call}/again`,
    `${base}/enquiries/${response}/calls`,
  ])
    expect(matchEnquiryRoute(path)).toBeNull();
});
it('reads the page for the reader’s day and rejects anything else', async () => {
  const { call, commands } = serve();
  const since = new Date().toISOString();
  const good = await call(`${paths.today}?since=${since}`);
  expect(good.status).toBe(200);
  expect(await good.json()).toEqual(page);
  expect(commands.today).toHaveBeenCalledWith(workspace, { since });
  for (const query of ['', '?since=today', `?since=${since}&role=owner`])
    expect((await call(paths.today + query)).status).toBe(422);
  // A link from the answers page names the person to keep in the list.
  const person = crypto.randomUUID();
  const asked = await call(`${paths.today}?since=${since}&person=${person}`);
  expect(asked.status).toBe(200);
  expect(commands.today).toHaveBeenLastCalledWith(workspace, { since, person });
  for (const bad of ['priya', '', `${person}&person=${person}`])
    expect(
      (await call(`${paths.today}?since=${since}&person=${bad}`)).status,
    ).toBe(422);
  const posted = await call(paths.today, 'POST', {});
  expect(posted.status).toBe(405);
  expect(posted.headers.get('Allow')).toBe('GET');
});
it('queues a reply, then asks for it to be sent', async () => {
  const { call, commands } = serve();
  const result = await call(paths.replies, 'POST', input);
  expect(result.status).toBe(202);
  expect(await result.json()).toEqual({
    reply: { id: reply, status: 'pending' },
  });
  expect(commands.reply).toHaveBeenCalledWith(workspace, response, input);
  expect(commands.sendSoon).toHaveBeenCalledWith(reply);
});
it('does not send again when the repeated reply has already left', async () => {
  const { call, commands } = serve({
    reply: async () => ({ id: reply, status: 'accepted' }),
  });
  expect((await call(paths.replies, 'POST', input)).status).toBe(202);
  expect(commands.sendSoon).not.toHaveBeenCalled();
});
it('sends nothing when the reply is refused, and says why', async () => {
  for (const [code, status, shown] of [
    ['ALREADY_ANSWERED', 409, 'ALREADY_ANSWERED'],
    ['REPLY_CONFLICT', 409, 'REPLY_CONFLICT'],
    ['RECIPIENT_UNAVAILABLE', 409, 'RECIPIENT_UNAVAILABLE'],
    ['WORKSPACE_DELETION_PENDING', 409, 'WORKSPACE_DELETION_PENDING'],
    ['REPLY_LIMIT_REACHED', 429, 'REPLY_LIMIT_REACHED'],
    ['FORBIDDEN', 403, 'FORBIDDEN'],
    ['RESPONSE_NOT_FOUND', 404, 'NOT_FOUND'],
    ['WORKSPACE_NOT_FOUND', 404, 'NOT_FOUND'],
  ] as const) {
    const { call, commands } = serve({
      reply: async () => {
        throw Error(code);
      },
    });
    const result = await call(paths.replies, 'POST', input);
    expect(result.status).toBe(status);
    expect(await result.json()).toEqual({ error: { code: shown } });
    expect(commands.sendSoon).not.toHaveBeenCalled();
  }
});
it('refuses malformed replies and states before touching the database', async () => {
  const { call, commands } = serve();
  for (const body of [
    {},
    { ...input, body: '   ' },
    { ...input, body: 'x'.repeat(5001) },
    { ...input, bcc: 'someone@example.invalid' },
    { ...input, id: 'one' },
  ])
    expect((await call(paths.replies, 'POST', body)).status).toBe(422);
  for (const body of [{}, { state: 'later' }, { state: 'answered' }])
    expect((await call(paths.state, 'PUT', body)).status).toBe(422);
  expect((await call(paths.replies, 'POST')).status).toBe(415);
  expect(commands.reply).not.toHaveBeenCalled();
  expect(commands.setState).not.toHaveBeenCalled();
  // The longest reply in a four-byte script still fits the body limit.
  const long = await call(paths.replies, 'POST', {
    ...input,
    body: '𠮷'.repeat(2500),
  });
  expect(long.status).toBe(202);
});
it('prepares a brief on request, and says when the assistant is off', async () => {
  const { call, commands } = serve();
  const asked = await call(paths.brief, 'POST');
  expect(await asked.json()).toEqual({ state: 'none' });
  expect(commands.brief).toHaveBeenCalledWith(workspace, response);
  expect((await call(paths.brief)).headers.get('Allow')).toBe('POST');
  const full = serve({
    brief: vi.fn(async () => ({ state: 'limit' as const })),
  });
  expect(await (await full.call(paths.brief, 'POST')).json()).toEqual({
    state: 'limit',
  });
  const off = await serve({ brief: null }).call(paths.brief, 'POST');
  expect(off.status).toBe(503);
  expect(await off.json()).toEqual({ error: { code: 'AI_UNAVAILABLE' } });
});
it('marks an enquiry and undoes a reply', async () => {
  const { call, commands } = serve();
  const marked = await call(paths.state, 'PUT', { state: 'done' });
  expect(marked.status).toBe(200);
  expect(await marked.json()).toEqual({ state: 'done' });
  const undone = await call(paths.reply, 'DELETE');
  expect(await undone.json()).toEqual({ undone: true });
  expect(commands.undo).toHaveBeenCalledWith(workspace, response, reply);
});
it('treats a time that has passed as invalid input', async () => {
  const { call } = serve({
    setState: async () => {
      throw Error('INVALID_TIME');
    },
  });
  const result = await call(paths.state, 'PUT', {
    state: 'later',
    until: '2020-01-01T00:00:00Z',
  });
  expect(result.status).toBe(422);
  expect(await result.json()).toEqual({ error: { code: 'INVALID_TIME' } });
});
it('cancels a call, and says when it can’t', async () => {
  const { call, commands } = serve();
  const done = await call(paths.call, 'DELETE');
  expect([done.status, await done.json()]).toEqual([200, { cancelled: true }]);
  expect(commands.cancelCall).toHaveBeenCalledWith(workspace, response, reply);
  for (const [problem, status, code] of [
    ['CALL_NOT_FOUND', 404, 'NOT_FOUND'],
    ['CALL_STARTED', 409, 'CALL_STARTED'],
    ['FORBIDDEN', 403, 'FORBIDDEN'],
  ] as const) {
    const refused = await serve({
      cancelCall: vi.fn(async () => {
        throw Error(problem);
      }),
    }).call(paths.call, 'DELETE');
    expect([refused.status, await refused.json()]).toEqual([
      status,
      { error: { code } },
    ]);
  }
  const off = await serve({ cancelCall: null }).call(paths.call, 'DELETE');
  expect(off.status).toBe(409);
});
