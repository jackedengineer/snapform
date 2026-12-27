import { useState, useRef, useEffect, useId, useCallback } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import type { WebhookSettings as Settings } from '@snapform/contracts/webhook-settings';
import {
  fetchWebhookSettings,
  saveWebhookSettings,
  revealWebhookSecret,
} from './webhook-api';
import { FormRequestError } from './api';
import { WebhookDeliveryPanel } from './WebhookDeliveryPanel';
type Props = { workspaceId: string; formId: string; userId: string };
export function WebhookSettings(props: Props) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(
    null,
  );
  const status = useRef<HTMLParagraphElement>(null);
  const settings = useQuery({
    queryKey: [
      'webhook-settings',
      props.userId,
      props.workspaceId,
      props.formId,
    ],
    enabled: open,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) =>
      fetchWebhookSettings(props.workspaceId, props.formId, signal),
  });
  const settled = useCallback(
    async (
      error: Error | null,
      text = 'Endpoint saved. Delivery remains off until its test is acknowledged.',
    ) => {
      setNotice({ text: error?.message ?? text, error: Boolean(error) });
      if (!(error instanceof FormRequestError && error.code === 'invalid'))
        await settings.refetch();
      status.current?.focus();
    },
    [settings.refetch],
  );
  return (
    <details
      className="email-notifications webhook-settings"
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
        if (!event.currentTarget.open) setNotice(null);
      }}
    >
      <summary>
        Send answers to another app (for developers){' '}
        {settings.data && (
          <span className="delivery-setting">
            {settings.data.attention
              ? 'Needs attention'
              : settings.data.enabled
                ? 'On'
                : 'Off'}
          </span>
        )}
      </summary>
      {open && (
        <div className="notification-content">
          <p>Each new answer is posted, signed, to an address you run.</p>
          <p className="notification-note">
            Delivery stays off until an endpoint test is acknowledged. Saving an
            endpoint replaces its signing key and turns delivery off.
          </p>
          <p
            ref={status}
            tabIndex={-1}
            role={notice?.error ? 'alert' : 'status'}
          >
            {notice?.text}
          </p>
          {settings.isPending ? (
            <p role="status">Loading webhook settings…</p>
          ) : settings.isError ? (
            <p role="alert">{settings.error.message}</p>
          ) : (
            <WebhookEndpointForm
              key={`${settings.data.configurationId}:${settings.data.revision}`}
              {...props}
              data={settings.data}
              onStarted={() => setNotice(null)}
              onSettled={settled}
            />
          )}
          <button
            className="text-button"
            disabled={settings.isFetching}
            onClick={() => {
              setNotice(null);
              void settings.refetch();
            }}
          >
            Refresh saved endpoint
          </button>
        </div>
      )}
    </details>
  );
}
type Reveal =
  | { status: 'idle' | 'pending' }
  | { status: 'shown'; value: string }
  | { status: 'error'; message: string };
export function WebhookEndpointForm({
  workspaceId,
  formId,
  userId,
  data,
  onSettled,
  onStarted,
}: Props & {
  data: Settings;
  onStarted: () => void;
  onSettled: (error: Error | null, text?: string) => Promise<void>;
}) {
  const inputId = useId(),
    noteId = useId();
  const [url, setUrl] = useState(data.url ?? '');
  const [reveal, setReveal] = useState<Reveal>({ status: 'idle' });
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  function clearKey() {
    controller.current?.abort();
    setReveal({ status: 'idle' });
  }
  const save = useMutation({
    mutationFn: saveWebhookSettings.bind(null, workspaceId, formId),
    retry: false,
    onMutate: () => {
      clearKey();
      onStarted();
    },
    onSettled: (_result, error) => onSettled(error),
  });
  const busy = save.isPending || reveal.status === 'pending';
  const changed = url !== data.url;
  return (
    <>
      <form
        className="webhook-endpoint-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy)
            save.mutate({
              configurationId: crypto.randomUUID(),
              url,
              expectedRevision: data.revision,
            });
        }}
      >
        {data.attention && (
          // The stored address is never sent back, so the field starts empty.
          <p id={inputId + 'attention'} className="request-error">
            This webhook address can’t be used any more. Enter a new one.
          </p>
        )}
        <label htmlFor={inputId}>Webhook endpoint</label>
        <input
          id={inputId}
          type="url"
          value={url}
          onChange={(event) => {
            setUrl(event.target.value);
            clearKey();
          }}
          required
          maxLength={2048}
          autoComplete="off"
          spellCheck={false}
          aria-describedby={
            data.attention ? `${inputId}attention ${noteId}` : noteId
          }
          aria-invalid={data.attention ? true : undefined}
          readOnly={busy}
        />
        <p id={noteId} className="notification-note">
          A public https:// address on the standard port, with no username,
          password or # part.
        </p>
        <button className="button primary compact-button" aria-disabled={busy}>
          {save.isPending
            ? 'Saving…'
            : data.configurationId
              ? 'Save endpoint and replace key'
              : 'Save endpoint'}
        </button>
      </form>
      {data.configurationId && (
        <div className="webhook-key">
          <button
            type="button"
            className="text-button"
            disabled={changed}
            aria-disabled={busy}
            onClick={async () => {
              if (busy || !data.configurationId) return;
              if (reveal.status === 'shown') {
                clearKey();
                return;
              }
              const pending = new AbortController();
              controller.current = pending;
              setReveal({ status: 'pending' });
              try {
                const value = await revealWebhookSecret(
                  workspaceId,
                  formId,
                  {
                    configurationId: data.configurationId,
                    expectedRevision: data.revision,
                  },
                  pending.signal,
                );
                if (!pending.signal.aborted)
                  setReveal({ status: 'shown', value: value.secret });
              } catch (error) {
                if (!pending.signal.aborted)
                  setReveal({
                    status: 'error',
                    message:
                      error instanceof Error
                        ? error.message
                        : 'The key is unavailable. Try again.',
                  });
              }
            }}
          >
            {reveal.status === 'shown'
              ? 'Hide signing key'
              : reveal.status === 'pending'
                ? 'Loading signing key…'
                : 'Reveal signing key'}
          </button>
          {changed && (
            <p className="notification-note">
              Save the endpoint before revealing its key.
            </p>
          )}
          {reveal.status === 'shown' && (
            <label>
              Signing key — keep private
              <input
                readOnly
                value={reveal.value}
                autoComplete="off"
                spellCheck={false}
              />
            </label>
          )}
          {reveal.status === 'error' && <p role="alert">{reveal.message}</p>}
        </div>
      )}
      {data.configurationId && (
        <WebhookDeliveryPanel
          workspaceId={workspaceId}
          formId={formId}
          userId={userId}
          data={data}
          disabled={changed || busy}
          onStarted={onStarted}
          onSettled={onSettled}
        />
      )}
    </>
  );
}
