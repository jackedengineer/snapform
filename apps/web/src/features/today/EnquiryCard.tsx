import { useId, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { Link } from '@tanstack/react-router';
import type { WaitingEnquiry } from '@snapform/contracts/enquiries';
import { saying } from './brief';
import type { replyChoices } from './brief';
import { Answers, Perch } from './EnquiryBrief';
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
  /** Vicky is reading this one now. */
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
  const [empty, setEmpty] = useState(false),
    // Reading is all a viewer can do here, so their answers start open.
    [open, setOpen] = useState(!canAnswer),
    // Only a brief that arrives while someone watches is announced.
    [watched] = useState(!person.brief);
  const { rows, email, brief } = person,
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
    say = saying(person, reading, Date.now()),
    // Nobody to write to, or spam with nothing written: the next step is to
    // clear it. Typing a reply brings the send button back.
    clears = !email || (brief?.spam === true && !reply.body.trim()),
    size = say.title.length;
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
    <>
      <header
        // Holds the room a brief usually needs, so the card doesn't jump.
        className={`today-say${reading || (watched && brief) ? ' today-held' : ''}`}
      >
        {say.over && (
          <p className="today-over" dir="auto">
            {say.over} · read by Vicky
          </p>
        )}
        <h1
          id={id}
          ref={heading}
          tabIndex={-1}
          dir="auto"
          data-long={size > 110 ? 2 : size > 48 ? 1 : undefined}
        >
          {say.title}
        </h1>
        <p dir="auto" className={say.warn ? 'today-warn' : undefined}>
          {say.sub}
        </p>
        <span className="visually-hidden" role="status">
          {watched && brief && 'The summary and reply are ready.'}
        </span>
      </header>
      <section className="today-card" aria-labelledby={id}>
        {briefed && <Perch id={`${id}-why`} brief={brief} rows={rows} />}
        {!briefed && shown.length + missing.length > 0 && (
          <div className="today-words">
            {message && <Message row={message} />}
            {facts.length > 0 && <Answers rows={facts} />}
            {missing.length > 0 && (
              <p className="today-label">
                <strong>Not answered:</strong>{' '}
                {missing.map(({ label }) => label).join(', ')}
              </p>
            )}
          </div>
        )}
        {!canAnswer ? (
          <p className="today-note">
            You can read enquiries here. An owner or editor can reply to them.
          </p>
        ) : email ? (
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
          <div className="today-note">
            They didn’t leave an email address, so there’s no reply to write
            here.
            {/* The only way to reach them. */}
            {briefed && key.length > 0 && <Answers rows={key} />}
          </div>
        )}
        <div className="today-actions">
          {canAnswer && (
            <>
              {!clears ? (
                <button
                  type="button"
                  className="button primary"
                  onClick={once(send)}
                >
                  {/* The tick itself can be scrolled out of sight. */}
                  {calls === 'ready' && reply.offerCall
                    ? 'Send with call times'
                    : reply.send}
                  <svg viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M8 13V3.5M3.5 8 8 3.5 12.5 8" />
                  </svg>
                </button>
              ) : (
                <button
                  type="button"
                  className="button primary"
                  onClick={once(onDone)}
                >
                  Done
                </button>
              )}
              <button type="button" onClick={once(onLater)}>
                Later
              </button>
            </>
          )}
          <button
            type="button"
            aria-expanded={open}
            aria-controls={`${id}-all`}
            onClick={() => setOpen(!open)}
          >
            {briefed ? 'Answers' : 'More'}
          </button>
        </div>
        <div
          id={`${id}-all`}
          className="today-fold"
          data-open={open || undefined}
        >
          <div>
            {folded.length > 0 && <Answers rows={folded} />}
            <p>
              {person.more > 0 &&
                `${person.more} more ${person.more === 1 ? 'answer is' : 'answers are'} in the full response. `}
              <Link
                to="/workspaces/$workspaceId/responses/$formId"
                params={{ workspaceId, formId: person.formId }}
                search={{ response: person.id }}
              >
                Open the full response
              </Link>
            </p>
            {canAnswer && !clears && (
              <button
                type="button"
                className="text-button"
                onClick={once(onDone)}
              >
                Already handled
              </button>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
