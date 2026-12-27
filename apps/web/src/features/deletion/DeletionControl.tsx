import { useEffect, useId, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { canCancelDeletion } from '@snapform/contracts/deletion';
import type {
  DeletionRequest,
  DeletionTarget,
} from '@snapform/contracts/deletion';
import { fetchDeletion, scheduleDeletion, cancelDeletion } from './api';
import { DeletionForm } from './DeletionForm';
import {
  deletionKey,
  cacheConfirmedDeletion,
  refreshAfterDeletion,
} from './deletion-cache';
import './deletion.css';
type Props = {
  userId: string;
  workspaceId: string;
  target: DeletionTarget;
  confirmation: string;
  role: string;
};
export function useDeletionStatus(
  userId: string,
  workspaceId: string,
  target: DeletionTarget,
  enabled = true,
) {
  return useQuery({
    queryKey: deletionKey(userId, workspaceId, target),
    queryFn: ({ signal }) => fetchDeletion(workspaceId, target, signal),
    enabled,
    retry: false,
    gcTime: 0,
    staleTime: 5000,
  });
}
const dates = new Intl.DateTimeFormat('en', {
  dateStyle: 'medium',
  timeStyle: 'short',
});
export function DeletionControl(props: Props) {
  return props.role === 'owner' ? <ManagedDeletion {...props} /> : null;
}
function ManagedDeletion({ userId, workspaceId, target, confirmation }: Props) {
  const query = useDeletionStatus(userId, workspaceId, target),
    client = useQueryClient();
  const id = useId(),
    status = useRef<HTMLParagraphElement>(null),
    active = useRef(true);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const receipt = query.data;
  useEffect(() => {
    if (receipt?.state !== 'scheduled') return;
    const timer = setTimeout(
      () => {
        setNow(Date.now());
        void query.refetch();
      },
      Math.min(
        2147483647,
        Math.max(0, Date.parse(receipt.notBefore) - Date.now()) + 1,
      ),
    );
    return () => clearTimeout(timer);
  }, [receipt?.state, receipt?.notBefore, query.refetch]);
  async function confirmed(value: DeletionRequest) {
    if (
      await cacheConfirmedDeletion(
        client,
        deletionKey(userId, workspaceId, target),
        value,
        active,
      )
    ) {
      requestAnimationFrame(() => status.current?.focus());
      void refreshAfterDeletion(client, userId, workspaceId, target);
    }
  }
  const schedule = useMutation({
    mutationFn: (input: unknown) => scheduleDeletion(workspaceId, input),
    onSuccess: confirmed,
    onError: () => {
      if (active.current) void query.refetch();
    },
    gcTime: 0,
  });
  const cancel = useMutation({
    mutationFn: () => cancelDeletion(receipt),
    onSuccess: confirmed,
    onError: () => {
      if (active.current) void query.refetch();
    },
    gcTime: 0,
  });
  const pending =
    receipt?.state === 'scheduled' || receipt?.state === 'purging';
  return (
    <section className="deletion-control" aria-labelledby={id}>
      <h3 id={id}>
        {target.kind === 'response' ? 'This answer' : 'This workspace'}
      </h3>
      {query.isPending ? (
        <p role="status">Checking deletion status…</p>
      ) : query.isError ? (
        <>
          <p role="alert" className="request-error">
            {query.error.message}
          </p>
          <button className="text-button" onClick={() => void query.refetch()}>
            Check status again
          </button>
        </>
      ) : (
        <>
          {receipt && (
            <p
              ref={status}
              tabIndex={-1}
              role="status"
              className="deletion-status"
            >
              {receipt.state === 'cancelled' ? (
                'Deletion cancelled. Everything is kept.'
              ) : receipt.state === 'deleted' ? (
                'Deleted for good.'
              ) : (
                <>
                  {receipt.state === 'purging' ? (
                    'Deletion has started.'
                  ) : (
                    <>
                      Deletion starts after{' '}
                      <time dateTime={receipt.notBefore}>
                        {dates.format(new Date(receipt.notBefore))}
                      </time>
                      .
                    </>
                  )}{' '}
                  {canCancelDeletion(receipt, now)
                    ? 'You can cancel until then.'
                    : 'It’s too late to cancel.'}
                </>
              )}
            </p>
          )}
          {pending && (
            <p>
              New answers, edits and emails for this{' '}
              {target.kind === 'workspace' ? 'workspace' : 'answer'} are
              stopped. Cancelling keeps everything; emails that were stopped
              aren’t sent later.
            </p>
          )}
          {receipt && (
            <p className="deletion-reference">
              Reference for support: <code>{receipt.id}</code>
            </p>
          )}
          {receipt && canCancelDeletion(receipt, now) && (
            <button
              className="button secondary compact-button"
              disabled={cancel.isPending}
              onClick={() => cancel.mutate()}
            >
              {cancel.isPending ? 'Cancelling…' : 'Cancel deletion'}
            </button>
          )}
          {cancel.isError && (
            <p role="alert" className="request-error">
              {cancel.error.message}
            </p>
          )}
          {!pending && receipt?.state !== 'deleted' && (
            <details>
              <summary className="deletion-trigger">
                Delete this{' '}
                {target.kind === 'workspace' ? 'workspace' : 'answer'}…
              </summary>
              <DeletionForm
                key={receipt?.id || 'new'}
                target={target}
                confirmation={confirmation}
                pending={schedule.isPending || query.isFetching}
                error={schedule.error?.message}
                submit={(input) => schedule.mutateAsync(input)}
              />
            </details>
          )}
          {/* Only a deletion under way has a status that changes. */}
          {pending && (
            <button
              className="text-button deletion-refresh"
              // Stays focusable while it works, so the keyboard keeps its place.
              aria-disabled={query.isFetching || cancel.isPending}
              onClick={() => {
                if (!query.isFetching && !cancel.isPending)
                  void query.refetch();
              }}
            >
              {query.isFetching ? 'Checking…' : 'Check again'}
            </button>
          )}
        </>
      )}
    </section>
  );
}
