import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Block, FormDefinition } from '@snapform/contracts/form';
import type { FormSnapshot, FormsPage } from '@snapform/contracts/draft';
import { accentColours } from '@snapform/contracts/form-accent';
import { can } from '@snapform/contracts/workspace';
import { useAccountUser } from '../auth/AccountLayout';
import { fetchWorkspaces } from '../workspaces/api';
import { fetchForm, request } from './api';
import { PublicationControls, usePublication } from './PublicationControls';
import {
  opensShare,
  preparePublication,
  publishingIssues,
  publishLabel,
  publishReason,
  type PublishingIssue,
} from './prepare-publication';
import { useDraftAutosave } from './use-draft-autosave';
import {
  blockNames,
  changeKind,
  newBlock,
  deletedNote,
  duplicateBlock,
  blockCaption,
} from './new-form';
import { BlockInspector } from './BlockInspector';
import { DraftRecovery } from './DraftRecovery';
import { PageControls } from './PageControls';
import { FormSettings } from './FormSettings';
import { RuleControls } from './RuleControls';
import { moveBlockToPage } from './pages';
import { insertQuestion } from './insert-question';
import { DraftPreview } from './DraftPreview';
import { badgeRequired } from './plan-features';
import { useFeatures } from '../workspaces/use-features';
import { AskVicky, type Told } from './AskVicky';
// The form's colour fills the screen, with the text colour that reads on it.
// The dock shades away from that text, so a bright colour gets a paler dock.
function paint(accent: string | undefined) {
  if (!accent) return undefined;
  const { on } = accentColours(accent);
  return {
    '--stage': accent,
    '--on': on,
    '--shade': on === '#000000' ? '#fff' : '#000',
  } as CSSProperties;
}
export function FormEditor({
  workspaceId,
  formId,
}: {
  workspaceId: string;
  formId: string;
}) {
  const user = useAccountUser();
  const query = useQuery({
    queryKey: ['draft', user.id, workspaceId, formId],
    queryFn: ({ signal }) => fetchForm(workspaceId, formId, signal),
    staleTime: 1000,
    refetchOnWindowFocus: false,
  });
  // Until the form arrives, the screen takes the colour its cover had. The
  // list is forgotten once its page has gone, so read it on the way in.
  const cache = useQueryClient();
  const [tint] = useState(() =>
    paint(
      cache
        .getQueriesData<FormsPage>({
          queryKey: ['forms', user.id, workspaceId],
        })
        .flatMap(([, page]) => page?.forms ?? [])
        .find((form) => form.id === formId)?.accent,
    ),
  );
  if (query.isPending)
    return (
      <div className="stage" style={tint}>
        <p role="status">Opening your form…</p>
      </div>
    );
  if (query.isError)
    return (
      <div className="stage" style={tint}>
        <div className="stage-card">
          <div className="question-card editor-empty">
            <h2>This form didn’t load.</h2>
            <p role="alert">It’s safe. {query.error.message}</p>
            <p>
              <button
                type="button"
                className="button primary compact-button"
                onClick={() => void query.refetch()}
              >
                Try again
              </button>
            </p>
            <Link to="/workspaces/$workspaceId" params={{ workspaceId }}>
              Back to forms
            </Link>
          </div>
        </div>
      </div>
    );
  return <Editor key={query.data.id} snapshot={query.data} />;
}
// Clients see the workspace's name and, on Free, the Snapform badge. Until
// they load, the preview uses the same generic wording as the live form.
function WorkspacePreview({
  workspaceId,
  ...preview
}: {
  workspaceId: string;
  definition: FormSnapshot['definition'];
  onClose: () => void;
}) {
  const user = useAccountUser();
  const workspaces = useQuery({
    queryKey: ['workspaces', user.id],
    queryFn: ({ signal }) => fetchWorkspaces(signal),
  });
  const badge = useQuery({
    queryKey: ['badge', user.id, workspaceId],
    queryFn: ({ signal }) =>
      request(
        `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/billing`,
        { signal },
        badgeRequired,
      ),
  });
  return (
    <DraftPreview
      {...preview}
      business={workspaces.data?.find(({ id }) => id === workspaceId)?.name}
      badge={badge.data}
    />
  );
}
function Editor({ snapshot }: { snapshot: FormSnapshot }) {
  const { rules: initialRules, ...initialValues } = snapshot.definition;
  const [rules, setRules] = useState(initialRules);
  const [role, setRole] = useState(snapshot.role);
  const [publishing, setPublishing] = useState(false);
  const user = useAccountUser();
  const autosave = useDraftAutosave(snapshot, user.id);
  const ready = autosave.state !== null;
  const status = autosave.state?.status || 'saved';
  const saving = status === 'saving';
  const conflict = status === 'conflict';
  const revision = autosave.state?.record.revision || snapshot.revision;
  const [selected, setSelected] = useState<string | null>(
    snapshot.definition.pages[0].blocks[0]?.id || null,
  );
  const [activePageId, setActivePageId] = useState(
    snapshot.definition.pages[0].id,
  );
  const [previewOpen, setPreviewOpen] = useState(false);
  const [moveNote, setMoveNote] = useState('');
  const [emailOffer, setEmailOffer] = useState(false);
  const sheet = useRef<HTMLDialogElement>(null),
    pop = useRef<HTMLDivElement>(null),
    shareButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setMoveNote('');
    // Keep the question being edited in view in the row of questions.
    document
      .getElementById(`question-${selected}`)
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selected]);
  function openSettings() {
    if (!sheet.current?.open) sheet.current?.showModal();
  }
  const [loading, setLoading] = useState(false),
    [loadError, setLoadError] = useState('');
  const [backup, setBackup] = useState<typeof snapshot.definition | null>(null);
  const editable = can(role, 'forms.write');
  const [values, setValues] = useState(initialValues);
  // The newest values, before React renders them: saving and publishing read
  // these, and so does a second change made in the same event.
  const latest = useRef(values);
  function edit(change: Partial<typeof values>) {
    latest.current = { ...latest.current, ...change };
    setValues(latest.current);
  }
  // Replaces everything, so a setting the other copy lacks doesn't linger.
  function load({ rules, ...next }: FormDefinition) {
    latest.current = next;
    setValues(next);
    setRules(rules);
    setActivePageId(next.pages[0].id);
    setSelected(next.pages[0].blocks[0]?.id || null);
  }
  // Puts a whole form in the editor and keeps the owner's place in it when
  // that question is still there. `look` is the question to go to instead.
  function show({ rules, ...next }: FormDefinition, look?: string) {
    latest.current = next;
    setValues(next);
    setRules(rules);
    const ids = next.pages.flatMap((page) => page.blocks.map(({ id }) => id));
    setSelected(
      (at) => look ?? (at && ids.includes(at) ? at : (ids[0] ?? null)),
    );
  }
  // What Vicky last changed, offered for undo until the owner edits again.
  const [told, setTold] = useState<Told | null>(null);
  const formChanges = useFeatures()?.formChanges;
  const fresh =
    told?.after.rules === rules && told.after.pages === values.pages;
  autosave.capture.current = () => ({ ...latest.current, rules });
  const definition = { ...values, rules };
  const dirty = status !== 'saved';
  useEffect(() => {
    if (editable && ready) autosave.edit({ ...values, rules });
  }, [values, rules, editable, ready, autosave.edit]);
  const issues = publishingIssues(definition);
  const publication = usePublication({
    workspaceId: snapshot.workspaceId,
    formId: snapshot.id,
    editable: editable && ready && !conflict && status !== 'blocked',
    revision,
    dirty,
    onBusy: setPublishing,
    prepare: () =>
      preparePublication({ ...latest.current, rules }, autosave.flush, () =>
        fetchForm(snapshot.workspaceId, snapshot.id),
      ),
  });
  function showIssue({ targetId }: PublishingIssue) {
    pop.current?.togglePopover(false);
    const page = definition.pages.find((item) =>
      item.blocks.some((block) => block.id === targetId),
    );
    if (page && targetId) {
      setActivePageId(page.id);
      setSelected(targetId);
      return;
    }
    openSettings();
    requestAnimationFrame(() => {
      const summary = document.getElementById(`rule-${targetId}`);
      if (summary?.parentElement instanceof HTMLDetailsElement)
        summary.parentElement.open = true;
      summary?.focus();
    });
  }
  const blocks = definition.pages.flatMap((page) => page.blocks),
    block = blocks.find((item) => item.id === selected);
  const selectedPage = definition.pages.find((page) =>
    page.blocks.some((item) => item.id === selected),
  );
  const activePage =
    selectedPage ||
    definition.pages.find((page) => page.id === activePageId) ||
    definition.pages[0];
  function selectPage(id: string) {
    // Adding a page updates the form store before this render snapshot changes.
    if (!latest.current.pages.some((page) => page.id === id)) return;
    setActivePageId(id);
    setSelected(null);
  }
  const selectedIndex =
    selectedPage?.blocks.findIndex((item) => item.id === selected) ?? -1;
  const answerCount = blocks.filter((item) => 'required' in item).length;

  function update(block: Block) {
    edit({
      pages: latest.current.pages.map((page) => ({
        ...page,
        blocks: page.blocks.map((item) =>
          item.id === block.id ? block : item,
        ),
      })),
    });
  }
  function add(type: Block['type']) {
    const next = newBlock(type);
    const updated = insertQuestion(
      { ...latest.current, rules },
      activePage.id,
      selected,
      next,
    );
    if (!updated) return;
    edit({ pages: updated.pages });
    setSelected(next.id);
  }
  function replace(next: Block | null) {
    if (!block || !selectedPage) return;
    const at = selectedIndex,
      before = { ...latest.current, rules };
    edit({
      pages: latest.current.pages.map((page) => ({
        ...page,
        blocks: page.blocks.flatMap((item) =>
          item.id !== block.id ? [item] : next ? [next] : [],
        ),
      })),
    });
    // A delete says what went and offers it back, as Vicky's changes do.
    if (!next)
      setTold({
        before,
        after: { ...latest.current, rules },
        text: deletedNote(block),
        notes: [],
        ids: [],
        back: block.id,
      });
    // After a delete, the question before takes its place on screen.
    setSelected(
      (next || selectedPage.blocks[at - 1] || selectedPage.blocks[at + 1])
        ?.id || null,
    );
  }
  function move(direction: number) {
    if (!block) return;
    const trigger = document.activeElement;
    edit({
      pages: latest.current.pages.map((page) => {
        const index = page.blocks.findIndex((item) => item.id === block.id),
          next = index + direction;
        if (index < 0 || next < 0 || next >= page.blocks.length) return page;
        const reordered = [...page.blocks];
        [reordered[index], reordered[next]] = [
          reordered[next],
          reordered[index],
        ];
        return { ...page, blocks: reordered };
      }),
    });
    if (selectedPage)
      setMoveNote(
        `Moved ${direction < 0 ? 'earlier' : 'later'}, to position ${selectedIndex + direction + 1} of ${selectedPage.blocks.length}.`,
      );
    requestAnimationFrame(() => {
      if (trigger instanceof HTMLButtonElement && trigger.disabled)
        document.getElementById(`question-${block.id}`)?.focus();
    });
  }
  function moveToPage(pageId: string) {
    if (!block) return;
    const next = moveBlockToPage(definition, block.id, pageId);
    if (!next) return;
    const ruleIssues = (value: typeof definition) =>
      publishingIssues(value).filter(({ targetId }) =>
        value.rules.some((rule) => rule.id === targetId),
      ).length;
    const index = next.pages.findIndex((page) => page.id === pageId);
    edit({ pages: next.pages });
    setActivePageId(pageId);
    setMoveNote(
      `Moved to ${next.pages[index].title || `page ${index + 1}`}.` +
        (ruleIssues(next) > ruleIssues(definition)
          ? ' A rule now needs attention. Press Publish to review it.'
          : ''),
    );
  }
  function duplicate() {
    if (!block) return;
    const copy = duplicateBlock(block);
    const updated = insertQuestion(
      { ...latest.current, rules },
      activePage.id,
      selected,
      copy,
    );
    if (!updated) return;
    edit({ pages: updated.pages });
    setSelected(copy.id);
  }
  async function loadSaved() {
    setLoading(true);
    setLoadError('');
    try {
      const saved = await fetchForm(snapshot.workspaceId, snapshot.id);
      setBackup(structuredClone(definition));
      load(saved.definition);
      setRole(saved.role);
      if (!autosave.accept(saved.revision, saved.definition))
        throw new Error('Please wait for the current save, then try again.');
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : 'Couldn’t load the saved version.',
      );
    } finally {
      setLoading(false);
    }
  }
  const phase =
    publication.phase.kind === 'publish' ? publication.phase.state : 'idle';
  const state = publication.status || 'draft';
  const reason = publishReason(
    issues.length,
    conflict
      ? 'conflict'
      : status === 'blocked'
        ? 'blocked'
        : dirty
          ? 'saving'
          : 'saved',
  );
  const share = opensShare(state, phase, reason),
    live = publication.publication?.active,
    goLabel = publishLabel(state, phase);
  // A question becomes any kind that still fits the form's limits.
  const full =
    block && 'required' in block
      ? blocks.length - answerCount >= 100
      : answerCount >= 50;
  return (
    <form
      className="stage"
      style={paint(values.accent)}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void autosave.flush();
      }}
    >
      <h1 className="visually-hidden">Form editor</h1>
      <fieldset disabled={publishing || loading || (editable && !ready)}>
        <header className="stage-bar">
          <Link
            to="/workspaces/$workspaceId"
            params={{ workspaceId: snapshot.workspaceId }}
            aria-label="Back to forms"
            viewTransition
          >
            <svg
              width="10"
              height="17"
              viewBox="0 0 10 17"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M8.5 1.5l-7 7 7 7" />
            </svg>
          </Link>
          <div>
            <input
              aria-label="Form name"
              placeholder="Untitled form"
              maxLength={120}
              readOnly={!editable}
              value={values.title}
              onChange={(event) => edit({ title: event.target.value })}
            />
            <p
              role="status"
              className="save-status"
              data-revision={revision}
              // Saving is no concern of someone who can only look.
              hidden={!editable}
            >
              {!ready && editable
                ? 'Preparing local recovery…'
                : saving
                  ? 'Saving…'
                  : conflict
                    ? 'This form changed elsewhere. Your edits are kept here.'
                    : status === 'blocked'
                      ? 'Saving paused. Review the message below.'
                      : status === 'offline'
                        ? autosave.state?.buffered
                          ? 'Saved on this device. It’ll sync when you’re back online.'
                          : 'Not saved yet. Keep this tab open.'
                        : dirty
                          ? 'Saving…'
                          : 'All changes saved'}
            </p>
          </div>
          {/* Keeps Enter in a field as "save now"; Publish is never a submit.
              It shows only when a save did not get through. */}
          {editable && (
            <button
              type="submit"
              hidden={status !== 'offline'}
              disabled={!dirty || conflict || saving || status === 'blocked'}
            >
              Save now
            </button>
          )}
          {(editable || share) && !(live && goLabel === 'Share') && (
            <button
              type="button"
              className="stage-go"
              popoverTarget={share ? 'share' : undefined}
              disabled={
                !share &&
                (!publication.editable ||
                  publication.query.isPending ||
                  phase === 'running' ||
                  (publication.phase.kind === 'stop' &&
                    publication.phase.state !== 'idle'))
              }
              onClick={
                share
                  ? undefined
                  : ({ currentTarget: pill }) => {
                      const first = !publication.publication;
                      // The panel says how it went, and holds the link.
                      void publication.run('publish').then((done) => {
                        if (done && first) setEmailOffer(true);
                        // Once the button is live again the panel opens from
                        // it, so Escape hands focus back to it.
                        requestAnimationFrame(() => {
                          (shareButton.current ?? pill).focus();
                          pop.current?.togglePopover(true);
                          pop.current?.querySelector('button')?.focus();
                        });
                      });
                    }
              }
            >
              {goLabel}
            </button>
          )}
          <button type="button" onClick={openSettings}>
            Settings
          </button>
          {/* Once a form is live, Share never moves: Publish comes and goes
              to its left. */}
          {live && (
            <button
              ref={shareButton}
              type="button"
              className="stage-share"
              popoverTarget="share"
            >
              Share
            </button>
          )}
        </header>
        <div className="stage-note">
          {(autosave.storageWarning || autosave.state?.storageError) && (
            <p role="alert" className="request-error">
              {autosave.storageWarning ||
                'Local recovery is unavailable. Keep this tab open until all changes are saved.'}
            </p>
          )}
          {/* Offline, the line under the name and "Save now" already say it. */}
          {autosave.state?.message && status !== 'offline' && (
            <p role="alert" className="request-error">
              {autosave.state.message}
            </p>
          )}
          {(conflict || status === 'blocked') && (
            <DraftRecovery
              loading={loading || saving}
              onReload={() => void loadSaved()}
            />
          )}
          {!editable && (
            <p>
              You can look but not edit. An owner or editor can make changes.
            </p>
          )}
          {autosave.recoveries.length > 0 && (
            <section aria-label="Local recovery">
              <h2>Edits found on this device</h2>
              <p>
                Review a local copy before replacing your saved form. Older
                copies may need conflict review.
              </p>
              <ul className="local-recovery-list">
                {autosave.recoveries.map((record) => (
                  <li key={record.editorId}>
                    <button
                      className="local-recovery-button"
                      type="button"
                      disabled={saving || loading}
                      onClick={() => {
                        load(record.definition);
                        void autosave.recover(record);
                      }}
                    >
                      <span>
                        Recover local edit:{' '}
                        {record.definition.title || 'Untitled form'}
                      </span>
                      <time dateTime={new Date(record.updatedAt).toISOString()}>
                        Edited locally{' '}
                        {new Date(record.updatedAt).toLocaleString()}
                      </time>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {/* One way back at a time: a newer change brings its own Undo. */}
          {(backup || autosave.state?.record.backup) && !(told && fresh) && (
            <button
              className="text-button"
              type="button"
              disabled={saving || loading}
              onClick={() => {
                const previous = backup || autosave.state?.record.backup;
                if (!previous) return;
                load(previous);
                setBackup(null);
              }}
            >
              Restore previous edit
            </button>
          )}
          {loadError && (
            <p role="alert" className="request-error">
              {loadError}
            </p>
          )}
          {told && fresh && (
            <div role="status">
              <p>
                {told.text || 'Nothing changed.'}{' '}
                {told.text && (
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => {
                      show(told.before, told.back);
                      setTold(null);
                    }}
                  >
                    Undo
                  </button>
                )}
              </p>
              {told.notes.map((note) => (
                <p key={note.text}>{note.text}</p>
              ))}
            </div>
          )}
        </div>
        <div className="stage-card" key={block?.id}>
          {block ? (
            <fieldset disabled={!editable}>
              <BlockInspector
                block={block}
                onChange={update}
                workspaceId={snapshot.workspaceId}
              >
                {editable && (
                  <>
                    <div className="field move-page-field">
                      <label htmlFor="question-kind">Kind</label>
                      <select
                        id="question-kind"
                        value={block.type}
                        onChange={(event) =>
                          replace(
                            changeKind(
                              block,
                              event.target.value as Block['type'],
                            ),
                          )
                        }
                      >
                        {Object.entries(blockNames).map(([value, label]) => (
                          <option
                            key={value}
                            value={value}
                            disabled={
                              full &&
                              (value === 'heading' || value === 'help') ===
                                'required' in block
                            }
                          >
                            {value === 'acknowledgment' ? 'Consent' : label}
                          </option>
                        ))}
                      </select>
                    </div>
                    {definition.pages.length > 1 && selectedPage && (
                      <div className="field move-page-field">
                        <label htmlFor="move-question-page">Page</label>
                        <select
                          id="move-question-page"
                          value={selectedPage.id}
                          onChange={(event) => moveToPage(event.target.value)}
                        >
                          {definition.pages.map((page) => (
                            <option key={page.id} value={page.id}>
                              {page.title || 'Untitled page'}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div className="page-actions">
                      <button
                        className="text-button"
                        type="button"
                        disabled={selectedIndex <= 0}
                        onClick={() => move(-1)}
                      >
                        Move earlier
                      </button>
                      <button
                        className="text-button"
                        type="button"
                        disabled={
                          !selectedPage ||
                          selectedIndex >= selectedPage.blocks.length - 1
                        }
                        onClick={() => move(1)}
                      >
                        Move later
                      </button>
                      <button
                        className="text-button"
                        type="button"
                        onClick={duplicate}
                        disabled={
                          'required' in block
                            ? answerCount >= 50
                            : blocks.length - answerCount >= 100
                        }
                      >
                        Duplicate
                      </button>
                      <button
                        className="text-button danger-text"
                        type="button"
                        onClick={() => replace(null)}
                      >
                        Delete question
                      </button>
                    </div>
                    <p role="status" className="move-note">
                      {moveNote}
                    </p>
                  </>
                )}
              </BlockInspector>
            </fieldset>
          ) : (
            <div className="question-card editor-empty">
              <h2>
                {activePage.blocks.length
                  ? 'Choose a question to edit.'
                  : 'What would you like to ask?'}
              </h2>
              <p>
                {activePage.blocks.length
                  ? 'Pick one from the row below.'
                  : 'Press + to write the first question. Your changes save as you go.'}
              </p>
            </div>
          )}
        </div>
        <nav className="dock" aria-label="Questions">
          {editable && formChanges && (
            <button
              type="button"
              className="ask"
              aria-label="Ask Vicky for a change"
              onClick={() =>
                (
                  document.getElementById('ask') as HTMLDialogElement
                ).showModal()
              }
            >
              <svg viewBox="35 78 180 180" aria-hidden="true">
                <use href="/vicky/perch.svg#ready" />
              </svg>
            </button>
          )}
          <button
            type="button"
            aria-label="Preview"
            onClick={() => setPreviewOpen(true)}
          >
            <svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true">
              <path d="M1 1.5v13l12-6.5z" fill="currentColor" />
            </svg>
          </button>
          <ol>
            {definition.pages.map((page, at) =>
              page.blocks.map((item, index) => (
                <li
                  key={item.id}
                  data-break={at > 0 && index === 0 ? '' : undefined}
                >
                  <button
                    id={`question-${item.id}`}
                    type="button"
                    aria-current={selected === item.id ? 'true' : undefined}
                    data-new={
                      fresh && told.ids.includes(item.id) ? '' : undefined
                    }
                    onClick={() => {
                      setActivePageId(page.id);
                      setSelected(item.id);
                    }}
                  >
                    <span>{blockCaption(item)}</span>
                  </button>
                </li>
              )),
            )}
          </ol>
          {editable && (
            <button
              type="button"
              aria-label="Add a question"
              disabled={answerCount >= 50}
              onClick={() => add('short-text')}
            >
              +
            </button>
          )}
        </nav>
        {editable && formChanges && (
          <AskVicky
            workspaceId={snapshot.workspaceId}
            current={() => ({ ...latest.current, rules })}
            show={show}
            onDone={(next) => {
              show(next.after, next.ids[0]);
              setTold(next);
            }}
          />
        )}
        <dialog
          ref={sheet}
          className="sheet"
          aria-label="Settings"
          {...{ closedby: 'any' }}
        >
          <div className="settings-actions">
            <h2>Settings</h2>
            <button
              type="button"
              className="button primary compact-button"
              onClick={() => sheet.current?.close()}
            >
              Done
            </button>
          </div>
          <FormSettings
            definition={definition}
            editable={editable}
            onChange={(settings) => {
              const {
                description,
                presentation,
                accent,
                endings,
                defaultEndingId,
              } = settings;
              edit({
                description,
                presentation,
                accent,
                endings,
                defaultEndingId,
              });
            }}
          />
          <RuleControls
            definition={definition}
            editable={editable}
            issues={issues}
            onChange={setRules}
          />
          <PageControls
            definition={definition}
            pageId={activePage.id}
            editable={editable}
            onChange={(pages) => edit({ pages })}
            onSelect={selectPage}
          />
        </dialog>
        <div ref={pop} id="share" popover="auto" className="menu stage-pop">
          <PublicationControls
            publication={publication}
            issues={issues}
            note={reason}
            onIssue={showIssue}
            emailOffer={emailOffer ? { owner: role === 'owner' } : null}
          />
        </div>
        {previewOpen && (
          <WorkspacePreview
            workspaceId={snapshot.workspaceId}
            definition={definition}
            onClose={() => setPreviewOpen(false)}
          />
        )}
      </fieldset>
    </form>
  );
}
