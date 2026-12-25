import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { compileDefinition } from '@snapform/contracts/compile';
import type { FormDefinition } from '@snapform/contracts/form';
import {
  buildForm,
  matchFormBuilderRoute,
  type WriteForm,
} from '../src/form-builder.ts';
import { applyOperations } from '@snapform/contracts/form-operations';
import { blankForm } from '../src/form-builder-request.ts';
import { sessionCookie } from './session-cookie.ts';

const operations = [
  { op: 'form', title: 'Plan your wedding shoot', description: 'Two minutes.' },
  { op: 'page', page: 'p1', title: 'Your wedding' },
  { op: 'add', key: 'q1', page: 'p1', type: 'date', label: 'When is it?' },
  { op: 'add', key: 'q1', page: 'p1', type: 'date', label: 'Taken key' },
  { op: 'add', key: 'q2', page: 'p1', type: 'short-text', label: 'Your name' },
  { op: 'note', kind: 'assumed', text: 'I assumed rupees.' },
  {
    op: 'ending',
    ending: 'e1',
    title: 'Thank you',
    description: 'We’ll be in touch.',
  },
];
const reply = JSON.stringify({ operations });

function writer(
  text: string,
  stopReason = 'end_turn',
  chunk = 9,
): WriteForm & { seen?: { system: unknown; messages: unknown } } {
  const write: WriteForm & { seen?: { system: unknown; messages: unknown } } = (
    request,
  ) => {
    write.seen = request;
    return {
      text: (async function* () {
        for (let at = 0; at < text.length; at += chunk)
          yield text.slice(at, at + chunk);
      })(),
      final: async () => ({
        stopReason,
        model: 'claude-sonnet-5-6',
        usage: { input_tokens: 100, output_tokens: 50 },
      }),
    };
  };
  return write;
}

async function run(
  write: WriteForm,
  request = 'An enquiry form for my wedding photography',
  form?: FormDefinition,
) {
  const events: { event: string; data: unknown }[] = [];
  const summary = await buildForm({
    request,
    form,
    write,
    send: (event, data) => events.push({ event, data }),
    signal: new AbortController().signal,
  });
  return { events, summary };
}

describe('buildForm', () => {
  it('sends the draft after each operation that applies, then the finished form', async () => {
    const write = writer(reply);
    const { events, summary } = await run(write);
    const drafts = events.filter((item) => item.event === 'draft');
    expect(drafts).toHaveLength(5);
    expect(events.at(-1)?.event).toBe('done');
    const done = events.at(-1)?.data as {
      definition: FormDefinition;
      notes: { kind: string; text: string }[];
      skipped: number;
    };
    expect(done.definition.title).toBe('Plan your wedding shoot');
    expect(
      done.definition.pages[0]?.blocks.map(
        (block) => 'label' in block && block.label,
      ),
    ).toEqual(['When is it?', 'Your name']);
    expect(done.notes).toEqual([
      { kind: 'assumed', text: 'I assumed rupees.' },
    ]);
    expect(done.skipped).toBe(1);
    expect(compileDefinition(done.definition).ok).toBe(true);
    // Each draft builds on the one before; ids never change between drafts.
    const last = drafts.at(-1)?.data as { definition: FormDefinition };
    expect(last.definition).toEqual(done.definition);
    expect(summary).toMatchObject({
      outcome: 'built',
      model: 'claude-sonnet-5-6',
      operations: 7,
      skipped: 1,
      usage: { input_tokens: 100, output_tokens: 50 },
    });
    expect(JSON.stringify(write.seen)).toContain('wedding photography');
  });

  it('reports an unfinished reply instead of handing over a partial form', async () => {
    for (const [stopReason, code] of [
      ['max_tokens', 'INCOMPLETE'],
      ['refusal', 'REFUSED'],
      ['schema_enforcement_failed', 'INCOMPLETE'],
    ] as const) {
      const { events, summary } = await run(writer(reply, stopReason));
      expect(events.at(-1)).toEqual({ event: 'error', data: { code } });
      expect(events.some((item) => item.event === 'done')).toBe(false);
      expect(summary).toMatchObject({ outcome: 'failed', code });
    }
  });

  it('says so when nothing usable came back', async () => {
    const { events } = await run(
      writer(
        JSON.stringify({ operations: [{ op: 'remove', question: 'q9' }] }),
      ),
    );
    expect(events).toEqual([{ event: 'error', data: { code: 'EMPTY' } }]);
  });

  it('turns a failed call into one error event', async () => {
    const write: WriteForm = () => ({
      text: (async function* () {
        yield '{"operations":[';
        throw new Error('connection reset');
      })(),
      final: async () => {
        throw new Error('unused');
      },
    });
    const { events, summary } = await run(write);
    expect(events).toEqual([{ event: 'error', data: { code: 'AI_FAILED' } }]);
    expect(summary).toMatchObject({ outcome: 'failed', code: 'AI_FAILED' });
  });
});

