import type Anthropic from '@anthropic-ai/sdk';
import {
  pointKinds,
  replyIntents,
} from '@snapform/contracts/enquiry-assistant';
import type { ReadableRow } from '@snapform/contracts/enquiry-reading';
import { enquiryInstructions } from './enquiry-assistant-prompt.ts';

const text = { type: 'string' } as const;
const from = { type: 'array', items: text } as const;
const object = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
/** Held by structured outputs. Lengths and facts are checked by checkBrief. */
export const enquiryBriefFormat = object({
  // Named first, so the reply is written in it. Not stored.
  language: text,
  spam: { type: 'boolean' },
  summary: object({ text, from }),
  points: {
    type: 'array',
    items: object({ kind: { type: 'string', enum: pointKinds }, text, from }),
  },
  replies: {
    type: 'array',
    items: object({
      intent: { type: 'string', enum: replyIntents },
      body: text,
    }),
  },
});

// A client can't close a tag they typed: every < becomes an escape.
const data = (value: unknown) =>
  JSON.stringify(value, null, 1).replaceAll('<', '\\u003c');

export function enquiryRequest(input: {
  title: string;
  rows: readonly ReadableRow[];
  /** Lines the owner confirmed, from assembleContext. */
  card: string;
}) {
  const system: Anthropic.TextBlockParam[] = [
    {
      type: 'text',
      text: enquiryInstructions,
      cache_control: { type: 'ephemeral' },
    },
  ];
  const messages: Anthropic.MessageParam[] = [
    {
      role: 'user',
      content: `<business>\n${input.card ? data(input.card.split('\n')) : '(empty)'}\n</business>\n<form>${data(input.title)}</form>\n<enquiry>\n${data(input.rows)}\n</enquiry>`,
    },
  ];
  return { system, messages };
}
