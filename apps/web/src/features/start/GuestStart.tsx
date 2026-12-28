import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import type { Block } from '@snapform/contracts/form';
import { BlockInspector } from '../forms/BlockInspector';
import { DraftPreview } from '../forms/DraftPreview';
import { insertQuestion } from '../forms/insert-question';
import {
  blockCaption,
  blockNames,
  newBlock,
  questionNumbers,
} from '../forms/new-form';
import { publishingIssues } from '../forms/prepare-publication';
import { starters } from '../forms/starters';
import {
  guestDraftKey,
  newGuestDraft,
  readGuestDraft,
  type GuestDraft,
} from './guest-draft';
import { MessageCard } from './MessageCard';
import './start.css';

// Browser storage can be missing or full; building still works without it.
function load() {
  try {
    return readGuestDraft(localStorage.getItem(guestDraftKey), Date.now());
  } catch {
    return null;
  }
}
function save(draft: GuestDraft | null) {
  try {
    if (draft) localStorage.setItem(guestDraftKey, JSON.stringify(draft));
    else localStorage.removeItem(guestDraftKey);
    return true;
  } catch {
    return false;
  }
}
// File questions need a plan, so they wait until there is an account.
const addable = (Object.keys(blockNames) as Block['type'][]).filter(
  (type) => type !== 'file',
);

// Selects the intro in the outline; every other entry has its own id.
const intro = 'intro';
/** Something to settle before publishing, and where on the page it lives. */
type Problem = { message: string; targetId?: string; field?: string };

function Frame({
  children,
  actions,
}: {
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="start-shell">
      <header className="start-bar">
        <a href="/" className="wordmark" aria-label="Snapform home">
          snapform
          <span className="wordmark-caret" aria-hidden="true" />
        </a>
        <div className="start-actions">{actions}</div>
      </header>
      <main id="main" className="start-main">
        {children}
      </main>
    </div>
  );
}

export function GuestStart() {
  const [draft, setDraft] = useState<GuestDraft | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [stored, setStored] = useState(true);
  useEffect(() => {
    setDraft(load());
    setLoaded(true);
  }, []);
  function change(next: GuestDraft | null) {
    const value = next && { ...next, updatedAt: Date.now() };
    setDraft(value);
    setStored(save(value));
  }
  if (!loaded)
    return (
      <Frame>
        <p role="status">Opening…</p>
      </Frame>
    );
  if (!draft)
    return (
      <Frame
        actions={
          <Link to="/login" className="header-link">
            Sign in
          </Link>
        }
      >
        <section className="start-picker" aria-labelledby="start-title">
          <h1 id="start-title">What do you want to ask clients?</h1>
          <p className="start-lede">
            Pick a starting point. Every question is yours to change, and you
            only need an account to publish.
          </p>
          <div className="start-options">
            {starters.map((starter) => (
              <button
                key={starter.id}
                type="button"
                className="start-option"
                onClick={() => change(newGuestDraft(starter.id, Date.now()))}
              >
                <strong>{starter.title}</strong>
                <span>{starter.description}</span>
              </button>
            ))}
            <button
              type="button"
              className="start-option start-option-blank"
              onClick={() => change(newGuestDraft('blank', Date.now()))}
            >
              <strong>Blank form</strong>
              <span>Start with an empty page.</span>
            </button>
          </div>
          <p className="start-lede">
            Rather describe it in your own words?{' '}
            <Link to="/signup">Create an account</Link> and tell Vicky, who
            writes the form for you.
          </p>
        </section>
      </Frame>
    );
  return (
    <GuestEditor
      key={draft.formId}
      draft={draft}
      stored={stored}
      onChange={change}
    />
  );
}

