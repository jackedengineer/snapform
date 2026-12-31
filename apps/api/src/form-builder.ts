import Anthropic from '@anthropic-ai/sdk';
import type { Request, Response } from 'express';
import { assembleContext } from '@snapform/contracts/form-context';
import type { FormDefinition } from '@snapform/contracts/form';
import {
  buildRequestSchema,
  changeRequestSchema,
} from '@snapform/contracts/form-build';
import { applyOperations, keysFor } from '@snapform/contracts/form-operations';
import {
  blankForm,
  describeForm,
  formBuilderMessages,
  operationsSchema,
} from './form-builder-request.ts';
import { operationReader } from './form-builder-stream.ts';
import { callsOn } from './calls.ts';

/** One call to Claude: the reply's text as it streams, then how it ended. */
export type WriteForm = (
  request: ReturnType<typeof formBuilderMessages>,
  signal: AbortSignal,
) => {
  text: AsyncIterable<string>;
  final: () => Promise<{
    stopReason: string | null;
    model: string;
    usage: { input_tokens: number; output_tokens: number };
  }>;
};

// Chosen on the form-building test set (ADR-026, apps/api/eval/form-builder).
const model = 'claude-sonnet-5-6';

export function makeFormWriter(apiKey: string): WriteForm {
  const client = new Anthropic({ apiKey, maxRetries: 1, timeout: 60_000 });
  return ({ system, messages }, signal) => {
    const stream = client.beta.messages.stream(
      {
        model,
        max_tokens: 16000,
        system,
        messages,
        thinking: { type: 'adaptive' },
        output_config: {
          effort: 'low',
          format: { type: 'json_schema', schema: operationsSchema },
        },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      },
      { signal },
    );
    return {
      text: (async function* () {
        for await (const event of stream)
          if (
            event.type === 'content_block_delta' &&
            event.delta.type === 'text_delta'
          )
            yield event.delta.text;
      })(),
      final: async () => {
        const message = await stream.finalMessage();
        return {
          stopReason: message.stop_reason,
          model: message.model,
          usage: message.usage,
        };
      },
    };
  };
}

type Summary = {
  outcome: 'built' | 'failed';
  /** Set when an existing form was changed, not a new one built. */
  change?: true;
  code?: 'INCOMPLETE' | 'REFUSED' | 'EMPTY' | 'AI_FAILED';
  model?: string;
  usage?: { input_tokens: number; output_tokens: number };
  operations: number;
  skipped: number;
};

/**
 * Builds a new form from the owner's description, or changes the one it is
 * given. Each operation is checked by the shared contract as soon as it has
 * streamed in; the owner gets the draft after every one that applies, then
 * the finished form. Operations are re-applied from the starting form each
 * time with the same ids, so every draft extends the one before, and a
 * question that isn't touched keeps its identity, answers and rules.
 */
export async function buildForm({
  request,
  form,
  write,
  send,
  signal,
}: {
  request: string;
  /** The owner's current draft; leave out to build a new form. */
  form?: FormDefinition;
  write: WriteForm;
  send: (event: 'draft' | 'done' | 'error', data: unknown) => void;
  signal: AbortSignal;
}): Promise<Summary> {
  const start = form ? { definition: form, keys: keysFor(form) } : blankForm();
  const ids: string[] = [];
  const apply = (operations: unknown[]) => {
    let next = 0;
    return applyOperations(
      start.definition,
      start.keys,
      operations,
      () => (ids[next++] ??= crypto.randomUUID()),
    );
  };
  const context = assembleContext({ request });
  const operations: unknown[] = [];
  let result = apply([]);
  const fail = (code: NonNullable<Summary['code']>, extra = {}): Summary => {
    send('error', { code });
    return {
      outcome: 'failed',
      ...(form && { change: true as const }),
      code,
      operations: operations.length,
      skipped: result.skipped.length,
      ...extra,
    };
  };
  try {
    const reply = write(
      formBuilderMessages({ request, context, form: form && start }),
      signal,
    );
    const read = operationReader();
    for await (const chunk of reply.text)
      for (const operation of read(chunk)) {
        operations.push(operation);
        result = apply(operations);
        const applied = !result.skipped.some(
          (skip) => skip.index === operations.length - 1,
        );
        // Notes change nothing on screen; they arrive with the finished form.
        if (
          applied &&
          (operation as { op?: unknown } | undefined)?.op !== 'note'
        )
          send('draft', { definition: result.definition });
      }
    const ended = await reply.final();
    const seen = { model: ended.model, usage: ended.usage };
    if (ended.stopReason === 'refusal') return fail('REFUSED', seen);
    if (ended.stopReason !== 'end_turn') return fail('INCOMPLETE', seen);
    if (result.skipped.length === operations.length) return fail('EMPTY', seen);
    send('done', {
      definition: result.definition,
      notes: result.notes,
      skipped: result.skipped.length,
    });
    return {
      outcome: 'built',
      ...(form && { change: true as const }),
      ...seen,
      operations: operations.length,
      skipped: result.skipped.length,
    };
  } catch {
    return fail('AI_FAILED');
  }
}

