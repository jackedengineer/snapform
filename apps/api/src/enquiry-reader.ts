import Anthropic from '@anthropic-ai/sdk';
import { enquiryBriefFormat } from './enquiry-assistant-request.ts';
import type { enquiryRequest } from './enquiry-assistant-request.ts';

export const enquiryModel = 'claude-haiku-5-5';
// Chosen on the test set in apps/api/eval/enquiry-assistant.
export const enquiryEffort = 'low';
type Effort = 'low' | 'medium' | 'high';
export type ReadEnquiry = (
  request: ReturnType<typeof enquiryRequest>,
) => Promise<{
  /** Parsed JSON, not yet checked; null when the reply can't be used. */
  output: unknown;
  outcome: 'read' | 'refused' | 'incomplete';
  model: string;
  usage: { input: number; output: number };
}>;

export function makeEnquiryReader(
  apiKey: string,
  effort: Effort = enquiryEffort,
  model: string = enquiryModel,
): ReadEnquiry {
  // On arrival this runs in waitUntil, which the platform ends 30 seconds
  // after the client has their answer. Two tries must fit inside that.
  const client = new Anthropic({ apiKey, maxRetries: 1, timeout: 13_000 });
  return async ({ system, messages }) => {
    const message = await client.messages.create({
      model,
      max_tokens: 4000,
      system,
      messages,
      thinking: { type: 'adaptive' },
      output_config: {
        effort,
        format: { type: 'json_schema', schema: enquiryBriefFormat },
      },
    });
    const { usage } = message;
    const base = {
      model: message.model,
      usage: {
        input:
          usage.input_tokens +
          (usage.cache_creation_input_tokens ?? 0) +
          (usage.cache_read_input_tokens ?? 0),
        output: usage.output_tokens,
      },
    };
    if (message.stop_reason !== 'end_turn')
      return {
        ...base,
        output: null,
        outcome: message.stop_reason === 'refusal' ? 'refused' : 'incomplete',
      };
    const text = message.content.find((block) => block.type === 'text')?.text;
    try {
      return { ...base, output: JSON.parse(text ?? ''), outcome: 'read' };
    } catch {
      return { ...base, output: null, outcome: 'incomplete' };
    }
  };
}
