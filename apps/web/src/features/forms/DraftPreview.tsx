import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { createPortal } from 'react-dom';
import type { FormDefinition } from '@snapform/contracts/form';
import type { Answer } from '@snapform/contracts/answers';
import { choiceAdvances } from '../intake/choice-keys';
import { FieldControl } from '../intake/FieldControl';
import {
  isField,
  QuestionForm,
  StepProgress,
  useQuestionKeys,
} from '../intake/question';
import {
  focusTarget,
  Receipt,
  RespondentFrame,
  Review,
  Welcome,
} from '../intake/screens';
import { unfinishedStep } from '../intake/steps';
import { reviewSections } from '../intake/summary';
import { publishingIssues } from './prepare-publication';
import {
  previewState,
  withoutBlanks,
  type PreviewPlace,
} from './preview-state';
import './preview.css';

type Previewed = {
  definition: FormDefinition;
  /** The name clients see. Left out until it is known. */
  business?: string;
  badge?: boolean;
};
const none = () => undefined;
// Shown on the thank-you screen, where a real response has its own reference.
const sampleSession = '00000000-0000-4000-8000-000000000000';

export function DraftPreview({
  onClose,
  ...previewed
}: Previewed & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null),
    { blanks } = withoutBlanks(previewed.definition);
  useEffect(() => {
    const element = dialog.current;
    // Removing the dialog releases its modal state. Closing during effect
    // cleanup would also fire onClose during React's development replay.
    if (element && !element.open) element.showModal();
  }, []);
  return createPortal(
    <dialog
      ref={dialog}
      className="draft-preview"
      aria-label="Form preview"
      onClose={onClose}
    >
      <div className="preview-toolbar">
        <p>
          <strong>Preview.</strong> This is what clients see. Nothing is sent.
          {blanks > 0 &&
            ` ${blanks} blank ${blanks === 1 ? 'question isn’t' : 'questions aren’t'} shown.`}
        </p>
        <button
          type="button"
          className="button secondary compact-button"
          // Closing, not just removing, returns focus to the Preview button.
          onClick={() => dialog.current?.close()}
        >
          Close preview
        </button>
      </div>
      <PreviewForm {...previewed} />
    </dialog>,
    document.body,
  );
}
// The live form's own screens, answered in memory: nothing is saved or sent.
export function PreviewForm({
  definition: draft,
  business,
  badge,
  place: initial = { screen: 'welcome' },
}: Previewed & { place?: PreviewPlace }) {
  // A missing title, or a question not written yet, need not hide the rest.
  const whole = { ...draft, title: draft.title.trim() || 'Untitled form' },
    { definition } = withoutBlanks(whole);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [place, setPlace] = useState(initial);
  const [checked, setChecked] = useState(false);
  const [direction, setDirection] = useState('forward');
  const form = useRef<HTMLFormElement>(null),
    advanceTimer = useRef(0);
  const stepId = place.screen === 'question' ? place.stepId : '';
  const editing = place.screen === 'question' && place.editing === true;
  const state = previewState(definition, answers, stepId);
  const step = state.ok && place.screen === 'question' ? state.step : undefined;
  const card = definition.presentation === 'card';
  const cardField = card ? step?.blocks.find(isField) : undefined;
  const shown = place.screen + ':' + (step?.id ?? '');
  const entered = useRef(shown);
  useQuestionKeys(Boolean(step), cardField, form);
  useEffect(() => {
    // Opening leaves focus on the dialog's first control, as dialogs do.
    if (entered.current !== shown) {
      const target = document.getElementById(focusTarget);
      target?.focus({ preventScroll: true });
      target?.closest('dialog')?.scrollTo(0, 0);
    }
    entered.current = shown;
    // A pending move never outlives the screen it was scheduled on.
    return () => window.clearTimeout(advanceTimer.current);
  }, [shown]);
  function go(next: PreviewPlace, way = 'forward') {
    setChecked(false);
    setDirection(way);
    setPlace(next);
  }
  if (!state.ok)
    return (
      <RespondentFrame
        business={business}
        badge={badge}
        accent={definition.accent}
        preview
      >
        <h1>Almost ready to preview</h1>
        <ul className="preview-issues">
          {publishingIssues(whole).map(({ message }) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      </RespondentFrame>
    );
  const { steps, index, evaluation } = state;
  function toReview() {
    // An edited answer can bring in a question nobody has answered yet.
    const blocked = state.ok ? unfinishedStep(steps, state.evaluation) : -1;
    if (blocked === -1) go({ screen: 'review' });
    else go({ screen: 'question', stepId: steps[blocked].id, editing: true });
  }
  function next(event: FormEvent) {
    event.preventDefault();
    if (!state.ok) return;
    if (state.issues.length) {
      setChecked(true);
      document.getElementById('answer-' + state.issues[0].targetId)?.focus();
      return;
    }
    if (editing || index + 1 === steps.length) toReview();
    else go({ screen: 'question', stepId: steps[index + 1].id });
  }
  return (
    <RespondentFrame
      business={business}
      title={place.screen === 'welcome' ? undefined : definition.title}
      card={card}
      badge={badge}
      accent={definition.accent}
      preview
    >
      {place.screen === 'welcome' ? (
        <Welcome
          title={definition.title}
          description={definition.description}
          business={business}
          check="ready"
          busy={false}
          onStart={() => go({ screen: 'question', stepId: '' })}
          onRetryCheck={none}
        />
      ) : place.screen === 'receipt' ? (
        <Receipt
          sessionId={sampleSession}
          ending={state.ending}
          onAnother={() => {
            setAnswers({});
            go({ screen: 'welcome' });
          }}
        />
      ) : place.screen === 'review' ? (
        <>
          <StepProgress
            index={steps.length}
            count={steps.length}
            card={card}
            review
            headed
          />
          <Review
            sections={reviewSections(steps, evaluation)}
            status={undefined}
            frozen={false}
            pendingSubmit={false}
            sending={false}
            onEdit={(row) =>
              go({
                screen: 'question',
                stepId: steps[row.stepIndex].id,
                editing: true,
              })
            }
            onBack={() =>
              go({ screen: 'question', stepId: steps.at(-1)!.id }, 'back')
            }
            onSend={() => go({ screen: 'receipt' })}
          />
        </>
      ) : (
        step && (
          <>
            <StepProgress
              index={index}
              count={steps.length}
              card={card}
              review={false}
              headed={Boolean(cardField ? cardField.label : step.title)}
            />
            <QuestionForm
              key={step.id}
              step={step}
              cardField={cardField}
              action={
                editing
                  ? 'Back to review'
                  : index + 1 === steps.length
                    ? 'Review answers'
                    : 'Continue'
              }
              direction={direction}
              formRef={form}
              onBack={
                !editing && index > 0
                  ? () =>
                      go(
                        { screen: 'question', stepId: steps[index - 1].id },
                        'back',
                      )
                  : undefined
              }
              onSubmit={next}
            >
              {step.blocks.map((block) => (
                <FieldControl
                  key={block.id}
                  block={block}
                  answer={answers[block.id]}
                  keys={Boolean(cardField)}
                  error={
                    checked
                      ? state.issues.find(
                          (issue) => issue.targetId === block.id,
                        )?.message
                      : undefined
                  }
                  onBlur={none}
                  onChange={(answer) => {
                    setAnswers((previous) => ({
                      ...previous,
                      [block.id]: answer,
                    }));
                    if (
                      answer.state !== 'value' ||
                      !choiceAdvances(step.blocks, definition.presentation)
                    )
                      return;
                    window.clearTimeout(advanceTimer.current);
                    advanceTimer.current = window.setTimeout(
                      () => form.current?.requestSubmit(),
                      360,
                    );
                  }}
                />
              ))}
            </QuestionForm>
          </>
        )
      )}
    </RespondentFrame>
  );
}
