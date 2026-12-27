import { useRef, useState } from 'react';
import type { FormDefinition } from '@snapform/contracts/form';
import {
  BuildError,
  changeForm,
  oneAtATime,
  type BuildNote,
} from './form-building';
import { whatChanged } from './what-changed';

export type Told = {
  before: FormDefinition;
  after: FormDefinition;
  text: string;
  notes: BuildNote[];
  ids: string[];
  /** The question to show again when this is undone. */
  back?: string;
};

/**
 * Vicky's box in the editor: the owner says what should change and watches
 * the form change. The box is modal, so nothing else can be edited while a
 * change is on its way, and closing it stops the change. A change that
 * stops or fails puts the form back exactly as it was. The button that opens
 * it lives in the row of questions and finds the box by its id.
 */
export function AskVicky({
  workspaceId,
  current,
  show,
  onDone,
}: {
  workspaceId: string;
  /** The form as it stands in the editor, read when the owner asks. */
  current: () => FormDefinition;
  /** Puts a whole form in the editor: each draft, or the original back. */
  show: (definition: FormDefinition) => void;
  onDone: (told: Told) => void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const [words, setWords] = useState('');
  const [error, setError] = useState('');
  const [run, setRun] = useState<AbortController | null>(null);
  const [one] = useState(oneAtATime);
  const change = () =>
    one(async () => {
      const before = current();
      const stop = new AbortController();
      setRun(stop);
      setError('');
      try {
        const { definition: after, notes } = await changeForm(
          workspaceId,
          words,
          before,
          { onDraft: show, signal: stop.signal },
        );
        onDone({ before, after, notes, ...whatChanged(before, after) });
        setWords('');
        box.current?.close();
      } catch (failure) {
        show(before);
        setError(failure instanceof BuildError ? failure.message : '');
      } finally {
        setRun(null);
      }
    });
  return (
    <dialog
      ref={box}
      id="ask"
      className="tell"
      aria-label="Ask Vicky for a change"
      // A close that is only heard after the box has been opened again
      // belongs to the last visit, and must not stop this one.
      onClose={() => box.current?.open || run?.abort()}
      {...{ closedby: 'any' }}
    >
      <label htmlFor="tell">What should change?</label>
      <input
        id="tell"
        value={words}
        placeholder="Ask how they found me"
        maxLength={4000}
        enterKeyHint="go"
        autoComplete="off"
        readOnly={!!run}
        onChange={(event) => setWords(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          // Enter belongs to this box, not to the editor's "save now".
          event.preventDefault();
          if (!run) void change();
        }}
      />
      <p role="status">{run ? 'Changing your form…' : error}</p>
      <button
        type="button"
        className="button primary compact-button"
        onClick={() => (run ? run.abort() : void change())}
      >
        {run ? 'Stop' : 'Change it'}
      </button>
    </dialog>
  );
}
