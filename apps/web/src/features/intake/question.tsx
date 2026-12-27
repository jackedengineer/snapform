import { useEffect } from 'react';
import type { FormEvent, ReactNode, RefObject } from 'react';
import type { Block, Field } from '@snapform/contracts/form';
import { continueKeys, continues, optionIndexForKey } from './choice-keys';
import { focusTarget } from './screens';
import type { CollectionStep } from './steps';
// The question screen of a client form. The live collector and the author's
// preview both render it, so a preview cannot drift from what clients see.
export const isField = (block: Block): block is Field => 'required' in block;
export function StepProgress({
  index,
  count,
  card,
  review,
  headed,
  status,
}: {
  index: number;
  count: number;
  card: boolean;
  review: boolean;
  /** Whether the screen below has its own heading. */
  headed: boolean;
  status?: string;
}) {
  // Untitled pages still need an H2 before any section headings (H3).
  const StepLabel = headed ? 'p' : 'h2';
  return (
    <>
      <div className="intake-progress-line">
        <StepLabel id={headed ? undefined : focusTarget} tabIndex={-1}>
          {review ? (
            'One last look'
          ) : (
            <>
              <span className="visually-hidden">
                {card ? 'Question ' : 'Step '}
              </span>
              {index + 1} of {count}
            </>
          )}
        </StepLabel>
        <p role="status">{status}</p>
      </div>
      <div
        className="intake-progress"
        role="progressbar"
        aria-label="Form progress"
        aria-valuemin={0}
        aria-valuemax={count}
        aria-valuenow={review ? count : index}
      >
        <span
          style={{
            transform: `scaleX(${review ? 1 : Math.max(index / count, 0.04)})`,
          }}
        />
      </div>
    </>
  );
}
export function QuestionForm({
  step,
  cardField,
  action,
  direction,
  frozen = false,
  formRef,
  onBack,
  onSubmit,
  children,
}: {
  step: CollectionStep;
  /** The one question on a card; pages of several questions have none. */
  cardField?: Field;
  action: string;
  direction: string;
  frozen?: boolean;
  formRef: RefObject<HTMLFormElement | null>;
  onBack?: () => void;
  onSubmit: (event: FormEvent) => void;
  children: ReactNode;
}) {
  const heading = cardField ? cardField.label : step.title;
  const back = onBack && (
    <button
      type="button"
      className="button intake-secondary intake-back"
      onClick={onBack}
      disabled={frozen}
    >
      ← Back
    </button>
  );
  return (
    <form
      ref={formRef}
      data-direction={direction}
      noValidate
      onSubmit={onSubmit}
      className={
        'intake-answer-form' + (cardField ? ' intake-card-question' : '')
      }
    >
      {heading && (
        <h2 id={focusTarget} tabIndex={-1}>
          {heading}
        </h2>
      )}
      {cardField && !cardField.required && (
        <p className="intake-card-requirement">Optional</p>
      )}
      <fieldset disabled={frozen} className="intake-controls">
        {children}
      </fieldset>
      <div className="intake-actions">
        {!cardField && back}
        <button className="button primary" type="submit" disabled={frozen}>
          {action}
          <span aria-hidden="true">→</span>
        </button>
        {cardField && (
          <>
            <span className="intake-enter-hint" aria-hidden="true">
              or press <kbd>{continueKeys(cardField.type, apple)}</kbd>
            </span>
            {back}
          </>
        )}
      </div>
    </form>
  );
}
const apple =
  typeof navigator !== 'undefined' &&
  /Mac|iP(hone|ad)/.test(navigator.userAgent);
// Enter continues, and a card's letters pick its options.
export function useQuestionKeys(
  active: boolean,
  cardField: Field | undefined,
  form: RefObject<HTMLFormElement | null>,
) {
  useEffect(() => {
    if (!active) return;
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return;
      const target = event.target instanceof Element ? event.target : null;
      const long = Boolean(target?.matches('textarea'));
      if (!long && (event.metaKey || event.ctrlKey || event.altKey)) return;
      const choosing = target?.matches(
        'input[type=radio], input[type=checkbox]',
      );
      const typing = target?.closest(
        'input, textarea, select, button, a, [contenteditable="true"], .intake-dialog[open]',
      );
      if (typing && !choosing && !long) return;
      if (continues(event, long)) {
        event.preventDefault();
        form.current?.requestSubmit();
        return;
      }
      if (long) return;
      if (!cardField || !('options' in cardField)) return;
      const option = optionIndexForKey(event.key, cardField.options.length);
      if (option === -1) return;
      event.preventDefault();
      const input = document.getElementById(
        'answer-' + cardField.id + '-' + option,
      );
      input?.focus();
      input?.click();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active, cardField, form]);
}
