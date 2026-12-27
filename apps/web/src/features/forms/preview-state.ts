import type { FormDefinition } from '@snapform/contracts/form';
import type { Answer } from '@snapform/contracts/answers';
import { evaluateForm } from '@snapform/contracts/evaluate';
import { collectionSteps } from '../intake/steps';

/** Where the author is in the preview; question ids survive logic changes. */
export type PreviewPlace =
  | { screen: 'welcome' | 'review' | 'receipt' }
  | { screen: 'question'; stepId: string; editing?: boolean };
export function previewState(
  definition: FormDefinition,
  answers: Record<string, Answer>,
  stepId: string,
) {
  const evaluation = evaluateForm(definition, answers);
  if (!evaluation.ok) return evaluation;
  const steps = collectionSteps(definition, evaluation);
  const index = Math.max(
    0,
    steps.findIndex((step) => step.id === stepId),
  );
  const step = steps[index];
  const ids = new Set(step?.blocks.map((block) => block.id));
  return {
    ok: true as const,
    evaluation,
    steps,
    index,
    step,
    issues: evaluation.issues.filter(
      (issue) => issue.targetId && ids.has(issue.targetId),
    ),
    ending: definition.endings.find(
      (ending) => ending.id === evaluation.endingId,
    ),
  };
}
/**
 * A question nobody has written yet is left out of the preview, so the rest
 * can be seen while the form is still being built.
 */
export function withoutBlanks(definition: FormDefinition) {
  let blanks = 0;
  const pages = definition.pages.map((page) => ({
    ...page,
    blocks: page.blocks.filter((block) => {
      const blank = 'label' in block && !block.label.trim();
      if (blank) blanks += 1;
      return !blank;
    }),
  }));
  const filled = pages.filter((page) => page.blocks.length);
  return {
    blanks,
    definition: blanks
      ? { ...definition, pages: filled.length ? filled : pages }
      : definition,
  };
}
