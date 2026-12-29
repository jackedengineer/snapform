import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useFields } from '../auth/useFields';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createWorkspaceSchema } from '@snapform/contracts/workspace';
import type { Workspace } from '@snapform/contracts/workspace';
import { createWorkspaceRequest, fetchWorkspaces, onlyOwned } from './api';
const segments = {
  agency: 'Agency',
  coach: 'Coaching',
  consultant: 'Consulting',
  startup: 'Startup',
};
export function WorkspaceHome({
  userId,
  upgrade,
}: {
  userId: string;
  /** Came from Get Pro on the pricing page: rows lead to Plan and billing. */
  upgrade?: boolean;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const key = ['workspaces', userId];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => fetchWorkspaces(signal),
    retry: false,
    gcTime: 0,
  });
  const [adding, setAdding] = useState(false);
  const [created, setCreated] = useState('');
  const createButton = useRef<HTMLButtonElement>(null);
  const confirmation = useRef<HTMLParagraphElement>(null);
  const open = upgrade
    ? '/workspaces/$workspaceId/billing'
    : '/workspaces/$workspaceId';
  const only = upgrade && query.data ? onlyOwned(query.data) : undefined;
  useEffect(() => {
    if (only)
      void navigate({ to: open, params: { workspaceId: only }, replace: true });
  }, [only, open, navigate]);
  return (
    <section className="workspace-section" aria-labelledby="workspaces-title">
      <div className="workspace-heading">
        <div>
          <h2 id="workspaces-title">
            {upgrade && query.data && !only
              ? 'Choose a workspace to upgrade'
              : 'Your workspaces'}
          </h2>
        </div>
        {/* Quiet: people come here for the rows below, rarely to add one. */}
        {!adding && (
          <button
            className="text-button"
            ref={createButton}
            onClick={() => {
              setAdding(true);
              setCreated('');
            }}
          >
            New workspace
          </button>
        )}
      </div>
      {created && (
        <p
          role="status"
          tabIndex={-1}
          ref={confirmation}
          className="workspace-confirmation"
        >
          {created} is ready. You’re its owner.
        </p>
      )}
      {adding && (
        <NewWorkspace
          onCancel={() => {
            setAdding(false);
            requestAnimationFrame(() => createButton.current?.focus());
          }}
          onCreated={(workspace) => {
            queryClient.setQueryData<Workspace[]>(key, (previous) =>
              previous?.some((item) => item.id === workspace.id)
                ? previous
                : [workspace, ...(previous || [])],
            );
            setCreated(workspace.name);
            setAdding(false);
            void queryClient.invalidateQueries({ queryKey: key });
            // A new workspace is empty; take its owner straight to it.
            void navigate({ to: open, params: { workspaceId: workspace.id } });
          }}
        />
      )}
      {query.isPending || only ? (
        <p role="status" className="workspace-empty">
          Loading your workspaces…
        </p>
      ) : query.isError ? (
        <div className="workspace-empty">
          <p role="alert">{query.error.message}</p>
          <button
            className="button primary compact-button"
            onClick={() => void query.refetch()}
          >
            Try again
          </button>
        </div>
      ) : query.data.length === 0 ? (
        <div className="workspace-empty">
          <h3>Create your first workspace</h3>
          <p>
            A workspace holds your forms and the responses they collect. Most
            teams need just one.
          </p>
          {!adding && (
            <button
              className="button primary compact-button"
              onClick={() => {
                setAdding(true);
                setCreated('');
              }}
            >
              Create workspace
            </button>
          )}
        </div>
      ) : (
        <ul className="workspace-list">
          {query.data.map((workspace) => (
            <li key={workspace.id}>
              <Link
                className="workspace-open"
                to={upgrade ? open : '/workspaces/$workspaceId/today'}
                params={{ workspaceId: workspace.id }}
                aria-label={`Open ${workspace.name}`}
              >
                <span className="workspace-monogram" aria-hidden="true">
                  {[...workspace.name][0]?.toUpperCase()}
                </span>
                <div>
                  <h3>{workspace.name}</h3>
                  <p>{segments[workspace.segment]}</p>
                </div>
                <span className="workspace-role">{workspace.role}</span>
                <span aria-hidden="true">→</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
function NewWorkspace({
  onCreated,
  onCancel,
}: {
  onCreated: (workspace: Workspace) => void;
  onCancel: () => void;
}) {
  const [operationId] = useState(() => crypto.randomUUID());
  const busy = useRef(false);
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    nameInput.current?.focus();
  }, []);
  const mutation = useMutation({
    mutationFn: createWorkspaceRequest,
    gcTime: 0,
  });
  const fields = useFields(
    { name: '', segment: 'agency' as Workspace['segment'] },
    (name, value) =>
      createWorkspaceSchema.shape[name].safeParse(value).error?.issues[0]
        ?.message,
  );
  async function submit() {
    if (busy.current) return;
    if (!fields.accept(['name'])) {
      nameInput.current?.focus();
      return;
    }
    busy.current = true;
    try {
      const workspace = await mutation.mutateAsync({
        id: operationId,
        ...fields.values,
      });
      fields.reset();
      mutation.reset();
      onCreated(workspace);
    } catch {
      /* Keep the same operation ID and visible retry state after uncertainty. */
    } finally {
      busy.current = false;
    }
  }
  return (
    <form
      className="workspace-create"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h3>New workspace</h3>
      <p className="panel-description">
        Name your workspace after your business or team. You can invite people
        later.
      </p>
      <fieldset disabled={mutation.isPending}>
        <div className="field">
          <label htmlFor="workspace-name">Workspace name</label>
          <input
            ref={nameInput}
            id="workspace-name"
            autoComplete="organization"
            maxLength={80}
            required
            value={fields.values.name}
            onBlur={() => fields.blur('name')}
            onChange={(event) => {
              fields.change('name', event.target.value);
              mutation.reset();
            }}
            aria-invalid={Boolean(fields.errors.name)}
            aria-describedby="workspace-name-error"
            placeholder="e.g. Studio North"
          />
          <p id="workspace-name-error" className="field-error">
            {fields.errors.name}
          </p>
        </div>
        <div className="field">
          <label htmlFor="workspace-segment">
            What kind of work do you do?
          </label>
          <select
            id="workspace-segment"
            value={fields.values.segment}
            onChange={(event) => {
              const value = createWorkspaceSchema.shape.segment.safeParse(
                event.target.value,
              );
              if (value.success) fields.change('segment', value.data);
            }}
          >
            {Object.entries(segments).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        {mutation.isError && (
          <p className="request-error" role="alert">
            {mutation.error.message}
          </p>
        )}
        <div className="workspace-actions">
          <button className="button primary compact-button" type="submit">
            {mutation.isPending ? 'Creating…' : 'Create workspace'}
          </button>
          <button type="button" className="text-button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </fieldset>
    </form>
  );
}
