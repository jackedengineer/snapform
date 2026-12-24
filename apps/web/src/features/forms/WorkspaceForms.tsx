import { useRef, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  formListResponseLimit,
  type CreateForm,
  type FormStatus,
} from '@snapform/contracts/draft';
import { can } from '@snapform/contracts/workspace';
import { useAccountUser } from '../auth/AccountLayout';
import { fetchForms, createFormRequest, FormRequestError } from './api';
import { newBlankDefinition } from './new-form';
import { starters, newStarterDefinition, type StarterId } from './starters';
import { DescribeForm } from './DescribeForm';
import { formBuildingAvailable } from './form-building';
import { RetentionSettings } from './RetentionSettings';
import './retention.css';
import {
  DeletionControl,
  useDeletionStatus,
} from '../deletion/DeletionControl';
import { WorkspaceDeleted } from '../deletion/WorkspaceDeleted';
import { WorkspaceNav } from '../today/WorkspaceNav';
import { UsageMeter } from '../billing/UsageMeter';
const dates = new Intl.DateTimeFormat('en', { dateStyle: 'medium' });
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
const statusNames: Record<FormStatus, string> = {
  draft: 'Draft',
  live: 'Live',
  stopped: 'Stopped',
};
function responseLabel(count: number) {
  if (count >= formListResponseLimit)
    return `${counts.format(formListResponseLimit)}+ responses`;
  return `${counts.format(count)} ${count === 1 ? 'response' : 'responses'}`;
}
export function WorkspaceForms({ workspaceId }: { workspaceId: string }) {
  const user = useAccountUser(),
    navigate = useNavigate();
  const cache = useQueryClient();
  const [dataOpen, setDataOpen] = useState(false);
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
  const building = useQuery({
    queryKey: ['features'],
    queryFn: formBuildingAvailable,
    staleTime: 5 * 60 * 1000,
  });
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
    <div className="workspace-home">
      <WorkspaceNav workspaceId={workspaceId} />
      {deletion.data?.state === 'deleted' ? (
        <WorkspaceDeleted receipt={deletion.data} />
      ) : query.isPending ? (
        <p role="status">Loading your forms…</p>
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
          <div className="workspace-heading">
            <div>
              <div className="workspace-title-row">
                <h1>{query.data.workspace.name}</h1>
                {query.data.workspace.role !== 'owner' && (
                  <span className="role-badge">
                    {query.data.workspace.role === 'editor'
                      ? 'Editor'
                      : 'Viewer'}
                  </span>
                )}
              </div>
              <p className="intro-copy">
                Start with a question. Turn the answers into your next step.
              </p>
            </div>
            <div className="workspace-heading-actions">
              <Link
                className="button secondary compact-button"
                to="/workspaces/$workspaceId/team"
                params={{ workspaceId }}
              >
                Team
              </Link>
              {can(query.data.workspace.role, 'forms.write') && (
                <button
                  className="button primary compact-button"
                  disabled={
                    mutation.isPending || mutation.isError || blocksWrites
                  }
                  onClick={() => void create()}
                >
                  {mutation.isPending ? 'Creating…' : 'Blank form'}
                  <span aria-hidden="true">+</span>
                </button>
              )}
            </div>
          </div>
          <UsageMeter workspaceId={workspaceId} />
          {query.data.workspace.role === 'owner' &&
            deletion.isError &&
            !dataOpen && (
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
          {can(query.data.workspace.role, 'forms.write') &&
            building.data === true && (
              <DescribeForm
                workspaceId={workspaceId}
                disabled={blocksWrites}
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
              />
            )}
          {can(query.data.workspace.role, 'forms.write') && (
            <section className="form-starters" aria-labelledby="starter-title">
              <div className="starter-heading">
                <h2 id="starter-title">A head start, if you need one.</h2>
                <p>Useful questions. All yours to change.</p>
              </div>
              <div className="starter-list">
                {starters.map((starter) => (
                  <button
                    type="button"
                    key={starter.id}
                    disabled={
                      mutation.isPending || mutation.isError || blocksWrites
                    }
                    onClick={() => void create(starter.id)}
                  >
                    <strong>{starter.title}</strong>
                    <span>{starter.description}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
          <h2 className="forms-section-title">Your forms</h2>
          {query.data.forms.length === 0 ? (
            <div className="workspace-empty">
              <h2>Your next conversation starts here.</h2>
              <p>
                {can(query.data.workspace.role, 'forms.write')
                  ? 'Create a form and give your questions a place to live.'
                  : 'An owner or editor can add your first form.'}
              </p>
            </div>
          ) : (
            <ul className="form-list">
              {query.data.forms.map((form) => (
                <li key={form.id}>
                  <Link
                    className="form-open"
                    to="/workspaces/$workspaceId/forms/$formId"
                    params={{ workspaceId, formId: form.id }}
                  >
                    <span className="form-icon" aria-hidden="true">
                      ≡
                    </span>
                    <div>
                      <h2>{form.title.trim() || 'Untitled form'}</h2>
                      <p className="form-meta">
                        <span className="status-chip" data-status={form.status}>
                          {statusNames[form.status]}
                        </span>
                        <span>{responseLabel(form.responseCount)}</span>
                        <time
                          dateTime={form.updatedAt}
                          title={dates.format(new Date(form.updatedAt))}
                        >
                          Updated {updatedAgo(form.updatedAt)}
                        </time>
                      </p>
                    </div>
                  </Link>
                  {form.status !== 'draft' && (
                    <Link
                      className="responses-link"
                      to="/workspaces/$workspaceId/responses/$formId"
                      params={{ workspaceId, formId: form.id }}
                      aria-label={`Responses for ${form.title.trim() || 'Untitled form'}`}
                    >
                      Responses
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
          {(cursors.length > 1 || query.data.nextCursor) && (
            <nav className="pagination" aria-label="Form pages">
              <button
                className="text-button"
                disabled={cursors.length === 1}
                onClick={() => setCursors((previous) => previous.slice(0, -1))}
              >
                ← Previous
              </button>
              <span>{query.data.forms.length} forms on this page</span>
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
                Next →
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
