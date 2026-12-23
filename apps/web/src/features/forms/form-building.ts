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
  forbidden: 'Your workspace role doesn’t allow new forms.',
  busy: 'That’s a lot of forms at once. Wait a minute, then try again.',
  unavailable: 'Building from a description isn’t available right now.',
  refused:
    'I can only build forms. Describe what you need to know from a client.',
  failed: 'Couldn’t build it this time. Your description is still here.',
  stopped: 'Stopped. Your description is still here.',
} as const;
export class BuildError extends Error {
  constructor(readonly code: keyof typeof messages) {
    super(messages[code]);
  }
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
export async function buildFromDescription(
  workspaceId: string,
  description: string,
  options: {
    onDraft: (definition: FormDefinition) => void;
    signal?: AbortSignal;
  },
): Promise<Built> {
  const input = buildRequestSchema.safeParse({ request: description.trim() });
  if (!input.success)
    throw new BuildError(
      description.trim().length < 3 ? 'too-short' : 'too-long',
    );
  try {
    const response = await fetch(
      `/api/v1/workspaces/${workspaceId}/forms/build`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input.data),
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal: options.signal
          ? AbortSignal.any([options.signal, AbortSignal.timeout(90000)])
          : AbortSignal.timeout(90000),
      },
    );
    if (response.status === 401) throw new BuildError('unauthenticated');
    if (response.status === 403 || response.status === 404)
      throw new BuildError('forbidden');
    if (response.status === 429) throw new BuildError('busy');
    if (response.status === 503) throw new BuildError('unavailable');
    if (!response.ok || !response.body) throw new BuildError('failed');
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
          throw new BuildError(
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
    throw new BuildError('failed');
  } catch (error) {
    if (options.signal?.aborted) throw new BuildError('stopped');
    if (error instanceof BuildError) throw error;
    throw new BuildError('failed');
  }
}

/** Whether the API builds forms from descriptions; off when anything is unclear. */
export async function formBuildingAvailable() {
  try {
    const response = await fetch('/api/v1/features', {
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return false;
    const body: unknown = await response.json();
    return (
      !!body &&
      typeof body === 'object' &&
      'formBuilding' in body &&
      body.formBuilding === true
    );
  } catch {
    return false;
  }
}
