import type { Answer } from '@snapform/contracts/answers';
import { briefOf } from '@snapform/contracts/enquiry-brief';
import type { Field, FormDefinition } from '@snapform/contracts/form';
import {
  clipSummaryText,
  summarizeResponse,
} from '@snapform/contracts/responses';

/**
 * The list's one line about a person, without a word cut in half. The page
 * shows it while their answers load and says the same once they have.
 */
export const wholeWords = (line: string | null) =>
  line && line.length > 117 ? line.replace(/\s+\S*…$/, '…') : line;

// Answers that read badly as a headline fact.
const quiet = ['file', 'long-text', 'acknowledgment'];
/**
 * One person's answers in the order the page gives them: their own words, the
 * few answers that decide the reply, then everything else they were asked.
 */
export function readAnswers(
  definition: FormDefinition,
  answers: Readonly<Record<string, Answer>>,
) {
  const fields = definition.pages
      .flatMap((page) => page.blocks)
      .filter((block): block is Field => 'required' in block),
    text = (field: Field) => {
      const answer = answers[field.id];
      return answer?.state === 'value' && typeof answer.value === 'string'
        ? answer.value
        : '';
    },
    { respondent: name, preview } = summarizeResponse(
      definition,
      Object.fromEntries(fields.map((field) => [field.id, text(field)])),
    ),
    quote = wholeWords(preview),
    said = fields.find(
      (field) => field.type === 'long-text' && clipSummaryText(text(field)),
    ),
    { fields: picked, outcome } = briefOf(definition, { ...answers }),
    top = new Set(picked);
  // Fewer than three choices: add how to reach them and the like.
  for (const field of fields) {
    if (top.size > 2) break;
    if (
      answers[field.id]?.state === 'value' &&
      !quiet.includes(field.type) &&
      !(name && clipSummaryText(text(field)) === name)
    )
      top.add(field);
  }
  return {
    name,
    quote,
    top: fields.filter((field) => top.has(field)),
    // A message the heading cut short, or tidied, is kept whole here.
    rest: fields.filter(
      (field) =>
        !top.has(field) && (field !== said || quote !== text(field).trim()),
    ),
    outcome,
  };
}