/** What GET /api/v1/features tells the browser: which features to show. */
export function featuresBody(settings: {
  AI_FORM_BUILDING?: string;
  AI_FORM_CHANGES?: string;
  AI_ENQUIRY_ASSISTANT?: string;
  ANTHROPIC_API_KEY?: string;
  CALL_TIMES?: string;
  WEBHOOK_ENCRYPTION_KEY?: string;
}) {
  const key = !!settings.ANTHROPIC_API_KEY;
  return {
    formBuilding: key && settings.AI_FORM_BUILDING === 'on',
    formChanges: key && settings.AI_FORM_CHANGES === 'on',
    enquiryAssistant: key && settings.AI_ENQUIRY_ASSISTANT === 'on',
    callTimes: callsOn(settings),
  };
}

const routePattern =
  /^\/api\/v1\/workspaces\/([A-Fa-f0-9-]{36})\/forms\/(build|change)$/;
export function matchFormBuilderRoute(path: string) {
  const match = path.match(routePattern);
  return match
    ? { workspaceId: match[1]!.toLowerCase(), change: match[2] === 'change' }
    : null;
}
// The most of a form Claude is asked to read for one change. A form an owner
// built by hand or by describing it is a small fraction of this.
const maxFormCharacters = 20000;
const statuses = new Map([
  ['WORKSPACE_DELETION_PENDING', 409],
  ['WORKSPACE_NOT_FOUND', 404],
  ['FORBIDDEN', 403],
  ['AI_LIMIT_REACHED', 429],
]);
// How a build ended, in the usage record's words.
const outcomes = {
  REFUSED: 'refused',
  INCOMPLETE: 'incomplete',
  EMPTY: 'rejected',
  AI_FAILED: 'failed',
} as const;
export type BuildUsage = {
  outcome: 'built' | (typeof outcomes)[keyof typeof outcomes];
  model: string | null;
  usage: { input: number; output: number } | null;
};

/**
 * POST /api/v1/workspaces/:id/forms/build and …/forms/change stream
 * server-sent events: `draft` after each applied operation, then `done` or
 * one `error`. A change also carries the owner's current draft and writes
 * nothing: the browser saves the result as it saves any edit. Each is off
 * unless its own switch (AI_FORM_BUILDING, AI_FORM_CHANGES) is "on" and a
 * key is set. Nothing the owner wrote or Claude returned is logged; the log
 * line carries counts only.
 */
export async function handleFormBuilderRequest(
  req: Request,
  res: Response,
  route: { workspaceId: string; change: boolean },
  settings: {
    enabled: boolean;
    write: WriteForm | null;
    /**
     * Counts the build and returns its claim. Throws WORKSPACE_NOT_FOUND,
     * FORBIDDEN, WORKSPACE_DELETION_PENDING, or AI_LIMIT_REACHED once the
     * day's builds are used.
     */
    authorize: (workspaceId: string) => Promise<unknown>;
    /** Records what a claimed build used. */
    settle?: (token: string, result: BuildUsage) => Promise<unknown>;
  },
) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED' } });
    return;
  }
  if (!settings.enabled || !settings.write) {
    res.status(503).json({ error: { code: 'AI_UNAVAILABLE' } });
    return;
  }
  const asked = route.change
    ? changeRequestSchema.safeParse(req.body)
    : buildRequestSchema.safeParse(req.body);
  if (!asked.success) {
    res.status(422).json({ error: { code: 'INVALID_REQUEST' } });
    return;
  }
  const input: { request: string; form?: FormDefinition } = asked.data;
  if (
    input.form &&
    describeForm(input.form, keysFor(input.form)).length > maxFormCharacters
  ) {
    res.status(413).json({ error: { code: 'FORM_TOO_LARGE' } });
    return;
  }
  let claim: unknown;
  try {
    claim = await settings.authorize(route.workspaceId);
  } catch (error) {
    const status =
      error instanceof Error ? statuses.get(error.message) : undefined;
    if (!status || !(error instanceof Error)) throw error;
    res.status(status).json({ error: { code: error.message } });
    return;
  }
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.flushHeaders();
  const abort = new AbortController();
  res.on('close', () => abort.abort());
  const started = performance.now();
  const summary = await buildForm({
    ...input,
    write: settings.write,
    signal: abort.signal,
    send: (event, data) => {
      if (!res.writableEnded)
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    },
  });
  console.log(
    JSON.stringify({
      event: 'ai_form_build',
      ...summary,
      aborted: abort.signal.aborted,
      durationMs: Math.round(performance.now() - started),
    }),
  );
  if (typeof claim === 'string' && settings.settle)
    try {
      await settings.settle(claim, {
        outcome: summary.code ? outcomes[summary.code] : 'built',
        model: summary.model ?? null,
        usage: summary.usage
          ? {
              input: summary.usage.input_tokens,
              output: summary.usage.output_tokens,
            }
          : null,
      });
    } catch {
      // The build is already counted; only its token figures are lost.
      console.error(JSON.stringify({ event: 'ai_form_build_unsettled' }));
    }
  res.end();
}
