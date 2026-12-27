import { useState, useRef } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery, useMutation } from '@tanstack/react-query';
import type { EmailOverview } from '@snapform/contracts/notifications';
import {
  fetchEmailOverview,
  saveEmailSettings,
  retryEmailDelivery,
} from './api';
const labels: Record<EmailOverview['deliveries'][number]['status'], string> = {
  pending: 'Waiting to send',
  sending: 'Sending',
  accepted: 'Sent',
  delivered: 'Delivered',
  bounced: 'Bounced',
  complained: 'Marked as spam',
  failed: 'Not delivered',
  suppressed: 'Not sent',
  cancelled: 'Stopped',
  needs_action: 'Needs attention',
};
const reasons: Record<string, string> = {
  'recipient-unavailable': 'The owner’s email address isn’t confirmed yet.',
  configuration: 'Email isn’t set up. Contact support.',
  'provider-rejected': 'The email was refused. Contact support.',
  'idempotency-expired': 'It may have been sent. Ask support before retrying.',
  'attempts-exhausted':
    'It was tried several times and didn’t go. Contact support.',
  disabled: 'Emails were turned off. One already on its way may still arrive.',
};
const dates = new Intl.DateTimeFormat('en', {
  dateStyle: 'medium',
  timeStyle: 'short',
});
export function EmailNotifications({
  workspaceId,
  formId,
  userId,
  canManage,
}: {
  workspaceId: string;
  formId: string;
  userId: string;
  canManage: boolean;
}) {
  const [open, setOpen] = useState(false);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const overview = useQuery({
    queryKey: ['email-notifications', userId, workspaceId, formId],
    enabled: open,
    queryFn: ({ signal }) => fetchEmailOverview(workspaceId, formId, signal),
  });
  const change = useMutation({
    mutationFn: saveEmailSettings.bind(null, workspaceId, formId),
    retry: false,
    onSettled: () => overview.refetch(),
  });
  const retry = useMutation({
    mutationFn: retryEmailDelivery.bind(null, workspaceId, formId),
    retry: false,
    onSettled: async () => {
      await overview.refetch();
      refreshButton.current?.focus();
    },
  });
  const busy = overview.isFetching || change.isPending || retry.isPending;
  return (
    <details
      className="email-notifications"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        Email each new answer to the owner{' '}
        {overview.data && (
          <span className="delivery-setting">
            {overview.data.settings.enabled ? 'On' : 'Off'}
          </span>
        )}
      </summary>
      {open && (
        <div className="notification-content" aria-busy={busy}>
          <p className="notification-note">
            The email carries what the client wrote. Files stay in Snapform, and
            deleting an answer here doesn’t delete its email.
          </p>
          {overview.isPending ? (
            <p role="status">Loading…</p>
          ) : overview.isError ? (
            <p role="alert">{overview.error.message}</p>
          ) : (
            <>
              <div className="notification-actions">
                <button
                  className="button primary compact-button"
                  disabled={!canManage}
                  aria-disabled={busy}
                  onClick={() => {
                    if (!busy)
                      change.mutate({
                        enabled: !overview.data.settings.enabled,
                        expectedRevision: overview.data.settings.revision,
                      });
                  }}
                >
                  {change.isPending
                    ? 'Saving…'
                    : overview.data.settings.enabled
                      ? 'Turn off emails'
                      : 'Turn on emails'}
                </button>
                {!canManage && <p>Only owners and editors can change this.</p>}
              </div>
              {change.isError && (
                <p role="alert">{change.error.message} Nothing changed.</p>
              )}
              {overview.data.deliveries.length > 0 && (
                <>
                  <h2>Recent emails</h2>
                  <p className="notification-note">
                    The latest 20. “Delivered” means it reached the mail server,
                    not that it was read.
                  </p>
                </>
              )}
              {overview.data.deliveries.length > 0 && (
                <ul className="notification-list">
                  {overview.data.deliveries.map((delivery) => (
                    <li key={delivery.id}>
                      <Link
                        to="/workspaces/$workspaceId/responses/$formId"
                        params={{ workspaceId, formId }}
                        search={{ response: delivery.responseId }}
                      >
                        Answer {delivery.responseId.slice(0, 8)}
                      </Link>
                      <span
                        className="delivery-status"
                        data-status={delivery.status}
                      >
                        {labels[delivery.status]}
                      </span>
                      <span className="notification-note">
                        {dates.format(new Date(delivery.createdAt))} ·{' '}
                        {delivery.attempts}{' '}
                        {delivery.attempts === 1 ? 'attempt' : 'attempts'}
                      </span>
                      {delivery.reason && <p>{reasons[delivery.reason]}</p>}
                      {canManage && delivery.retryable && (
                        <button
                          className="text-button"
                          aria-disabled={busy}
                          onClick={() => {
                            if (!busy)
                              retry.mutate({
                                deliveryId: delivery.id,
                                expectedAttempts: delivery.attempts,
                              });
                          }}
                          aria-label={`Send the email for answer ${delivery.responseId.slice(0, 8)} again`}
                        >
                          {retry.isPending &&
                          retry.variables.deliveryId === delivery.id
                            ? 'Sending…'
                            : 'Send again'}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {retry.isError && <p role="alert">{retry.error.message}</p>}
              {retry.isSuccess && <p role="status">On its way again.</p>}
            </>
          )}
          <button
            ref={refreshButton}
            className="text-button"
            aria-disabled={busy}
            onClick={() => {
              if (!busy) void overview.refetch();
            }}
          >
            {overview.isFetching ? 'Checking…' : 'Check again'}
          </button>
        </div>
      )}
    </details>
  );
}
