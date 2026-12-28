import { useState, useRef, useEffect } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { can } from '@snapform/contracts/workspace';
import {
  formatRelativeTime,
  readableAnswer,
} from '@snapform/contracts/response-display';
import type { ResponsePage } from '@snapform/contracts/responses';
import { hasFileQuestion } from '@snapform/contracts/uploads';
import { useAccountUser } from '../auth/AccountLayout';
import { DeletionControl } from '../deletion/DeletionControl';
import { responseReference } from '../intake/reference';
import { fetchResponses, fetchResponse, responseExportPath } from './api';
import { readAnswers, wholeWords } from './answers';
import { EmailNotifications } from './EmailNotifications';
import { ResponseFiles, useResponseFiles } from './ResponseFiles';
import { WebhookSettings } from './WebhookSettings';
import './responses.css';
// In the reader's own style, as answers that are dates are.
const dates = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'long',
  timeStyle: 'short',
});
const nameless = 'No name given';
type Row = ResponsePage['responses'][number];
// Per-browser read state: response IDs only, never answers. null means
// storage is unavailable, so no row is marked new rather than every row.
function useOpenedResponses(key: string, openedId?: string) {
  const [opened, setOpened] = useState<ReadonlySet<string> | null>(null);
  useEffect(() => {
    let ids: string[];
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
      ids = Array.isArray(stored)
        ? stored.filter((id): id is string => typeof id === 'string')
        : [];
      if (openedId && !ids.includes(openedId)) {
        ids = [openedId, ...ids].slice(0, 500);
        localStorage.setItem(key, JSON.stringify(ids));
      }
    } catch {
      setOpened(null);
      return;
    }
    setOpened(new Set(ids));
  }, [key, openedId]);
  return opened;
}
function ExportCsv({
  workspaceId,
  formId,
  versions,
}: {
  workspaceId: string;
  formId: string;
  versions: ResponsePage['versions'];
}) {
  const [chosen, setChosen] = useState<string>();
  const version = versions.find((item) => item.id === chosen) ?? versions[0];
  return (
    <>
      {versions.length > 1 && (
        <label>
          <span className="visually-hidden">Version to export</span>
          <select
            value={version.id}
            onChange={(event) => setChosen(event.target.value)}
          >
            {versions.map((item, index) => (
              <option key={item.id} value={item.id}>
                Version {item.number}
                {index === 0 ? ' (latest)' : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      <a
        className="text-button"
        href={responseExportPath(workspaceId, formId, version.id)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Export CSV (opens in a new tab)"
      >
        Export CSV
      </a>
    </>
  );
}
// One person: what they said, the few answers that decide the reply, and the
// rest behind a button. Their words show at once, from the list.
function Person({
  workspaceId,
  formId,
  id,
  row,
  owner,
  answers,
  versioned,
  picked,
}: {
  workspaceId: string;
  formId: string;
  id: string;
  row?: Row;
  owner: boolean;
  /** They may reply to enquiries, so a waiting person links to Today. */
  answers: boolean;
  versioned: boolean;
  /** They pressed this name, so reading starts at the heading. */
  picked: boolean;
}) {
  const user = useAccountUser();
  const [open, setOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (picked) heading.current?.focus({ preventScroll: true });
  }, [picked]);
  const detail = useQuery({
    queryKey: ['response', user.id, workspaceId, formId, id],
    queryFn: ({ signal }) => fetchResponse(workspaceId, formId, id, signal),
  });
  const data = detail.data;
  const files = useResponseFiles(
    user.id,
    workspaceId,
    formId,
    id,
    open && Boolean(data && hasFileQuestion(data.definition)),
  );
  const read = data && readAnswers(data.definition, data.answers),
    name = (read ? read.name : row?.respondent) ?? nameless,
    quote = read ? read.quote : wholeWords(row?.preview ?? null),
    at = data?.submittedAt ?? row?.submittedAt;
  if (!at)
    return detail.isError ? (
      <p role="alert">{detail.error.message}</p>
    ) : (
      <p role="status">Opening their answers…</p>
    );
  const answer = (field: (typeof read & object)['top'][number]) =>
    data && readableAnswer(field, data.answers[field.id]);
  return (
    <article className="people-one">
      <p className="people-over">
        {quote && `${name} · `}
        <time dateTime={at} title={dates.format(new Date(at))}>
          {formatRelativeTime(at, Date.now())}
        </time>
        {row?.deletionPending && ' · Scheduled for deletion'}
      </p>
      <h1
        ref={heading}
        tabIndex={-1}
        dir="auto"
        data-long={quote && quote.length > 56 ? '' : undefined}
      >
        {quote ? `“${quote}”` : name}
      </h1>
      {detail.isError ? (
        <p role="alert">
          {detail.error.message}{' '}
          <button className="text-button" onClick={() => void detail.refetch()}>
            Try again
          </button>
        </p>
      ) : (
        read &&
        data && (
          <>
            {(read.top.length > 0 || read.outcome) && (
              <dl className="people-top">
                {read.top.map((field) => (
                  <div key={field.id}>
                    <dt>{field.label}</dt>
                    <dd dir="auto">{answer(field)}</dd>
                  </div>
                ))}
                {read.outcome && (
                  <div>
                    <dt>Ending shown</dt>
                    <dd>{read.outcome}</dd>
                  </div>
                )}
              </dl>
            )}
            <div className="people-acts">
              {answers && row?.waiting && (
                <Link
                  className="button primary compact-button"
                  to="/workspaces/$workspaceId/today"
                  params={{ workspaceId }}
                  search={{ person: id }}
                >
                  {/* A long name stays in the heading. */}
                  {read.name && name.length < 21 ? `Reply to ${name}` : 'Reply'}
                </Link>
              )}
              <button
                type="button"
                className="people-more"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
              >
                {read.rest.length ? 'More answers' : 'Details'}
              </button>
            </div>
            {open && (
              <div className="people-card">
                <dl>
                  {read.rest.map((field) => (
                    <div key={field.id}>
                      <dt>{field.label}</dt>
                      <dd dir="auto">
                        {field.type === 'file' ? (
                          <ResponseFiles
                            answer={data.answers[field.id]}
                            files={files.data}
                            failed={files.isError}
                            path={{ workspaceId, formId, responseId: id }}
                          />
                        ) : (
                          answer(field)
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p>
                  Received {dates.format(new Date(at))}
                  {versioned && `, from version ${data.version}`}. Reference{' '}
                  {responseReference(id)}.
                </p>
                {owner && (
                  <DeletionControl
                    userId={user.id}
                    workspaceId={workspaceId}
                    target={{ kind: 'response', targetId: id }}
                    confirmation="DELETE"
                    role="owner"
                  />
                )}
              </div>
            )}
          </>
        )
      )}
    </article>
  );
}
export function ResponseInbox({
  workspaceId,
  formId,
  selected,
}: {
  workspaceId: string;
  formId: string;
  selected?: string;
}) {
  const user = useAccountUser();
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors.at(-1);
  // The names stay while an older or newer page of them is fetched.
  const page = useQuery({
    queryKey: ['responses', user.id, workspaceId, formId, cursor],
    queryFn: ({ signal }) =>
      fetchResponses(workspaceId, formId, cursor, signal),
    placeholderData: (previous) => previous,
  });
  const list = page.data?.responses ?? [];
  // The newest person is in front until a name is pressed. On an older page it
  // is someone from that page, so the names and the answers stay together.
  const shown =
    selected &&
    (cursors.length === 1 || list.some((row) => row.id === selected))
      ? selected
      : list[0]?.id;
  const opened = useOpenedResponses(
    `snapform:opened-responses:${user.id}:${workspaceId}:${formId}`,
    shown,
  );
  const sheet = useRef<HTMLDialogElement>(null);
  const [tools, setTools] = useState(false);
  const to = { workspaceId, formId };
  if (!page.data)
    return (
      <div className="workspace-home people">
        {page.isError ? (
          <div className="people-none">
            <h1>The answers didn’t load.</h1>
            <p role="alert">They’re safe. {page.error.message}</p>
            <button
              className="button primary"
              onClick={() => void page.refetch()}
            >
              Try again
            </button>
          </div>
        ) : (
          <p role="status">Loading answers…</p>
        )}
      </div>
    );
  const { role, versions, nextCursor } = page.data,
    manage = can(role, 'integrations.manage');
  const turn = (next: (string | undefined)[]) =>
    page.isPlaceholderData || setCursors(next);
  return (
    <div className="workspace-home people">
      {shown ? (
        <>
          <div className="people-names">
            <Link to="/workspaces/$workspaceId/forms/$formId" params={to}>
              {page.data.title || 'Untitled form'}
            </Link>
            <nav aria-label="Who answered">
              {list.map((row) => (
                <Link
                  key={row.id}
                  to="/workspaces/$workspaceId/responses/$formId"
                  params={to}
                  search={{ response: row.id }}
                  aria-current={shown === row.id ? 'page' : undefined}
                >
                  <span>
                    {row.respondent ??
                      formatRelativeTime(row.submittedAt, Date.now())}
                  </span>
                  {opened && !opened.has(row.id) && shown !== row.id && (
                    <i>New</i>
                  )}
                </Link>
              ))}
            </nav>
            {(cursors.length > 1 || nextCursor) && (
              <nav className="pagination" aria-label="Answer pages">
                <button
                  className="text-button"
                  disabled={cursors.length === 1}
                  onClick={() => turn(cursors.slice(0, -1))}
                >
                  ← Newer
                </button>
                <button
                  className="text-button"
                  disabled={!nextCursor}
                  onClick={() => turn([...cursors, nextCursor ?? undefined])}
                >
                  Older →
                </button>
              </nav>
            )}
          </div>
          <Person
            key={shown}
            workspaceId={workspaceId}
            formId={formId}
            id={shown}
            row={list.find((row) => row.id === shown)}
            owner={role === 'owner'}
            answers={can(role, 'enquiries.answer')}
            versioned={versions.length > 1}
            picked={Boolean(selected)}
          />
        </>
      ) : (
        <div className="people-none">
          <h1>No answers yet.</h1>
          <p>Share your form and each person’s answers will land here.</p>
          <Link
            className="button primary compact-button"
            to="/workspaces/$workspaceId/forms/$formId"
            params={to}
          >
            Open form to share
          </Link>
        </div>
      )}
      <div className="people-tools">
        {shown && versions.length > 0 && can(role, 'responses.export') && (
          <ExportCsv
            key={versions[0].id}
            workspaceId={workspaceId}
            formId={formId}
            versions={versions}
          />
        )}
        <button
          type="button"
          className="text-button"
          onClick={() => {
            setTools(true);
            sheet.current?.showModal();
          }}
        >
          Notifications
        </button>
      </div>
      <dialog
        ref={sheet}
        className="sheet"
        aria-label="Notifications and webhooks"
        {...{ closedby: 'any' }}
      >
        <div className="settings-actions">
          <h2>Notifications</h2>
          <button
            type="button"
            className="button primary compact-button"
            onClick={() => sheet.current?.close()}
          >
            Done
          </button>
        </div>
        {tools && (
          <>
            <EmailNotifications
              workspaceId={workspaceId}
              formId={formId}
              userId={user.id}
              canManage={manage}
            />
            {manage && (
              <WebhookSettings
                workspaceId={workspaceId}
                formId={formId}
                userId={user.id}
              />
            )}
          </>
        )}
      </dialog>
    </div>
  );
}