describe('changing a form', () => {
  const blank = blankForm();
  const existing = applyOperations(
    blank.definition,
    blank.keys,
    operations,
  ).definition;
  const [when, name] = existing.pages[0]!.blocks;
  const change = (list: unknown[]) =>
    run(
      writer(JSON.stringify({ operations: list })),
      'make the name optional and ask how they found me',
      existing,
    );

  it('changes what was asked and keeps every other question as it was', async () => {
    const write = writer(
      JSON.stringify({
        operations: [
          { op: 'edit', question: 'q2', required: false },
          {
            op: 'add',
            key: 'q3',
            page: 'p1',
            after: 'q1',
            type: 'short-text',
            label: 'How did you find us?',
          },
        ],
      }),
    );
    const { events, summary } = await run(
      write,
      'ask how they found me',
      existing,
    );
    expect(events.map((item) => item.event)).toEqual([
      'draft',
      'draft',
      'done',
    ]);
    const { definition } = events.at(-1)!.data as {
      definition: FormDefinition;
    };
    const [first, added, last] = definition.pages[0]!.blocks;
    expect(first).toEqual(when);
    expect(added).toMatchObject({ label: 'How did you find us?' });
    expect(last).toEqual({ ...name, required: false });
    expect(definition.title).toBe(existing.title);
    expect(definition.endings).toEqual(existing.endings);
    expect(summary).toMatchObject({ outcome: 'built', change: true });
    const sent = JSON.stringify(write.seen?.messages);
    expect(sent).toContain('<form>');
    expect(sent).toContain('q2 short-text: \\"Your name\\"');
    expect(sent).toContain('<request>\\nask how they found me');
  });

  it('hands the form back untouched, with the reason, when it cannot be done', async () => {
    const { events } = await change([
      { op: 'note', kind: 'left_out', text: 'Snapform can’t take payments.' },
    ]);
    expect(events).toEqual([
      {
        event: 'done',
        data: {
          definition: existing,
          notes: [{ kind: 'left_out', text: 'Snapform can’t take payments.' }],
          skipped: 0,
        },
      },
    ]);
  });

  it('refuses to add a question Snapform never asks, even when told to', async () => {
    const { events } = await change([
      {
        op: 'add',
        key: 'q3',
        page: 'p1',
        type: 'short-text',
        label: 'Your card number',
      },
    ]);
    expect(events).toEqual([{ event: 'error', data: { code: 'EMPTY' } }]);
  });

  it('does not report a new form as a change', async () => {
    const { summary } = await run(writer(reply));
    expect(summary).not.toHaveProperty('change');
  });
});

describe('the build route', () => {
  const workspace = crypto.randomUUID();
  const url = `http://127.0.0.1:5173/api/v1/workspaces/${workspace}/forms/build`;

  it('matches only a workspace form-build path', () => {
    expect(matchFormBuilderRoute(new URL(url).pathname)).toEqual({
      workspaceId: workspace,
      change: false,
    });
    expect(
      matchFormBuilderRoute(`/api/v1/workspaces/${workspace}/forms/change`),
    ).toEqual({ workspaceId: workspace, change: true });
    expect(
      matchFormBuilderRoute(`/api/v1/workspaces/${workspace}/forms`),
    ).toBeNull();
    expect(
      matchFormBuilderRoute('/api/v1/workspaces/x/forms/build'),
    ).toBeNull();
  });

  it('refuses anyone signed out, before any work', async () => {
    const response = await SELF.fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ request: 'An enquiry form' }),
    });
    expect(response.status).toBe(401);
  });

  it('accepts only a small JSON body', async () => {
    const text = await SELF.fetch(url, {
      method: 'POST',
      headers: { Cookie: sessionCookie },
      body: 'An enquiry form',
    });
    expect(text.status).toBe(415);
    const large = await SELF.fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
      body: JSON.stringify({ request: 'x'.repeat(20000) }),
    });
    expect(large.status).toBe(413);
  });

  it('reads a whole draft on the change path, then still asks who is calling', async () => {
    const response = await SELF.fetch(url.replace(/build$/, 'change'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sessionCookie },
      body: JSON.stringify({ request: 'x'.repeat(20000) }),
    });
    expect(response.status).toBe(401);
  });
});
