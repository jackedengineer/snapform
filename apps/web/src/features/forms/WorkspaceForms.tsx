import { useRef, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  formListResponseLimit,
  type CreateForm,
} from '@snapform/contracts/draft';
import { can } from '@snapform/contracts/workspace';
import { useAccountUser } from '../auth/AccountLayout';
import { fetchForms, createFormRequest, FormRequestError } from './api';
import { newBlankDefinition } from './new-form';
import { starters, newStarterDefinition, type StarterId } from './starters';
import { DescribeForm } from './DescribeForm';
import { useFeatures } from '../workspaces/use-features';
import { RetentionSettings } from './RetentionSettings';
import './retention.css';
import {
  DeletionControl,
  useDeletionStatus,
} from '../deletion/DeletionControl';
import { WorkspaceDeleted } from '../deletion/WorkspaceDeleted';
import { LimitNotice } from '../billing/UsageMeter';
import './shelf.css';
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const counts = new Intl.NumberFormat('en');
const units = [
  ['year', 31536000],
  ['month', 2592000],
  ['week', 604800],
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
] as const;
export function updatedAgo(value: string, now = Date.now()) {
  const seconds = (Date.parse(value) - now) / 1000;
  for (const [unit, size] of units)
    if (Math.abs(seconds) >= size)
      return relative.format(Math.round(seconds / size), unit);
  return 'just now';
}
function answers(count: number) {
  if (!count) return 'No answers yet';
  if (count >= formListResponseLimit)
    return `${counts.format(formListResponseLimit)}+ answers`;
  return `${counts.format(count)} ${count === 1 ? 'answer' : 'answers'}`;
}
export function WorkspaceForms({ workspaceId }: { workspaceId: string }) {
  const user = useAccountUser(),
    navigate = useNavigate();
  const cache = useQueryClient();
  const [dataOpen, setDataOpen] = useState(false);
  // The cover that was pressed grows into the editor.
  const [opened, setOpened] = useState('');
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors.at(-1);
  const query = useQuery({
    queryKey: ['forms', user.id, workspaceId, cursor],
    queryFn: ({ signal }) => fetchForms(workspaceId, cursor, signal),
  });
  const missing =
    query.isError &&
    query.error instanceof FormRequestError &&
    query.error.code === 'not-found';
  const deletion = useDeletionStatus(
    user.id,
    workspaceId,
    { kind: 'workspace', targetId: workspaceId },
    query.data?.workspace.role === 'owner' || missing,
  );
  const blocksWrites =
    query.data?.workspace.role === 'owner' &&
    (!deletion.isSuccess ||
      deletion.data?.state === 'scheduled' ||
      deletion.data?.state === 'purging' ||
      deletion.data?.state === 'deleted');
  const deletionPending =
    deletion.data?.state === 'scheduled' || deletion.data?.state === 'purging';
  const pending = useRef<CreateForm | null>(null),
    busy = useRef(false);
  const mutation = useMutation({
    mutationFn: (input: CreateForm) => createFormRequest(workspaceId, input),
  });
  const features = useFeatures();
  const role = query.data?.workspace.role,
    canWrite = !!role && can(role, 'forms.write'),
    locked = mutation.isPending || mutation.isError || blocksWrites;
  // Starting without Vicky sits last among the ways to begin.
  const blank = (
    <button
      type="button"
      className="chip"
      disabled={locked}
      onClick={() => void create()}
    >
      {mutation.isPending ? 'Creating…' : 'Blank form'}
    </button>
  );
  async function create(starter?: StarterId) {
    if (busy.current || blocksWrites) return;
    busy.current = true;
    pending.current ||= {
      id: crypto.randomUUID(),
      definition: starter
        ? newStarterDefinition(starter)
        : newBlankDefinition(),
    };
    try {
      const form = await mutation.mutateAsync(pending.current);
      cache.setQueryData(['draft', user.id, workspaceId, form.id], form);
      await navigate({
        to: '/workspaces/$workspaceId/forms/$formId',
        params: { workspaceId, formId: form.id },
      });
    } catch {
      /* The mutation keeps its visible error and the same creation identity. */
    } finally {
      busy.current = false;
    }
  }
  return (
    <div className="workspace-home shelf-page">
      {deletion.data?.state === 'deleted' ? (
        <WorkspaceDeleted receipt={deletion.data} />
      ) : query.isPending ? (
        <p role="status" className="shelf-wait">
          Loading your forms…
        </p>
      ) : query.isError ? (
        <div className="workspace-empty">
          <h1>Let’s reconnect.</h1>
          <p role="alert">{query.error.message}</p>
          <button className="text-button" onClick={() => void query.refetch()}>
            Try again
          </button>
        </div>
      ) : (
        <>
          {role === 'owner' && deletion.isError && !dataOpen && (
            <p role="alert" className="request-error">
              We couldn’t confirm this workspace is ready for new forms. Your
              existing forms are still available.{' '}
              <button
                type="button"
                className="text-button"
                disabled={deletion.isFetching}
                onClick={() => void deletion.refetch()}
              >
                Retry workspace check
              </button>
            </p>
          )}
          {deletionPending && (
            <p role="status" className="deletion-status">
              Workspace deletion is scheduled. Collection and changes are
              stopped. <a href="#workspace-data-title">View deletion status</a>.
            </p>
          )}
          {mutation.isError && (
            <p role="alert" className="request-error">
              {mutation.error.message}{' '}
              <button
                type="button"
                className="text-button"
                onClick={() => void create()}
              >
                Retry creating the same form
              </button>
            </p>
          )}
          <LimitNotice workspaceId={workspaceId} />
          {!canWrite ? (
            <h1 className="ask">Forms</h1>
          ) : features?.formBuilding ? (
            <DescribeForm
              workspaceId={workspaceId}
              disabled={!!blocksWrites}
              save={async (definition) => {
                const form = await createFormRequest(workspaceId, {
                  id: crypto.randomUUID(),
                  definition,
                });
                cache.setQueryData(
                  ['draft', user.id, workspaceId, form.id],
                  form,
                );
                void cache.invalidateQueries({
                  queryKey: ['forms', user.id, workspaceId],
                });
                return form.id;
              }}
              open={(formId) =>
                void navigate({
                  to: '/workspaces/$workspaceId/forms/$formId',
                  params: { workspaceId, formId },
                })
              }
            >
              {blank}
            </DescribeForm>
          ) : (
            <>
              <h1 className="ask">What do you need to know?</h1>
              <div className="ask-row">
                {starters.map((starter) => (
                  <button
                    type="button"
                    className="chip"
                    key={starter.id}
                    disabled={locked}
                    onClick={() => void create(starter.id)}
                  >
                    {starter.chip}
                  </button>
                ))}
                {blank}
              </div>
            </>
          )}
          {query.data.forms.length === 0 ? (
            <p className="shelf-wait">
              {canWrite
                ? 'Your forms will sit here.'
                : 'An owner or editor can add your first form.'}
            </p>
          ) : (
            <ul className="shelf">
              {query.data.forms.map((form) => {
                const name = form.title.trim() || 'Untitled form',
                  count =
                    (form.status === 'stopped' ? 'Stopped · ' : '') +
                    answers(form.responseCount);
                return (
                  <li key={form.id}>
                    <Link
                      className="cover"
                      style={{
                        background: form.accent,
                        viewTransitionName:
                          opened === form.id ? 'stage' : undefined,
                      }}
                      to="/workspaces/$workspaceId/forms/$formId"
                      params={{ workspaceId, formId: form.id }}
                      viewTransition
                      onClick={() => setOpened(form.id)}
                      aria-label={`Open ${name}`}
                      title={`Updated ${updatedAgo(form.updatedAt)}`}
                    >
                      <span aria-hidden="true">
                        <span>
                          {form.cover?.label.trim() || 'No questions yet'}
                        </span>
                        {form.cover &&
                          (form.cover.options.length
                            ? form.cover.options
                            : ['They’ll type here']
                          ).map((option, at) => <b key={at}>{option}</b>)}
                      </span>
                    </Link>
                    <div>
                      <h2>{name}</h2>
                      {form.status === 'draft' ? (
                        <span>Draft</span>
                      ) : (
                        <Link
                          to="/workspaces/$workspaceId/responses/$formId"
                          params={{ workspaceId, formId: form.id }}
                          aria-label={`${count} for ${name}`}
                        >
                          {count}
                        </Link>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {(cursors.length > 1 || query.data.nextCursor) && (
            <nav className="pagination" aria-label="Form pages">
              <button
                className="text-button"
                disabled={cursors.length === 1}
                onClick={() => setCursors((previous) => previous.slice(0, -1))}
              >
                ← Newer
              </button>
              <button
                className="text-button"
                disabled={!query.data.nextCursor}
                onClick={() =>
                  setCursors((previous) => [
                    ...previous,
                    query.data.nextCursor || undefined,
                  ])
                }
              >
                Older →
              </button>
            </nav>
          )}
          <details
            className="workspace-data-settings"
            onToggle={(event) => setDataOpen(event.currentTarget.open)}
          >
            <summary id="workspace-data-title">Data and privacy</summary>
            {dataOpen && (
              <>
                <RetentionSettings
                  key={`${user.id}:${workspaceId}`}
                  workspaceId={workspaceId}
                  userId={user.id}
                  blocked={blocksWrites}
                />
                {query.data.workspace.role === 'owner' && (
                  <DeletionControl
                    key={`workspace-deletion:${workspaceId}`}
                    userId={user.id}
                    workspaceId={workspaceId}
                    target={{ kind: 'workspace', targetId: workspaceId }}
                    confirmation={query.data.workspace.name}
                    role={query.data.workspace.role}
                  />
                )}
              </>
            )}
          </details>
        </>
      )}
    </div>
  );
}