export function GuestEditor({
  draft,
  stored,
  onChange,
}: {
  draft: GuestDraft;
  stored: boolean;
  onChange: (draft: GuestDraft | null) => void;
}) {
  const navigate = useNavigate();
  const { definition } = draft;
  const blocks = definition.pages.flatMap((page) => page.blocks);
  const [selected, setSelected] = useState<string | null>(
    blocks[0]?.id ?? null,
  );
  const [adding, setAdding] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [unnamed, setUnnamed] = useState(false);
  // On a phone the outline is a strip that slides sideways: bring the chosen
  // entry into it, or a new question lands off the screen.
  const strip = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const list = strip.current,
      chosen = list?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (list && chosen)
      list.scrollTo({
        left:
          chosen.offsetLeft -
          list.offsetLeft -
          (list.clientWidth - chosen.offsetWidth) / 2,
        behavior: 'smooth',
      });
  }, [selected]);
  const [resetting, setResetting] = useState(false);
  const numbers = questionNumbers(definition);
  const block = blocks.find((item) => item.id === selected);
  const ending = definition.endings.find((item) => item.id === selected);
  // From the intro or a thank-you message, new questions join the end.
  const page =
    definition.pages.find((item) =>
      item.blocks.some((entry) => entry.id === selected),
    ) ?? definition.pages[definition.pages.length - 1];
  const outline = [
    { id: intro, mark: '', caption: 'Intro' },
    ...blocks.map((item) => ({
      id: item.id,
      mark: String(numbers.get(item.id) ?? '·'),
      caption: blockCaption(item) || blockNames[item.type],
    })),
    ...definition.endings.map((item) => ({
      id: item.id,
      mark: '',
      caption:
        item.id === definition.defaultEndingId
          ? 'Thank-you message'
          : item.title || 'Another message',
    })),
  ];
  const update = (next: Block) =>
    onChange({
      ...draft,
      definition: {
        ...definition,
        pages: definition.pages.map((item) => ({
          ...item,
          blocks: item.blocks.map((entry) =>
            entry.id === next.id ? next : entry,
          ),
        })),
      },
    });
  function add(type: Block['type']) {
    const next = newBlock(type);
    const inserted = insertQuestion(definition, page.id, selected, next);
    if (!inserted) return;
    onChange({ ...draft, definition: inserted });
    setSelected(next.id);
    setAdding(false);
  }
  function remove(id: string) {
    const index = blocks.findIndex((item) => item.id === id);
    onChange({
      ...draft,
      definition: {
        ...definition,
        pages: definition.pages.map((item) => ({
          ...item,
          blocks: item.blocks.filter((entry) => entry.id !== id),
        })),
      },
    });
    setSelected(blocks[index + 1]?.id ?? blocks[index - 1]?.id ?? null);
  }
  // A field takes the cursor itself; a panel hands it to its first box.
  const focusOn = (id: string) =>
    requestAnimationFrame(() => {
      const place = document.getElementById(id);
      (place?.matches('input, [tabindex]')
        ? place
        : place?.querySelector<HTMLElement>('input, textarea')
      )?.focus();
    });
  function publish() {
    const title = definition.title.trim(),
      noBusiness = [...draft.business.trim()].length < 2;
    const found: Problem[] = [
      ...(title
        ? []
        : [{ message: 'Give the form a title.', field: 'start-form-title' }]),
      // The title is asked for above, in this page's own words.
      ...publishingIssues({ ...definition, title: title || '-' }),
    ];
    setProblems(found);
    setUnnamed(noBusiness);
    // A missing name is marked on its own box, and the cursor goes there.
    if (noBusiness) focusOn('start-business');
    else if (found.length) focusOn('start-problems');
    else void navigate({ to: '/signup' });
  }
  return (
    <Frame
      actions={
        <>
          <span className="start-saved" role="status">
            {stored && 'Saved on this device'}
          </span>
          <button
            type="button"
            className="button secondary compact-button"
            onClick={() => setPreviewing(true)}
          >
            Preview
          </button>
          <button
            type="button"
            className="button primary compact-button"
            onClick={publish}
          >
            Publish
          </button>
        </>
      }
    >
      <div className="start-head">
        <label className="visually-hidden" htmlFor="start-form-title">
          Form title
        </label>
        <input
          id="start-form-title"
          className="start-title"
          maxLength={120}
          placeholder="Form title"
          value={definition.title}
          onChange={(event) =>
            onChange({
              ...draft,
              definition: { ...definition, title: event.target.value },
            })
          }
        />
        <div className="start-business">
          <label htmlFor="start-business">Business name</label>
          <input
            id="start-business"
            maxLength={80}
            placeholder="Northwind Studio"
            aria-describedby="start-business-help"
            aria-invalid={unnamed || undefined}
            value={draft.business}
            onChange={(event) => {
              setUnnamed(false);
              onChange({ ...draft, business: event.target.value });
            }}
          />
          <p id="start-business-help">
            {unnamed && 'Add your business name to publish. '}Clients see this
            on your form.
          </p>
        </div>
      </div>
      {!stored && (
        <p role="alert" className="start-problems">
          Your form isn’t being saved in this browser. Keep this tab open so you
          don’t lose it.
        </p>
      )}
      {problems.length > 0 && (
        <div
          id="start-problems"
          className="start-problems"
          role="alert"
          tabIndex={-1}
        >
          <p>Before you publish:</p>
          <ul>
            {problems.map(({ message, targetId, field }) => (
              <li key={message}>
                {targetId || field ? (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => {
                      if (targetId) setSelected(targetId);
                      focusOn(field ?? 'start-canvas');
                    }}
                  >
                    {message}
                  </button>
                ) : (
                  message
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="start-grid">
        <nav className="start-outline" aria-label="Form outline">
          <ol ref={strip}>
            {outline.map(({ id, mark, caption }) => (
              <li key={id}>
                <button
                  type="button"
                  aria-pressed={selected === id}
                  onClick={() => setSelected(id)}
                >
                  <span aria-hidden="true">{mark}</span>
                  <span>{caption}</span>
                </button>
              </li>
            ))}
          </ol>
          <button
            type="button"
            className="start-add"
            aria-expanded={adding}
            aria-controls="start-types"
            onClick={() => setAdding(!adding)}
          >
            {adding ? 'Close' : '+ Add a question'}
          </button>
          <div id="start-types" className="start-types" hidden={!adding}>
            {addable.map((type) => (
              <button key={type} type="button" onClick={() => add(type)}>
                {type === 'acknowledgment' ? 'Consent' : blockNames[type]}
              </button>
            ))}
          </div>
        </nav>
        <div id="start-canvas" className="editor-canvas start-canvas">
          {block ? (
            <BlockInspector block={block} onChange={update}>
              <button
                type="button"
                className="text-button danger-text"
                onClick={() => remove(block.id)}
              >
                Remove question
              </button>
            </BlockInspector>
          ) : selected === intro ? (
            <MessageCard
              id={intro}
              name="Intro"
              note="Clients see this before the first question."
              title={definition.title}
              titleLimit={120}
              description={definition.description}
              onChange={(message) =>
                onChange({
                  ...draft,
                  definition: { ...definition, ...message },
                })
              }
            />
          ) : ending ? (
            <MessageCard
              id={ending.id}
              name="Thank-you message"
              note="Clients see this after they send their answers."
              title={ending.title}
              titleLimit={500}
              description={ending.description}
              onChange={(message) =>
                onChange({
                  ...draft,
                  definition: {
                    ...definition,
                    endings: definition.endings.map((item) =>
                      item.id === ending.id ? { ...item, ...message } : item,
                    ),
                  },
                })
              }
            />
          ) : (
            <div className="editor-empty">
              <h2>What would you like to ask?</h2>
              <p>Choose Add a question to write the first one.</p>
            </div>
          )}
        </div>
      </div>
      <div className="start-reset">
        {resetting ? (
          <>
            <p role="alert">This form is only on this device. Discard it?</p>
            <button
              type="button"
              className="text-button danger-text"
              onClick={() => onChange(null)}
            >
              Discard and start over
            </button>
            <button
              type="button"
              className="text-button"
              autoFocus
              onClick={() => setResetting(false)}
            >
              Keep editing
            </button>
          </>
        ) : (
          <button
            type="button"
            className="text-button"
            onClick={() => setResetting(true)}
          >
            Start over with a different form
          </button>
        )}
      </div>
      {previewing && (
        <DraftPreview
          definition={definition}
          business={draft.business.trim() || undefined}
          onClose={() => setPreviewing(false)}
        />
      )}
    </Frame>
  );
}
