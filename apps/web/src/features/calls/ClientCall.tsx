import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { sayTime } from '@snapform/contracts/call-times';
import { useLinkToken } from '../auth/use-link-token';
import { FormRequestError } from '../forms/api';
import { focusTarget, RespondentFrame } from '../intake/screens';
import { changeCall, fetchCall } from './api';
import { deviceZone } from './hours';
import { PickTime } from './PickTime';
import './calls.css';
function save(calendar: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(
    new Blob([calendar], { type: 'text/calendar' }),
  );
  link.download = 'call.ics';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
/** What a client's private link opens: pick a time, then move or cancel it. */
export function ClientCall() {
  const token = useLinkToken(),
    cache = useQueryClient(),
    heading = useRef<HTMLHeadingElement>(null),
    sending = useRef(false),
    key = ['client-call', token];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => fetchCall(token ?? '', signal),
    enabled: !!token,
    retry: false,
    gcTime: 0,
  });
  const [zone, setZone] = useState(deviceZone),
    [step, setStep] = useState<'move' | 'cancel' | null>(null);
  const page = query.data,
    gone =
      token === null ||
      (query.error instanceof FormRequestError &&
        query.error.code === 'not-found');
  function go(next: typeof step) {
    change.reset();
    flushSync(() => setStep(next));
    if (next !== 'cancel') heading.current?.focus();
  }
  const change = useMutation({
    mutationFn: (time: Parameters<typeof changeCall>[1]) =>
      changeCall(token ?? '', time),
    gcTime: 0,
    onSuccess: (next) => {
      cache.setQueryData(key, next);
      go(null);
      window.scrollTo(0, 0);
    },
    // The open times, or the whole call, may have changed meanwhile.
    onError: () => query.refetch(),
    onSettled: () => {
      sending.current = false;
    },
  });
  // A second press can land before the page shows that it is busy.
  function send(time: Parameters<typeof changeCall>[1]) {
    if (sending.current) return;
    sending.current = true;
    change.mutate(time);
  }
  const title = (text: string) => (
    <h1 id={focusTarget} ref={heading} tabIndex={-1}>
      {text}
    </h1>
  );
  const problem = change.error && (
    <p role="alert" className="request-error">
      {change.error.message}
    </p>
  );
  function content() {
    if (gone)
      return (
        <>
          {title('This link doesn’t work any more.')}
          <p className="intake-description">
            The call may be over, or a newer email may have a newer link. You
            can always reply to the email you were sent.
          </p>
        </>
      );
    if (!page)
      return query.error ? (
        <>
          {title('Your link didn’t open.')}
          <p className="intake-description" role="alert">
            {query.error.message} You can also reply to the email you were sent.
          </p>
          <button
            className="button primary call-retry"
            onClick={() => void query.refetch()}
          >
            Try again
          </button>
        </>
      ) : (
        <p role="status" className="call-loading">
          Opening your link…
        </p>
      );
    const { business, call, canChange, cancelledBy } = page;
    if (!call || (step === 'move' && canChange))
      return (
        <>
          {title(call ? 'Pick a new time' : 'Pick a time to talk')}
          <p className="intake-description" role="status">
            {cancelledBy &&
              (cancelledBy === 'owner'
                ? `${business} cancelled the call. You can pick another time. `
                : 'Your call is cancelled. You can pick another time. ')}
            It’s a {page.minutes}-minute call with {business}
            {page.formTitle && `, after you filled in “${page.formTitle}”`}.
          </p>
          {call && (
            <p className="intake-description">
              You have {sayTime(call.startsAt, zone)} until you pick another.
            </p>
          )}
          {page.times.length ? (
            <PickTime
              times={page.times}
              zone={zone}
              onZone={setZone}
              busy={change.isPending}
              problem={problem}
              onPick={(startsAt) =>
                send({
                  startsAt,
                  timeZone: zone,
                  revision: page.revision,
                })
              }
            />
          ) : (
            <p className="call-none">
              {canChange
                ? 'There are no open times in the next two weeks.'
                : 'This call has been changed too many times.'}{' '}
              Reply to the email you were sent to arrange one.
            </p>
          )}
          {call && (
            <button
              type="button"
              className="text-button"
              onClick={() => go(null)}
            >
              Keep the time you have
            </button>
          )}
        </>
      );
    const started = Date.parse(call.startsAt) <= Date.now(),
      online = /^https:\/\/\S+$/.test(call.place);
    return (
      <>
        {title(started ? 'Your call has started' : 'Your call is booked')}
        <div className="call-booked" key={call.change}>
          <p>
            <time dateTime={call.startsAt}>{sayTime(call.startsAt, zone)}</time>
          </p>
          <p dir="auto">
            {online ? (
              <a href={call.place} target="_blank" rel="noopener noreferrer">
                {call.place}
              </a>
            ) : (
              call.place
            )}
          </p>
        </div>
        {!started && (
          <>
            <p className="intake-description">
              We’re emailing you the details, with this link in case you need to
              change it.
            </p>
            {step === 'cancel' ? (
              <div
                // A new element, so the question takes the keyboard's focus.
                key="ask"
                className="call-actions"
                role="group"
                aria-label="Cancel this call?"
              >
                <p>Cancel this call? We’ll let {business} know.</p>
                <button
                  type="button"
                  className="button primary"
                  aria-disabled={change.isPending}
                  onClick={() => send(null)}
                >
                  {change.isPending ? 'Cancelling…' : 'Cancel the call'}
                </button>
                <button
                  type="button"
                  className="text-button"
                  // The safe choice is where the keyboard lands.
                  autoFocus
                  onClick={() => go(null)}
                >
                  Keep it
                </button>
              </div>
            ) : (
              <div key="act" className="call-actions">
                <button
                  type="button"
                  className="button primary"
                  onClick={() => save(call.calendar)}
                >
                  Add to calendar
                </button>
                {canChange && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => go('move')}
                  >
                    Change the time
                  </button>
                )}
                <button
                  type="button"
                  className="text-button"
                  onClick={() => go('cancel')}
                >
                  Cancel the call
                </button>
              </div>
            )}
            {problem}
          </>
        )}
      </>
    );
  }
  return (
    <RespondentFrame
      card
      business={page?.business}
      accent={page?.accent ?? undefined}
      badge={page?.badge}
    >
      <div className="call-page">{content()}</div>
    </RespondentFrame>
  );
}
