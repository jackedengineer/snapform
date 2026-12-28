import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type { FormDefinition } from '@snapform/contracts/form';
import {
  BuildError,
  buildFromDescription,
  oneAtATime,
  type Built,
} from './form-building';
import { blockNames, questionNumbers } from './new-form';
import { starters } from './starters';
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
 * The forms page's one question. The owner says what they need to know and the
 * questions appear as Vicky writes them. The finished form is saved as a draft
 * at once, with what Vicky assumed or left out, ready to open and check.
 */
export function DescribeForm({
  workspaceId,
  disabled,
  save,
  open,
  children,
}: {
  workspaceId: string;
  disabled: boolean;
  /** Saves the definition as a new draft and returns its id. */
  save: (definition: FormDefinition) => Promise<string>;
  open: (formId: string) => void;
  /** Other ways to start, shown after the examples. */
  children?: ReactNode;
}) {
  const [description, setDescription] = useState('');
  const [phase, setPhase] = useState<Phase>({ name: 'idle' });
  const [announcement, setAnnouncement] = useState('');
  const stop = useRef<AbortController | null>(null);
  const [single] = useState(oneAtATime);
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
    if (phase.name !== 'idle' || disabled || !description.trim()) return;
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
  const count = questionsIn(draft),
    done = phase.name === 'built' || phase.name === 'unsaved';
  return (
    <section className="ask-form">
      <h1 className="visually-hidden" id="describe-title">
        What do you need to know from a client?
      </h1>
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void single(build);
        }}
      >
        <div
          className="ask-grow"
          data-value={description || 'What do you need to know?'}
          style={{ '--n': description.length } as CSSProperties}
        >
          <textarea
            ref={box}
            className="ask"
            rows={1}
            aria-labelledby="describe-title"
            aria-invalid={
              phase.name === 'idle' && phase.message && !phase.stopped
                ? true
                : undefined
            }
            maxLength={4000}
            readOnly={phase.name !== 'idle'}
            value={description}
            placeholder="What do you need to know?"
            onChange={(event) => {
              setDescription(event.target.value);
              // What was said about the old words isn't true of the new ones.
              if (phase.name === 'idle' && phase.message)
                setPhase({ name: 'idle' });
            }}
            onKeyDown={(event) => {
              // Enter builds, as in a chat box. Shift+Enter starts a new line.
              if (
                event.key === 'Enter' &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                void single(build);
              }
            }}
          />
        </div>
        {phase.name === 'idle' && phase.message && (
          <p
            role={phase.stopped ? undefined : 'alert'}
            className={phase.stopped ? 'ask-note' : 'request-error ask-note'}
          >
            {phase.message}
          </p>
        )}
        <div className="ask-row">
          {phase.name === 'idle' ? (
            description.trim() ? (
              <>
                <button type="submit" className="ask-go" disabled={disabled}>
                  Build it
                </button>
                <p>
                  Vicky, Snapform’s AI assistant, writes the form. Your
                  description is sent to Anthropic, our AI provider. Snapform
                  doesn’t keep it.
                </p>
              </>
            ) : (
              <>
                {starters.map((starter) => (
                  <button
                    type="button"
                    className="chip"
                    key={starter.id}
                    onClick={() => {
                      setDescription(starter.ask);
                      box.current?.focus();
                    }}
                  >
                    {starter.chip}
                  </button>
                ))}
                {children}
              </>
            )
          ) : phase.name === 'building' ? (
            <>
              <button
                type="button"
                className="chip"
                // The second click of a double-click on “Build it” lands here.
                onClick={(event) => event.detail < 2 && stop.current?.abort()}
              >
                Stop
              </button>
              <p aria-hidden="true">
                {phase.slow
                  ? 'This is taking longer than usual. Keep waiting, or stop and try again.'
                  : draft
                    ? `Vicky is writing question ${count + 1}…`
                    : 'Vicky is writing your form…'}
              </p>
            </>
          ) : phase.name === 'saving' ? (
            <p aria-hidden="true">Saving your form…</p>
          ) : (
            <>
              {phase.name === 'built' ? (
                <button
                  type="button"
                  className="ask-go"
                  onClick={() => open(phase.formId)}
                >
                  Open your form
                </button>
              ) : (
                <button
                  type="button"
                  className="ask-go"
                  onClick={() => void keep(phase.built)}
                >
                  Try saving again
                </button>
              )}
              <button
                type="button"
                className="chip"
                onClick={() => {
                  setDescription('');
                  setPhase({ name: 'idle' });
                  setAnnouncement('');
                  box.current?.focus();
                }}
              >
                Ask for another
              </button>
            </>
          )}
        </div>
      </form>
      {draft && (
        <div className="ask-card" aria-busy={!done}>
          {phase.name === 'unsaved' && (
            <p role="alert" className="request-error">
              {phase.message}
            </p>
          )}
          <DraftList definition={draft} />
          {/* After the list, so the questions stay where they were read. */}
          {done && (
            <p>
              {`${count} ${count === 1 ? 'question' : 'questions'} on ${
                draft.pages.length
              } ${draft.pages.length === 1 ? 'page' : 'pages'}, about ${minutes(
                count,
              )} ${minutes(count) === 1 ? 'minute' : 'minutes'} for a client. Check the wording, then publish.`}
            </p>
          )}
          {done && phase.built.notes.length > 0 && (
            <ul aria-label="Notes about this form">
              {phase.built.notes.map((note, index) => (
                <li key={index} data-kind={note.kind}>
                  <b>{note.kind === 'left_out' ? 'Left out' : 'Assumed'}</b>
                  {note.text}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function DraftList({ definition }: { definition: FormDefinition }) {
  return (
    <>
      {definition.title && definition.title !== 'Untitled form' && (
        <h2>{definition.title}</h2>
      )}
      <ol>
        {definition.pages.flatMap((page) =>
          page.blocks.map((block) =>
            'label' in block ? (
              <li key={block.id}>
                <b>{block.label}</b>
                {blockNames[block.type] +
                  ('required' in block && !block.required ? ', optional' : '') +
                  ('options' in block
                    ? ': ' +
                      block.options.map((option) => option.label).join(' · ')
                    : '')}
              </li>
            ) : null,
          ),
        )}
      </ol>
    </>
  );
}
