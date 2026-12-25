import type { RefObject } from 'react';
import { Link } from '@tanstack/react-router';
import { REPLY_LENGTH } from '@snapform/contracts/enquiries';
import type { replyChoices } from './brief';
export function ReplyBox({
  id,
  field,
  reply: { body, offerCall, options },
  empty,
  note,
  calls,
  workspaceId,
  onWrite,
  onChoose,
  onSend,
}: {
  id: string;
  field: RefObject<HTMLTextAreaElement | null>;
  reply: ReturnType<typeof replyChoices>;
  empty: boolean;
  note: string;
  calls: 'ready' | 'unset' | 'off';
  workspaceId: string;
  onWrite: (body: string, offerCall: boolean) => void;
  onChoose: (body: string, offerCall: boolean) => void;
  onSend: () => void;
}) {
  // The reply in the box has the main button. These are the other ways to go.
  const others = options.filter((option) => option.body !== body);
  return (
    <div className="today-reply">
      <textarea
        ref={field}
        dir="auto"
        rows={4}
        maxLength={REPLY_LENGTH}
        value={body}
        placeholder="Write a reply"
        aria-label="Your reply"
        aria-invalid={empty}
        aria-describedby={`${id}-to`}
        // Someone about to write keeps an empty box, even if a reply arrives.
        onFocus={() => {
          if (!body) onWrite('', offerCall);
        }}
        onChange={(event) => onWrite(event.target.value, offerCall)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey))
            return;
          event.preventDefault();
          if (!event.repeat) onSend();
        }}
      />
      {others.length > 0 && (
        <p className="today-choices">
          Or
          {others.map((option) => (
            <button
              key={option.label}
              type="button"
              onClick={() => onChoose(option.body, option.offerCall)}
            >
              {option.label}
            </button>
          ))}
        </p>
      )}
      <p id={`${id}-to`} className="today-to">
        {empty ? <strong role="alert">Write a reply first.</strong> : note}
      </p>
      {calls === 'ready' && (
        <label className="today-offer">
          <input
            type="checkbox"
            checked={offerCall}
            onChange={(event) => onChoose(body, event.target.checked)}
          />
          <span>
            Let them pick a time for a call
            {offerCall && (
              <small>
                Your email ends with a button that shows them your open times.
              </small>
            )}
          </span>
        </label>
      )}
      {calls === 'unset' && (
        <p className="today-to">
          Want them to pick a time for a call?{' '}
          <Link to="/workspaces/$workspaceId/calls" params={{ workspaceId }}>
            Set your call hours
          </Link>
        </p>
      )}
    </div>
  );
}
