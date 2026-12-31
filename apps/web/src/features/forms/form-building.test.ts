import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FormDefinition } from '@snapform/contracts/form';
import {
  BuildError,
  buildFromDescription,
  changeForm,
  serverEvents,
  oneAtATime,
} from './form-building';
import { newBlankDefinition } from './new-form';

const workspace = '6f1c5c7e-2f53-4d0b-9a59-3f0a3e5a1b11';
const definition: FormDefinition = {
  ...newBlankDefinition(),
  title: 'Plan your wedding shoot',
};
const stream = (text: string, size = 7) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      const bytes = new TextEncoder().encode(text);
      for (let at = 0; at < bytes.length; at += size)
        controller.enqueue(bytes.slice(at, at + size));
      controller.close();
    },
  });
const event = (name: string, data: unknown) =>
  `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

afterEach(() => vi.unstubAllGlobals());

describe('serverEvents', () => {
  it('reads events split anywhere across chunks', () => {
    const read = serverEvents();
    const text = event('draft', { a: '“x”\n' }) + event('done', { b: 1 });
    const found = [...text].flatMap((character) => read(character));
    expect(found).toEqual([
      { event: 'draft', data: { a: '“x”\n' } },
      { event: 'done', data: { b: 1 } },
    ]);
  });

  it('skips comments and events it cannot read', () => {
    const read = serverEvents();
    expect(read(': keep-alive\n\nevent: draft\ndata: {broken\n\n')).toEqual([]);
  });
});

describe('buildFromDescription', () => {
  it('shows each draft, then returns the finished form and notes', async () => {
    const fetch = vi.fn(
      async () =>
        new Response(
          stream(
            event('draft', { definition }) +
              event('done', {
                definition,
                notes: [{ kind: 'assumed', text: 'I assumed rupees.' }],
                skipped: 0,
              }),
          ),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        ),
    );
    vi.stubGlobal('fetch', fetch);
    const drafts: FormDefinition[] = [];
    const built = await buildFromDescription(
      workspace,
      'A wedding enquiry form',
      {
        onDraft: (draft) => drafts.push(draft),
      },
    );
    expect(drafts).toEqual([definition]);
    expect(built).toEqual({
      definition,
      notes: [{ kind: 'assumed', text: 'I assumed rupees.' }],
    });
    expect(fetch).toHaveBeenCalledWith(
      `/api/v1/workspaces/${workspace}/forms/build`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ request: 'A wedding enquiry form' }),
      }),
    );
  });

  it('turns every failure into a message that says what to do', async () => {
    const cases: [Response, BuildError['code']][] = [
      [new Response(null, { status: 401 }), 'unauthenticated'],
      [new Response(null, { status: 403 }), 'forbidden'],
      [new Response(null, { status: 429 }), 'busy'],
      [
        Response.json({ error: { code: 'AI_LIMIT_REACHED' } }, { status: 429 }),
        'limit',
      ],
      [new Response(null, { status: 503 }), 'unavailable'],
      [new Response(stream(event('error', { code: 'REFUSED' }))), 'refused'],
      [new Response(stream(event('error', { code: 'AI_FAILED' }))), 'failed'],
      [new Response(stream(event('draft', { definition }))), 'failed'],
    ];
    for (const [response, code] of cases) {
      vi.stubGlobal('fetch', async () => response);
      const failure = await buildFromDescription(
        workspace,
        'A wedding enquiry',
        {
          onDraft: () => {},
        },
      ).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(BuildError);
      expect((failure as BuildError).code).toBe(code);
      expect((failure as BuildError).message).not.toBe('');
    }
  });

  it('asks for more before sending a description that is too short', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const failure = await buildFromDescription(workspace, '  hi ', {
      onDraft: () => {},
    }).catch((error: unknown) => error);
    expect((failure as BuildError).code).toBe('too-short');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reports a stop as stopped, not as a failure', async () => {
    const stopped = new AbortController();
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      stopped.abort();
      throw init.signal?.reason ?? new DOMException('Aborted', 'AbortError');
    });
    const failure = await buildFromDescription(workspace, 'A wedding enquiry', {
      onDraft: () => {},
      signal: stopped.signal,
    }).catch((error: unknown) => error);
    expect((failure as BuildError).code).toBe('stopped');
  });
});

describe('changeForm', () => {
  const changed = { ...definition, title: 'Plan your shoot' };
  it('sends the request with the form as it stands, and returns the changed form', async () => {
    const fetch = vi.fn(
      async () =>
        new Response(
          stream(
            event('draft', { definition: changed }) +
              event('done', { definition: changed, notes: [], skipped: 0 }),
          ),
        ),
    );
    vi.stubGlobal('fetch', fetch);
    const drafts: FormDefinition[] = [];
    const result = await changeForm(workspace, ' shorter title ', definition, {
      onDraft: (draft) => drafts.push(draft),
    });
    expect(drafts).toEqual([changed]);
    expect(result).toEqual({ definition: changed, notes: [] });
    expect(fetch).toHaveBeenCalledWith(
      `/api/v1/workspaces/${workspace}/forms/change`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ request: 'shorter title', form: definition }),
      }),
    );
  });

  it('says what happened to the form, not to a description', async () => {
    const cases: [Response | null, BuildError['code'], RegExp][] = [
      [null, 'too-short', /what should change/i],
      [new Response(null, { status: 413 }), 'too-large', /too long/],
      [new Response(null, { status: 503 }), 'unavailable', /Changing a form/],
      [
        new Response(stream(event('error', { code: 'REFUSED' }))),
        'refused',
        /only change this form/,
      ],
      [
        new Response(stream(event('error', { code: 'EMPTY' }))),
        'failed',
        /form is as it was/,
      ],
    ];
    for (const [response, code, words] of cases) {
      vi.stubGlobal('fetch', async () => response);
      const failure = await changeForm(
        workspace,
        response ? 'make it shorter' : 'x',
        definition,
        { onDraft: () => {} },
      ).catch((error: unknown) => error);
      expect((failure as BuildError).code).toBe(code);
      expect((failure as BuildError).message).toMatch(words);
    }
  });
});

it('starts one build when the button is pressed twice in a hurry', async () => {
  const single = oneAtATime();
  let finish = () => {};
  const started: number[] = [];
  const job = (n: number) => () => {
    started.push(n);
    return new Promise<void>((resolve) => (finish = resolve));
  };
  const first = single(job(1));
  await single(job(2));
  expect(started).toEqual([1]);
  finish();
  await first;
  // Once the first has finished, building again works.
  void single(job(3));
  expect(started).toEqual([1, 3]);
});
it('builds again after a build that failed', async () => {
  const single = oneAtATime();
  await expect(
    single(() => Promise.reject(new Error('synthetic'))),
  ).rejects.toThrow('synthetic');
  let ran = false;
  await single(async () => void (ran = true));
  expect(ran).toBe(true);
});
