import { SELF } from 'cloudflare:test';
import express from 'express';
import { httpServerHandler } from 'cloudflare:node';
import { expect, it, vi } from 'vitest';
import { callPageSchema } from '@snapform/contracts/calls';
import type { OfferedCall } from '@snapform/database/calls';
import {
  callBody,
  handleCallSettings,
  handleClientCall,
  matchCallSettingsRoute,
  callsOn,
} from '../src/calls.ts';
import type { ClientCallCommands } from '../src/calls.ts';
import { isPrivatePath } from '../src/private-routes.ts';

const now = Date.parse('2026-12-24T00:00:00.000Z');
const callId = '7a1f8a6e-32f1-4d59-9e53-0f1f0f7bb001';
const offer: OfferedCall = {
  id: callId,
  business: 'Studio North',
  formTitle: 'Website enquiry',
  accent: '#7a1f5c',
  plan: 'pro',
  hours: {
    timeZone: 'Asia/Kolkata',
    days: Array.from({ length: 7 }, () => ({ from: 540, to: 1020 })),
    minutes: 30,
    noticeHours: 4,
    revision: 3,
  },
  busy: [
    {
      startsAt: '2026-12-25T04:00:00.000Z',
      endsAt: '2026-12-25T04:30:00.000Z',
    },
  ],
  change: 0,
  call: null,
  cancelledBy: null,
};
const free = '2026-12-25T04:30:00.000Z',
  choice = { startsAt: free, timeZone: 'Europe/London', revision: 3 },
  booked: OfferedCall = {
    ...offer,
    change: 1,
    call: {
      startsAt: free,
      endsAt: '2026-12-25T05:00:00.000Z',
      place: 'https://meet.example.com/north',
    },
  };
const token = 'k'.repeat(42) + 'A';
let current: ClientCallCommands;
const app = express();
app.use(callBody, async (req, res) => {
  await handleClientCall(req, res, current);
});
app.listen(3131);
const handler = httpServerHandler({ port: 3131 }).fetch!;
function serve(overrides: Partial<ClientCallCommands> = {}) {
  const commands = {
    now: () => now,
    read: vi.fn(async (): Promise<OfferedCall | null> => offer),
    book: vi.fn(async () => callId),
    cancel: vi.fn(async () => callId),
    sendSoon: vi.fn(),
    ...overrides,
  };
  current = commands;
  return {
    commands,
    send: (method = 'GET', body?: unknown, bearer: string | null = token) => {
      const text = body === undefined ? undefined : JSON.stringify(body);
      return handler(
        new Request('http://local/api/v1/public/call', {
          method,
          headers: {
            ...(bearer && { Authorization: `Bearer ${bearer}` }),
            ...(text && {
              'Content-Type': 'application/json',
              'Content-Length': String(text.length),
            }),
          },
          body: text,
        }) as Parameters<typeof handler>[0],
        {} as never,
        {} as never,
      );
    },
  };
}
const code = async (response: Response) => [
  response.status,
  (await response.json<{ error: { code: string } }>()).error.code,
];

