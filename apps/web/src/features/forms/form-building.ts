import {
  formDefinitionSchema,
  type FormDefinition,
} from '@snapform/contracts/form';
import { buildRequestSchema } from '@snapform/contracts/form-build';

export type BuildNote = { kind: 'left_out' | 'assumed'; text: string };
export type Built = { definition: FormDefinition; notes: BuildNote[] };

const messages = {
  'too-short': 'Tell me a little more: who you are and what you need to know.',
  'too-long': 'That’s more than I can read at once. Shorten it a little.',
  unauthenticated: 'Sign in again to continue.',
  forbidden: 'Your workspace role doesn’t allow this.',
  busy: 'That’s a lot at once. Wait a minute, then try again.',
  limit: 'That’s all I can build today. Come back tomorrow.',
  unavailable: 'Building from a description isn’t available right now.',
  refused:
    'I can only build forms. Describe what you need to know from a client.',
  failed: 'Couldn’t build it this time. Your description is still here.',
  stopped: 'Stopped. Your description is still here.',
  'too-large': 'This form is too long for me to change in one go.',
} as const;
// The same failures, said about a form that already exists.
const changes: Record<keyof typeof messages, string> = {
  ...messages,
  'too-short': 'Say what should change.',
  unavailable: 'Changing a form by asking isn’t available right now.',
  refused: 'I can only change this form. Say what to add, remove or reword.',
  failed: 'Couldn’t change it this time. Your form is as it was.',
  stopped: 'Stopped. Your form is as it was.',
};
export class BuildError extends Error {
  constructor(
    readonly code: keyof typeof messages,
    change = false,
  ) {
    super((change ? changes : messages)[code]);
  }
}

/**
 * Runs one job at a time. A job offered while another is still going is
 * dropped, so two quick presses start one build, not two.
 */
export function oneAtATime() {
  let busy = false;
  return async (job: () => Promise<void>) => {
    if (busy) return;
    busy = true;
    try {
      await job();
    } finally {
      busy = false;
    }
  };
}

/** Reads `event:`/`data:` server-sent events from text chunks split anywhere. */
export function serverEvents() {
  let buffer = '';
  return (chunk: string) => {
    buffer += chunk;
    const found: { event: string; data: unknown }[] = [];
    let end: number;
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      let name = 'message',
        data = '';
      for (const line of block.split('\n'))
        if (line.startsWith('event: ')) name = line.slice(7);
        else if (line.startsWith('data: ')) data += line.slice(6);
      if (!data) continue;
      try {
        found.push({ event: name, data: JSON.parse(data) });
      } catch {
        /* An unreadable event is skipped; the build still ends with done or error. */
      }
    }
    return found;
  };
}

const definitionOf = (value: unknown) =>
  value && typeof value === 'object' && 'definition' in value
    ? formDefinitionSchema.safeParse(value.definition)
    : null;
const notesOf = (value: unknown): BuildNote[] =>
  value &&
  typeof value === 'object' &&
  'notes' in value &&
  Array.isArray(value.notes)
    ? value.notes.flatMap((note: unknown) =>
        note &&
        typeof note === 'object' &&
        'kind' in note &&
        (note.kind === 'left_out' || note.kind === 'assumed') &&
        'text' in note &&
        typeof note.text === 'string'
          ? [{ kind: note.kind, text: note.text }]
          : [],
      )
    : [];

/**
 * Asks the API to build a form from the owner's description. `onDraft` gets
 * the form after each question Claude writes; the promise settles with the
 * finished form and its notes, or a BuildError that says what to do.
 */
export const buildFromDescription = (
  workspaceId: string,
  description: string,
  options: Options,
) => ask(workspaceId, description, options);

/**
 * Asks the API to change the form in the editor. `onDraft` gets the form
 * after each change Claude makes; nothing is saved by the API, so a failure
 * or a stop leaves the owner's form for the caller to put back.
 */
export const changeForm = (
  workspaceId: string,
  request: string,
  form: FormDefinition,
  options: Options,
) => ask(workspaceId, request, options, form);

type Options = {
  onDraft: (definition: FormDefinition) => void;
  signal?: AbortSignal;
};
async function ask(
  workspaceId: string,
  words: string,
  options: Options,
  form?: FormDefinition,
): Promise<Built> {
  const fail = (code: BuildError['code']) => new BuildError(code, !!form);
  const input = buildRequestSchema.safeParse({ request: words.trim() });
  if (!input.success)
    throw fail(words.trim().length < 3 ? 'too-short' : 'too-long');
  try {
    const response = await fetch(
      `/api/v1/workspaces/${workspaceId}/forms/${form ? 'change' : 'build'}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form ? { ...input.data, form } : input.data),
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal: options.signal
          ? AbortSignal.any([options.signal, AbortSignal.timeout(90000)])
          : AbortSignal.timeout(90000),
      },
    );
    if (response.status === 401) throw fail('unauthenticated');
    if (response.status === 403 || response.status === 404)
      throw fail('forbidden');
    if (response.status === 413) throw fail('too-large');
    if (response.status === 429) {
      const body: unknown = await response.json().catch(() => null);
      throw fail(
        JSON.stringify(body).includes('AI_LIMIT_REACHED') ? 'limit' : 'busy',
      );
    }
    if (response.status === 503) throw fail('unavailable');
    if (!response.ok || !response.body) throw fail('failed');
    const read = serverEvents();
    const decoder = new TextDecoder();
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      for (const { event, data } of read(
        decoder.decode(value, { stream: true }),
      )) {
        if (event === 'error')
          throw fail(
            data &&
              typeof data === 'object' &&
              'code' in data &&
              data.code === 'REFUSED'
              ? 'refused'
              : 'failed',
          );
        const parsed = definitionOf(data);
        if (!parsed?.success) continue;
        if (event === 'draft') options.onDraft(parsed.data);
        if (event === 'done')
          return { definition: parsed.data, notes: notesOf(data) };
      }
    }
    throw fail('failed');
  } catch (error) {
    if (options.signal?.aborted) throw fail('stopped');
    if (error instanceof BuildError) throw error;
    throw fail('failed');
  }
}
