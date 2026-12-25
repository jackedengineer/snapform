import { useEffect, useRef, useState } from 'react';
import type { FormDefinition } from '@snapform/contracts/form';
import { BuildError, buildFromDescription, type Built } from './form-building';
import { blockNames, questionNumbers } from './new-form';
import './describe.css';

type Phase =
  | { name: 'idle'; message?: string; stopped?: boolean }
  | { name: 'building'; draft: FormDefinition | null; slow: boolean }
  | { name: 'saving'; built: Built }
  | { name: 'built'; built: Built; formId: string }
  | { name: 'unsaved'; built: Built; message: string };

const questionsIn = (definition: FormDefinition | null) =>
  definition ? questionNumbers(definition).size : 0;
const minutes = (questions: number) =>
  Math.max(1, Math.round((questions * 15) / 60));

/**
 * The owner describes the form; questions appear as Claude writes them. The
 * finished form is saved as a draft at once and summarised with what Claude
 * assumed or left out, then the owner opens it to check and publish.
 */
export function DescribeForm({
  workspaceId,
  disabled,
  save,
  open,
}: {
  workspaceId: string;
  disabled: boolean;
  /** Saves the definition as a new draft and returns its id. */
  save: (definition: FormDefinition) => Promise<string>;
  open: (formId: string) => void;
}) {
  const [description, setDescription] = useState('');
  const [phase, setPhase] = useState<Phase>({ name: 'idle' });
  const [announcement, setAnnouncement] = useState('');
  const stop = useRef<AbortController | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => () => stop.current?.abort(), []);

  async function keep(built: Built) {
    setPhase({ name: 'saving', built });
    try {
      const formId = await save(built.definition);
      setPhase({ name: 'built', built, formId });
    } catch (error) {
      setPhase({
        name: 'unsaved',
        built,
        message:
          error instanceof Error
            ? error.message
            : 'Couldn’t save the form. Try again.',
      });
    }
  }

  async function build() {
    if (phase.name === 'building' || phase.name === 'saving' || disabled)
      return;
    const controller = new AbortController();
    stop.current = controller;
    const slow = setTimeout(
      () =>
        setPhase((current) =>
          current.name === 'building' && !current.draft
            ? { ...current, slow: true }
            : current,
        ),
      8000,
    );
    setPhase({ name: 'building', draft: null, slow: false });
    setAnnouncement('Writing your form');
    try {
      const built = await buildFromDescription(workspaceId, description, {
        signal: controller.signal,
        onDraft: (draft) =>
          setPhase((current) =>
            current.name === 'building'
              ? { name: 'building', draft, slow: false }
              : current,
          ),
      });
      const count = questionsIn(built.definition);
      setAnnouncement(
        `${count} ${count === 1 ? 'question' : 'questions'} ready`,
      );
      await keep(built);
    } catch (error) {
      const message =
        error instanceof BuildError
          ? error.message
          : 'Couldn’t build it this time. Your description is still here.';
      setAnnouncement(message);
      setPhase({
        name: 'idle',
        message,
        stopped: error instanceof BuildError && error.code === 'stopped',
      });
      requestAnimationFrame(() => box.current?.focus());
    } finally {
      clearTimeout(slow);
      stop.current = null;
    }
  }

  const draft =
    phase.name === 'building'
      ? phase.draft
      : phase.name === 'idle'
        ? null
        : phase.built.definition;
  const count = questionsIn(draft);
  return (
    <section className="describe-form" aria-labelledby="describe-title">
      <h2 id="describe-title">What do you need to know from a client?</h2>
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
      {phase.name === 'idle' ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void build();
          }}
        >
          <textarea
            ref={box}
            aria-labelledby="describe-title"
            aria-describedby="describe-help"
            aria-invalid={phase.message && !phase.stopped ? true : undefined}
            maxLength={4000}
            rows={4}
            value={description}
            placeholder="I run a design studio. Before a call I need their goals, budget and timeline."
            onChange={(event) => setDescription(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                void build();
              }
            }}
          />
          {phase.message && (
            <p
              role={phase.stopped ? undefined : 'alert'}
              className={
                phase.stopped
                  ? 'describe-stopped describe-message'
                  : 'request-error describe-message'
              }
            >
              {phase.message}
            </p>
          )}
          <div className="describe-actions">
            <p id="describe-help">
              Say who you are and what you need to know. You can paste a brief
              or your old form’s questions too.
            </p>
            <button
              type="submit"
              className="button primary compact-button"
              disabled={disabled}
            >
              Build my form <span aria-hidden="true">→</span>
            </button>
          </div>
          <p className="describe-privacy">
            Vicky, Snapform’s AI assistant, writes the form. Your description is
            sent to Anthropic, our AI provider. Snapform doesn’t keep it.
          </p>
        </form>
      ) : (
        <div className="describe-result">
          <div className="describe-asked">
            <p>{description.trim()}</p>
            {phase.name === 'building' && (
              <button
                type="button"
                className="button secondary compact-button"
                onClick={() => stop.current?.abort()}
              >
                Stop
              </button>
            )}
          </div>
          <p className="describe-status" aria-hidden="true">
            {phase.name === 'building'
              ? phase.slow
                ? 'This is taking longer than usual. Keep waiting, or start from an example below.'
                : draft
                  ? `Vicky is writing question ${count + 1}…`
                  : 'Vicky is writing your form…'
              : phase.name === 'saving'
                ? 'Saving your form…'
                : `${count} ${count === 1 ? 'question' : 'questions'} on ${
                    draft?.pages.length ?? 1
                  } ${draft?.pages.length === 1 ? 'page' : 'pages'}, about ${minutes(
                    count,
                  )} ${minutes(count) === 1 ? 'minute' : 'minutes'} for a client. Check the wording, then publish.`}
          </p>
          {draft && <DraftList definition={draft} />}
          {(phase.name === 'built' || phase.name === 'unsaved') &&
            phase.built.notes.length > 0 && (
              <ul className="describe-notes" aria-label="Notes about this form">
                {phase.built.notes.map((note, index) => (
                  <li key={index} data-kind={note.kind}>
                    <strong>
                      {note.kind === 'left_out' ? 'Left out' : 'Assumed'}
                    </strong>{' '}
                    {note.text}
                  </li>
                ))}
              </ul>
            )}
          {phase.name === 'unsaved' && (
            <p role="alert" className="request-error describe-message">
              {phase.message}
            </p>
          )}
          {(phase.name === 'built' || phase.name === 'unsaved') && (
            <div className="describe-done">
              {phase.name === 'built' ? (
                <button
                  type="button"
                  className="button primary compact-button"
                  onClick={() => open(phase.formId)}
                >
                  Open your form <span aria-hidden="true">→</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="button primary compact-button"
                  onClick={() => void keep(phase.built)}
                >
                  Try saving again
                </button>
              )}
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setPhase({ name: 'idle' });
                  setAnnouncement('');
                }}
              >
                Describe another form
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function DraftList({ definition }: { definition: FormDefinition }) {
  return (
    <div className="describe-draft">
      {definition.title && definition.title !== 'Untitled form' && (
        <h3>{definition.title}</h3>
      )}
      <ol>
        {definition.pages.flatMap((page) =>
          page.blocks.map((block) =>
            'label' in block ? (
              <li key={block.id}>
                <span className="describe-question">{block.label}</span>
                <span className="describe-type">
                  {blockNames[block.type]}
                  {'required' in block && !block.required ? ', optional' : ''}
                </span>
                {'options' in block && (
                  <span className="describe-options">
                    {block.options.map((option) => option.label).join(' · ')}
                  </span>
                )}
              </li>
            ) : null,
          ),
        )}
      </ol>
    </div>
  );
}
