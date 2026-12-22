import { afterEach, expect, it, vi } from 'vitest';
import {
  loadFailureMessage,
  readPublicForm,
  readIntakeRequest,
  startIntakeRequest,
  writeIntakeRequest,
  IntakeRequestError,
} from './api';
import { newIntakeIdentity } from './identity';
import { formFixture } from '../../../../../packages/contracts/test/form-fixture.ts';
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
// Lets a read run through its quiet retries without waiting for them.
async function settled<T>(read: Promise<T>) {
  const outcome = read.then(
    (value) => ({ value }),
    (failure: unknown) => ({ failure }),
  );
  await vi.runAllTimersAsync();
  return outcome;
}
const publicId = crypto.randomUUID(),
  identity = newIntakeIdentity();
it('uses anonymous uncached requests and keeps respondent credentials out of URLs and bodies', async () => {
  const session = {
    id: identity.id,
    publicId,
    versionId: crypto.randomUUID(),
    definition: formFixture().definition,
    revision: 1,
    answers: {},
    status: 'collecting',
    expiresAt: '2026-11-05T00:00:00.000Z',
  };
  const fetcher = vi.fn().mockResolvedValue(Response.json({ session }));
  vi.stubGlobal('fetch', fetcher);
  expect(
    await startIntakeRequest(publicId, identity, 'synthetic-challenge'),
  ).toEqual(session);
  expect(fetcher.mock.calls[0][0]).not.toContain(identity.capability);
  expect(fetcher.mock.calls[0][1]).toMatchObject({
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + identity.capability },
  });
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({
    id: identity.id,
    challengeToken: 'synthetic-challenge',
  });
});
it('sends a stable revisioned operation once and refuses an unrelated receipt', async () => {
  const input = {
    operationId: crypto.randomUUID(),
    expectedRevision: 2,
    answers: {},
  };
  const receipt = {
    operationId: input.operationId,
    revision: 3,
    currentRevision: 3,
    status: 'submitted',
  };
  const fetcher = vi.fn().mockResolvedValue(Response.json({ receipt }));
  vi.stubGlobal('fetch', fetcher);
  expect(await writeIntakeRequest(publicId, identity, input, 'submit')).toEqual(
    receipt,
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toMatch(/\/submission$/);
  fetcher.mockResolvedValue(
    Response.json({
      receipt: { ...receipt, operationId: crypto.randomUUID() },
    }),
  );
  await expect(
    writeIntakeRequest(publicId, identity, input, 'submit'),
  ).rejects.toBeInstanceOf(IntakeRequestError);
});
it('returns useful bounded failure categories without leaking raw diagnostics', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        Response.json(
          { error: { code: 'INTAKE_CONFLICT', secret: 'raw secret' } },
          { status: 409 },
        ),
      ),
  );
  await expect(
    writeIntakeRequest(
      publicId,
      identity,
      { operationId: crypto.randomUUID(), expectedRevision: 1, answers: {} },
      'save',
    ),
  ).rejects.toMatchObject({ code: 'conflict' });
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('raw secret')));
  await expect(
    writeIntakeRequest(
      publicId,
      identity,
      { operationId: crypto.randomUUID(), expectedRevision: 1, answers: {} },
      'save',
    ),
  ).rejects.toMatchObject({
    message:
      'We couldn’t confirm that request. Your answers have not been cleared.',
  });
});
it('separates a missing form, a form not accepting responses and an expired session', async () => {
  const missing = () =>
    Response.json(
      { error: { code: 'INTAKE_UNAVAILABLE' } },
      {
        status: 404,
      },
    );
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(async () => missing()),
  );
  await expect(readPublicForm(publicId)).rejects.toMatchObject({
    code: 'missing',
  });
  await expect(
    startIntakeRequest(publicId, identity, 'synthetic-challenge'),
  ).rejects.toMatchObject({ code: 'closed' });
  await expect(readIntakeRequest(publicId, identity)).rejects.toMatchObject({
    code: 'expired',
  });
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        Response.json({ error: { code: 'FORM_UNAVAILABLE' } }, { status: 503 }),
      ),
  );
  vi.useFakeTimers();
  expect(await settled(readPublicForm(publicId))).toMatchObject({
    failure: { code: 'unavailable' },
  });
});
it('repeats a failed read quietly, so a brief outage never reaches the respondent', async () => {
  vi.useFakeTimers();
  const form = {
    publicId,
    versionId: crypto.randomUUID(),
    definition: formFixture().definition,
  };
  const fetcher = vi
    .fn()
    .mockRejectedValueOnce(new Error('network'))
    .mockResolvedValueOnce(
      Response.json({ error: { code: 'FORM_UNAVAILABLE' } }, { status: 503 }),
    )
    .mockImplementation(async () => Response.json({ form }));
  vi.stubGlobal('fetch', fetcher);
  expect(await settled(readPublicForm(publicId))).toEqual({ value: form });
  expect(fetcher).toHaveBeenCalledTimes(3);
});
it('gives up on a read within the time one attempt was already allowed', async () => {
  vi.useFakeTimers();
  const started = Date.now();
  // Each attempt hangs until its own time limit, the slowest way to fail.
  const fetcher = vi
    .fn()
    .mockImplementation(
      (_path: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) =>
          init.signal.addEventListener('abort', () => reject(Error('timeout'))),
        ),
    );
  vi.stubGlobal('fetch', fetcher);
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((limit) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), limit);
    return controller.signal;
  });
  expect(await settled(readPublicForm(publicId))).toMatchObject({
    failure: { code: 'unavailable' },
  });
  expect(fetcher.mock.calls.length).toBeGreaterThan(1);
  expect(Date.now() - started).toBeLessThanOrEqual(20000);
  vi.restoreAllMocks();
});
it('never repeats a read that cannot succeed, or any write', async () => {
  vi.useFakeTimers();
  for (const status of [404, 429]) {
    const fetcher = vi
      .fn()
      .mockImplementation(async () =>
        Response.json({ error: { code: 'ANY' } }, { status }),
      );
    vi.stubGlobal('fetch', fetcher);
    expect(await settled(readPublicForm(publicId))).toHaveProperty('failure');
    expect(fetcher).toHaveBeenCalledTimes(1);
  }
  const fetcher = vi.fn().mockRejectedValue(new Error('network'));
  vi.stubGlobal('fetch', fetcher);
  const writes: (() => Promise<unknown>)[] = [
    () => startIntakeRequest(publicId, identity, 'synthetic-challenge'),
    () =>
      writeIntakeRequest(
        publicId,
        identity,
        { operationId: crypto.randomUUID(), expectedRevision: 1, answers: {} },
        'submit',
      ),
  ];
  for (const send of writes) {
    fetcher.mockClear();
    expect(await settled(send())).toHaveProperty('failure');
    expect(fetcher).toHaveBeenCalledTimes(1);
  }
});
it('tells a respondent what went wrong in words that fit what they have done', () => {
  const down = new IntakeRequestError('unavailable', 'internal wording');
  // Nothing typed yet: no talk of answers, and the blame is not on their link.
  const first = loadFailureMessage(down, false, true);
  expect(first).toBe(
    'Something went wrong on our side, not with your link. Try again in a moment.',
  );
  expect(loadFailureMessage(new Error('raw secret'), false, true)).toBe(first);
  // Saved answers are shown below this line, so it only names the cause.
  expect(loadFailureMessage(down, true, true)).toBe(
    'We couldn’t reach Snapform to open your saved response.',
  );
  expect(loadFailureMessage(down, false, false)).toBe(
    'You’re offline. Reconnect and this form will open.',
  );
  expect(loadFailureMessage(down, true, false)).toBe(
    'You’re offline, so your saved response couldn’t be opened.',
  );
  // A specific cause keeps its own wording.
  expect(
    loadFailureMessage(
      new IntakeRequestError('rate-limited', 'Too many requests.'),
      false,
      true,
    ),
  ).toBe('Too many requests.');
});
it('shows the closed state when the workspace monthly allowance is reached', async () => {
  for (const send of [
    () => startIntakeRequest(publicId, identity, 'synthetic-challenge'),
    () =>
      writeIntakeRequest(
        publicId,
        identity,
        { operationId: crypto.randomUUID(), expectedRevision: 1, answers: {} },
        'submit',
      ),
  ]) {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { error: { code: 'FORM_NOT_ACCEPTING' } },
            { status: 409 },
          ),
        ),
    );
    await expect(send()).rejects.toMatchObject({
      code: 'quota',
      message: expect.stringContaining('isn’t accepting responses right now'),
    });
  }
});
