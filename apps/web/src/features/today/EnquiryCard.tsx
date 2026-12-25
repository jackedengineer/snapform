import { useId, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { Link } from '@tanstack/react-router';
import { formatRelativeTime } from '@snapform/contracts/response-display';
import type { WaitingEnquiry } from '@snapform/contracts/enquiries';
import type { replyChoices } from './brief';
import { Answers, EnquiryBrief } from './EnquiryBrief';
import { ReplyBox } from './ReplyBox';
type Row = WaitingEnquiry['rows'][number];
const long = 420;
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
  reading,
  reply,
  calls,
  onWrite,
  onChoose,
  onSend,
  onLater,
  onDone,
}: {
  person: WaitingEnquiry;
  workspaceId: string;
  heading: RefObject<HTMLHeadingElement | null>;
  canAnswer: boolean;
  replyTo: string;
  /** Claude is reading this one now. */
  reading: boolean;
  reply: ReturnType<typeof replyChoices>;
  /** Whether this reply can offer a call, or the owner must set hours. */
  calls: 'ready' | 'unset' | 'off';
  onWrite: (body: string, offerCall: boolean) => void;
  onChoose: (body: string, offerCall: boolean) => void;
  onSend: (animate: boolean) => void;
  onLater: (animate: boolean) => void;
  onDone: (animate: boolean) => void;
}) {
  const id = useId(),
    field = useRef<HTMLTextAreaElement>(null);
  const [empty, setEmpty] = useState(false);
  const { rows, email, failed, brief } = person,
    name = person.respondent ?? 'No name given',
    of = (place: Row['place']) => rows.filter((row) => row.place === place),
    message = of('message')[0],
    key = of('key'),
    missing = of('missing'),
    rest = of('rest').filter(
      ({ answer }) => answer !== email && answer !== person.respondent,
    ),
    briefed = reading || brief !== null,
    shown = message ? [message, ...key] : key,
    facts: Row[] = person.outcome
      ? [
          ...key,
          { label: 'They were shown', answer: person.outcome, place: 'key' },
        ]
      : key,
    // The brief replaces the answers on the card, never the way to read them.
    folded = briefed ? [...shown, ...rest] : rest,
    count = folded.length + person.more;
  function send(animate: boolean) {
    if (reply.body.trim()) return onSend(animate);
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
      {brief?.spam && (
        <p className="today-failed">
          This looks like spam. If it isn’t, reply as usual.
        </p>
      )}
      {briefed ? (
        <>
          <EnquiryBrief brief={brief} rows={rows} />
          {/* The only way to reach them. */}
          {!email && key.length > 0 && <Answers rows={key} />}
        </>
      ) : (
        <>
          {message && <Message row={message} />}
          {facts.length > 0 && <Answers rows={facts} />}
          {missing.length > 0 && (
            <p className="today-missing">
              <strong>Not answered:</strong>{' '}
              {missing.map(({ label }) => label).join(', ')}
            </p>
          )}
        </>
      )}
      {count > 0 && (
        <details className="today-rest">
          <summary>
            {!briefed
              ? `${count} more ${count === 1 ? 'answer' : 'answers'}`
              : count === 1
                ? 'Their answer'
                : `All ${count} answers`}
          </summary>
          <Answers rows={folded} />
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
            <ReplyBox
              id={id}
              field={field}
              reply={reply}
              empty={empty}
              note={`Goes to ${email}. Their answer comes to ${replyTo}.`}
              calls={calls}
              workspaceId={workspaceId}
              onWrite={(body, offerCall) => {
                setEmpty(false);
                onWrite(body, offerCall);
              }}
              onChoose={(body, offerCall) => {
                setEmpty(false);
                onChoose(body, offerCall);
              }}
              onSend={() => send(false)}
            />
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
                {/* The tick itself can be scrolled out of sight. */}
                {calls === 'ready' && reply.offerCall
                  ? 'Send with call times'
                  : 'Send reply'}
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
