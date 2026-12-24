import { useId, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { Link } from '@tanstack/react-router';
import { formatRelativeTime } from '@snapform/contracts/response-display';
import { REPLY_LENGTH } from '@snapform/contracts/enquiries';
import type { WaitingEnquiry } from '@snapform/contracts/enquiries';
type Row = WaitingEnquiry['rows'][number];
const long = 420;
function Answers({ rows }: { rows: Row[] }) {
  return (
    <dl className="today-facts">
      {rows.map((row, index) => (
        <div key={index}>
          <dt>{row.label}</dt>
          <dd dir="auto">{row.answer}</dd>
        </div>
      ))}
    </dl>
  );
}
function Message({ row }: { row: Row }) {
  const [open, setOpen] = useState(false),
    cut = !open && row.answer.length > long;
  return (
    <div className="today-message">
      <p className="today-label">{row.label}</p>
      <p dir="auto" className={cut ? 'today-cut' : undefined}>
        {row.answer}
      </p>
      {cut && (
        <button
          type="button"
          className="text-button"
          onClick={() => setOpen(true)}
        >
          Read it all
        </button>
      )}
    </div>
  );
}
export function EnquiryCard({
  person,
  workspaceId,
  heading,
  canAnswer,
  replyTo,
  body,
  onWrite,
  onSend,
  onLater,
  onDone,
}: {
  person: WaitingEnquiry;
  workspaceId: string;
  heading: RefObject<HTMLHeadingElement | null>;
  canAnswer: boolean;
  replyTo: string;
  body: string;
  onWrite: (body: string) => void;
  onSend: (animate: boolean) => void;
  onLater: (animate: boolean) => void;
  onDone: (animate: boolean) => void;
}) {
  const id = useId(),
    field = useRef<HTMLTextAreaElement>(null);
  const [empty, setEmpty] = useState(false);
  const { rows, email, failed } = person,
    name = person.respondent ?? 'No name given',
    of = (place: Row['place']) => rows.filter((row) => row.place === place),
    message = of('message')[0],
    key = of('key'),
    missing = of('missing'),
    rest = of('rest').filter(
      ({ answer }) => answer !== email && answer !== person.respondent,
    );
  function send(animate: boolean) {
    if (body.trim()) return onSend(animate);
    setEmpty(true);
    field.current?.focus();
  }
  // Space and Enter report no clicks, so they count as keyboard. The second
  // click of a double-click would land on the next person, so it does nothing.
  const once =
    (act: (animate: boolean) => void) => (event: React.MouseEvent) => {
      if (event.detail < 2) act(event.detail === 1);
    };
  return (
    <section className="today-card" aria-labelledby={id}>
      <p className="today-meta">
        <span>{person.formTitle || 'Untitled form'}</span>
        <time dateTime={person.submittedAt}>
          {formatRelativeTime(person.submittedAt, Date.now())}
        </time>
      </p>
      <h2 id={id} ref={heading} tabIndex={-1} dir="auto">
        {name}
      </h2>
      {failed && (
        <p className="today-failed">
          {failed.certain
            ? `Your last reply didn’t reach ${email ?? 'this person'}. Check the address, or try another way to reach them.`
            : 'We couldn’t confirm that your last reply was sent, so it may have arrived.'}
        </p>
      )}
      {message && <Message row={message} />}
      {(key.length > 0 || person.outcome) && (
        <Answers
          rows={
            person.outcome
              ? [
                  ...key,
                  {
                    label: 'They were shown',
                    answer: person.outcome,
                    place: 'key',
                  },
                ]
              : key
          }
        />
      )}
      {missing.length > 0 && (
        <p className="today-missing">
          <strong>Not answered:</strong>{' '}
          {missing.map(({ label }) => label).join(', ')}
        </p>
      )}
      {(rest.length > 0 || person.more > 0) && (
        <details className="today-rest">
          <summary>
            {rest.length + person.more} more{' '}
            {rest.length + person.more === 1 ? 'answer' : 'answers'}
          </summary>
          <Answers rows={rest} />
          <Link
            to="/workspaces/$workspaceId/responses/$formId"
            params={{ workspaceId, formId: person.formId }}
            search={{ response: person.id }}
          >
            Open the full response
          </Link>
        </details>
      )}
      {!canAnswer ? (
        <p className="today-note">
          You can read enquiries here. An owner or editor can reply to them.
        </p>
      ) : (
        <>
          {email ? (
            <div className="today-reply">
              <label htmlFor={`${id}-reply`}>Your reply</label>
              <textarea
                id={`${id}-reply`}
                ref={field}
                dir="auto"
                rows={4}
                maxLength={REPLY_LENGTH}
                value={body}
                aria-invalid={empty}
                aria-describedby={`${id}-to`}
                onChange={(event) => {
                  setEmpty(false);
                  onWrite(event.target.value);
                }}
                onKeyDown={(event) => {
                  if (
                    event.key !== 'Enter' ||
                    !(event.metaKey || event.ctrlKey)
                  )
                    return;
                  event.preventDefault();
                  if (!event.repeat) send(false);
                }}
              />
              <p id={`${id}-to`} className="today-to">
                {empty ? (
                  <strong role="alert">Write a reply first.</strong>
                ) : (
                  `Goes to ${email}. Their answer comes to ${replyTo}.`
                )}
              </p>
            </div>
          ) : (
            <p className="today-note">
              They didn’t leave an email address, so there’s no reply to write
              here.
            </p>
          )}
          <div className="today-actions">
            {email && (
              <button
                type="button"
                className="button primary"
                onClick={once(send)}
              >
                Send reply
              </button>
            )}
            <button
              type="button"
              className="button secondary"
              onClick={once(onLater)}
            >
              Later
            </button>
            <button
              type="button"
              className="button secondary"
              onClick={once(onDone)}
            >
              Done
            </button>
          </div>
        </>
      )}
    </section>
  );
}