it('shows open times and never why another one is missing', async () => {
  const { send, commands } = serve();
  const response = await send(),
    text = await response.text(),
    page = callPageSchema.parse(JSON.parse(text));
  expect(response.status).toBe(200);
  expect(page).toMatchObject({
    business: 'Studio North',
    formTitle: 'Website enquiry',
    accent: '#7a1f5c',
    badge: false,
    minutes: 30,
    revision: 3,
    call: null,
    canChange: true,
  });
  expect(page.times).toContain(free);
  expect(page.times).not.toContain('2026-12-25T04:00:00.000Z');
  for (const secret of ['busy', 'Asia/Kolkata', 'noticeHours', token])
    expect(text).not.toContain(secret);
  // The command gets a hash, never the link's own secret.
  expect(commands.read).toHaveBeenCalledWith(
    expect.stringMatching(/^[0-9a-f]{64}$/),
  );
});
it('says the same thing for a missing, malformed or finished link', async () => {
  const { send, commands } = serve({ read: vi.fn(async () => null) });
  for (const bearer of [null, 'short', `${token}A`, 'k'.repeat(42) + 'b'])
    expect(await code(await send('GET', undefined, bearer))).toEqual([
      404,
      'CALL_NOT_FOUND',
    ]);
  expect(commands.read).not.toHaveBeenCalled();
  expect(await code(await send())).toEqual([404, 'CALL_NOT_FOUND']);
  expect(await code(await send('PUT', choice))).toEqual([
    404,
    'CALL_NOT_FOUND',
  ]);
});
it('books an open time and sends the emails', async () => {
  const read = vi
    .fn<ClientCallCommands['read']>()
    .mockResolvedValueOnce(offer)
    .mockResolvedValue(booked);
  const { send, commands } = serve({ read });
  const page = callPageSchema.parse(await (await send('PUT', choice)).json());
  expect(page.call).toMatchObject({ id: callId, change: 1, ...booked.call });
  expect(page.call?.calendar).toContain('SUMMARY:Call with Studio North');
  expect(page.times).not.toContain(free);
  expect(commands.book).toHaveBeenCalledWith(expect.any(String), choice);
  expect(commands.sendSoon).toHaveBeenCalledWith(callId);
});
it('answers a repeated press without booking again', async () => {
  const { send, commands } = serve({ read: vi.fn(async () => booked) });
  expect((await send('PUT', choice)).status).toBe(200);
  expect(commands.book).not.toHaveBeenCalled();
  expect(commands.sendSoon).not.toHaveBeenCalled();
});
it('refuses a time that is not open, whoever asks for it', async () => {
  const { send, commands } = serve();
  for (const startsAt of [
    '2026-12-25T04:00:00.000Z', // someone else's
    '2026-12-25T04:40:00.000Z', // between two times
    '2026-12-24T02:30:00.000Z', // too soon
    '2026-12-25T20:30:00.000Z', // at night
    '2027-03-01T04:30:00.000Z', // too far away
    '2020-01-01T04:30:00.000Z', // over
  ])
    expect(await code(await send('PUT', { ...choice, startsAt }))).toEqual([
      409,
      'TIME_TAKEN',
    ]);
  expect(await code(await send('PUT', { ...choice, revision: 2 }))).toEqual([
    409,
    'TIME_TAKEN',
  ]);
  for (const bad of [
    {},
    { ...choice, startsAt: 'noon' },
    { ...choice, timeZone: 'Mars/Base' },
    { ...choice, place: 'https://evil.example' },
  ])
    expect(await code(await send('PUT', bad))).toEqual([
      422,
      'INVALID_CALL_REQUEST',
    ]);
  expect(commands.book).not.toHaveBeenCalled();
});
it('passes on what the database decided', async () => {
  for (const [name, status] of [
    ['TIME_TAKEN', 409],
    ['CALL_STARTED', 409],
    ['TOO_MANY_CHANGES', 409],
    ['CALL_NOT_FOUND', 404],
  ] as const) {
    const { send, commands } = serve({
      book: vi.fn(async () => {
        throw Error(name);
      }),
    });
    expect(await code(await send('PUT', choice))).toEqual([status, name]);
    expect(commands.sendSoon).not.toHaveBeenCalled();
  }
});
it('cancels, and allows only its own three methods', async () => {
  const { send, commands } = serve();
  expect((await send('DELETE')).status).toBe(200);
  expect(commands.cancel).toHaveBeenCalledOnce();
  expect(commands.sendSoon).toHaveBeenCalledWith(callId);
  const wrong = await send('POST', choice);
  expect(wrong.status).toBe(405);
  expect(wrong.headers.get('Allow')).toBe('GET, PUT, DELETE');
});
it('stops offering changes once the call has started', async () => {
  const { send } = serve({
    now: () => Date.parse(free),
    read: vi.fn(async () => booked),
  });
  const page = callPageSchema.parse(await (await send()).json());
  expect(page).toMatchObject({ canChange: false, times: [] });
});
it('stops offering changes after ten', async () => {
  const { send } = serve({
    read: vi.fn(async () => ({ ...booked, change: 10 })),
  });
  const page = callPageSchema.parse(await (await send()).json());
  expect(page.canChange).toBe(false);
  expect(page.times).toEqual([]);
});
it('is off unless switched on with a whole key', async () => {
  const key = btoa('k'.repeat(32));
  expect(callsOn({ CALL_TIMES: 'on', WEBHOOK_ENCRYPTION_KEY: key })).toBe(true);
  expect(callsOn({ CALL_TIMES: 'on' })).toBe(false);
  expect(callsOn({ CALL_TIMES: 'on', WEBHOOK_ENCRYPTION_KEY: 'x' })).toBe(
    false,
  );
  expect(callsOn({ WEBHOOK_ENCRYPTION_KEY: key })).toBe(false);
});

const settings = `/api/v1/workspaces/${callId}/calls`;
const hours = {
  timeZone: 'Asia/Kolkata',
  days: Array.from({ length: 7 }, () => ({ from: 540, to: 1020 })),
  minutes: 30 as const,
  noticeHours: 4 as const,
  place: 'Phone',
};
it('keeps the owner’s settings behind sign-in', async () => {
  expect(isPrivatePath(settings)).toBe(true);
  expect(matchCallSettingsRoute(`${settings}/more`)).toBeNull();
  for (const method of ['GET', 'PUT']) {
    const response = await SELF.fetch(
      `https://snapform.jacked.dev${settings}`,
      {
        method,
        ...(method === 'PUT' && {
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        }),
      },
    );
    expect(response.status).toBe(401);
  }
});
it('reads and saves settings, and says when the feature is off', async () => {
  const saved = { canEdit: true, hours: { ...hours, revision: 1 } },
    run = async (method: string, body: unknown, enabled = true) => {
      const result = { status: 200, body: undefined as unknown },
        res = {
          setHeader: vi.fn(),
          status(value: number) {
            result.status = value;
            return res;
          },
          json(value: unknown) {
            result.body = value;
            return res;
          },
        },
        save = vi.fn(async () => saved);
      await handleCallSettings(
        { method, body } as never,
        res as never,
        { workspaceId: callId },
        { enabled, get: vi.fn(async () => saved), save },
      );
      return { ...result, save };
    };
  expect((await run('GET', undefined)).body).toEqual(saved);
  expect((await run('PUT', hours)).save).toHaveBeenCalledWith(callId, hours);
  expect((await run('PUT', { ...hours, minutes: 7 })).status).toBe(422);
  expect((await run('POST', hours)).status).toBe(405);
  expect((await run('GET', undefined, false)).status).toBe(503);
});
