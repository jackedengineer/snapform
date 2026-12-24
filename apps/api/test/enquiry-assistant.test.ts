import { SELF } from 'cloudflare:test';
import express, { json } from 'express';
import { httpServerHandler } from 'cloudflare:node';
import { afterEach, expect, it, vi } from 'vitest';
import type { BriefClaim } from '@snapform/database/enquiry-assistant';
import { formFixture } from '../../../packages/contracts/test/form-fixture.ts';
import {
  enquiryReader,
  handleBusinessRequest,
  matchBusinessRoute,
  prepareBrief,
  readSubmittedEnquiry,
} from '../src/enquiry-assistant.ts';
import type { ReadEnquiry } from '../src/enquiry-reader.ts';
import { isPrivatePath } from '../src/private-routes.ts';

afterEach(() => vi.restoreAllMocks());
const { definition, ids } = formFixture();
const profile = {
  version: 1 as const,
  fields: { offer: { text: 'Private card words', source: 'owner' as const } },
};
const claim: BriefClaim = {
  state: 'claimed',
  token: crypto.randomUUID(),
  definition,
  answers: {
    [ids.budget]: { state: 'value', value: 7200 },
    [ids.contact]: { state: 'value', value: 'secret@example.invalid' },
  },
  profile,
};
const output = {
  language: 'English',
  spam: false,
  summary: { text: 'Has a budget of 7200.', from: ['a1'] },
  points: [],
  replies: [{ intent: 'ask', body: 'Hi, when would you like to start?' }],
};
const reader = (value: unknown): ReadEnquiry =>
  vi.fn(async () => ({
    output: value,
    outcome: 'read' as const,
    model: 'claude-haiku-5-5',
    usage: { input: 900, output: 200 },
  }));

it('saves a checked brief and logs only its size', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {}),
    read = reader(output),
    finish = vi.fn(async () => true);
  const receipt = await prepareBrief(claim, read, finish);
  const brief = {
    spam: false,
    summary: { text: 'Has a budget of 7200.', from: [0] },
    points: [],
    replies: output.replies,
  };
  expect(receipt).toEqual({ state: 'ready', brief });
  expect(finish).toHaveBeenCalledWith(claim.token, {
    outcome: 'read',
    brief,
    model: 'claude-haiku-5-5',
    usage: { input: 900, output: 200 },
  });
  const sent = JSON.stringify(vi.mocked(read).mock.calls);
  expect(sent).toContain('Private card words');
  expect(sent).not.toContain('secret@example.invalid');
  expect(JSON.parse(String(log.mock.calls[0]![0]))).toEqual({
    event: 'ai_enquiry_brief',
    outcome: 'read',
    model: 'claude-haiku-5-5',
    usage: { input: 900, output: 200 },
    durationMs: expect.any(Number),
  });
});
it('counts an answer it can’t trust, and a failure, as an attempt', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {}),
    finish = vi.fn(async () => true);
  const invented = { ...output, summary: { text: 'Has 9000.', from: ['a1'] } };
  expect(await prepareBrief(claim, reader(invented), finish)).toEqual({
    state: 'none',
  });
  const broken: ReadEnquiry = async () => {
    throw Error('Provider said: 7200');
  };
  expect(await prepareBrief(claim, broken, finish)).toEqual({ state: 'none' });
  expect(finish.mock.calls.map((call: unknown[]) => call[1])).toMatchObject([
    { outcome: 'rejected', brief: null, usage: { input: 900, output: 200 } },
    { outcome: 'failed', brief: null, usage: null },
  ]);
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/7200|9000|Provider said/);
});
it('makes no call when there is nothing to claim', async () => {
  const read = reader(output),
    finish = vi.fn();
  for (const state of ['none', 'reading'] as const)
    expect(await prepareBrief({ state }, read, finish)).toEqual({ state });
  expect(read).not.toHaveBeenCalled();
  expect(finish).not.toHaveBeenCalled();
});
it('stays off without both the setting and a key, and never touches the database', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  for (const settings of [
    {},
    { AI_ENQUIRY_ASSISTANT: 'on' },
    { AI_ENQUIRY_ASSISTANT: 'off', ANTHROPIC_API_KEY: 'set' },
  ]) {
    expect(enquiryReader(settings)).toBeNull();
    await readSubmittedEnquiry(
      { ...settings, DATABASE_URL: 'not a database' },
      crypto.randomUUID(),
      crypto.randomUUID(),
      'a'.repeat(64),
    );
  }
  expect(error).not.toHaveBeenCalled();
  // Switched on but broken: the client's submission must not notice.
  await readSubmittedEnquiry(
    { DATABASE_URL: 'not a database' },
    crypto.randomUUID(),
    crypto.randomUUID(),
    'a'.repeat(64),
    reader(output),
  );
  expect(error.mock.calls).toEqual([
    ['{"event":"ai_enquiry_brief_unavailable"}'],
  ]);
});

const workspace = crypto.randomUUID(),
  path = `/api/v1/workspaces/${workspace}/business`;
let commands: Parameters<typeof handleBusinessRequest>[3];
const app = express();
app.use(json(), async (req, res) => {
  await handleBusinessRequest(req, res, { workspaceId: workspace }, commands);
});
app.listen(3103);
const handler = httpServerHandler({ port: 3103 }).fetch!;
const call = (method: string, body?: unknown) => {
  const text = body === undefined ? undefined : JSON.stringify(body);
  return handler(
    new Request(`http://local${path}`, {
      method,
      ...(text && {
        body: text,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': String(new TextEncoder().encode(text).length),
        },
      }),
    }) as Parameters<typeof handler>[0],
    {} as never,
    {} as never,
  );
};
it('reads and saves the business page, for signed-in people only', async () => {
  expect(matchBusinessRoute(path)).toEqual({ workspaceId: workspace });
  expect(matchBusinessRoute(`${path}/more`)).toBeNull();
  expect(isPrivatePath(path)).toBe(true);
  expect((await SELF.fetch(`https://snapform.jacked.dev${path}`)).status).toBe(
    401,
  );
  const saved = { canEdit: true, readsEnquiries: true, profile };
  const get = vi.fn(async () => saved),
    save = vi.fn(async () => saved);
  commands = { enabled: true, get, save };
  expect(await (await call('GET')).json()).toEqual(saved);
  const input = { readsEnquiries: true, profile };
  expect((await call('PUT', input)).status).toBe(200);
  expect(save).toHaveBeenCalledWith(workspace, input);
  for (const body of [
    {},
    { ...input, profile: { version: 1, fields: {} } },
    { ...input, updatedBy: 'someone' },
  ])
    expect((await call('PUT', body)).status).toBe(422);
  expect(save).toHaveBeenCalledTimes(1);
  expect((await call('DELETE')).headers.get('Allow')).toBe('GET, PUT');
  commands = {
    enabled: true,
    get,
    save: async () => {
      throw Error('FORBIDDEN');
    },
  };
  expect((await call('PUT', input)).status).toBe(403);
  commands = { enabled: false, get, save };
  expect((await call('GET')).status).toBe(503);
});
