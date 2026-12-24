import type { RefObject } from 'react';
import { REPLY_LENGTH } from '@snapform/contracts/enquiries';
import type { replyChoices } from './brief';
export function ReplyBox({
  id,
  field,
  reply: { body, options },
  empty,
  note,
  onWrite,
  onChoose,
  onSend,
}: {
  id: string;
  field: RefObject<HTMLTextAreaElement | null>;
  reply: ReturnType<typeof replyChoices>;
  empty: boolean;
  note: string;
  onWrite: (body: string) => void;
  onChoose: (body: string) => void;
  onSend: () => void;
}) {
  return (
    <div className="today-reply">
      <div className="today-choices">
        <label htmlFor={`${id}-reply`}>Your reply</label>
        {options.map((option) => (
          <button
            key={option.label}
            type="button"
            aria-pressed={option.body === body}
            onClick={() => onChoose(option.body)}
          >
            {option.label}
          </button>
        ))}
      </div>
      <textarea
        id={`${id}-reply`}
        ref={field}
        dir="auto"
        rows={4}
        maxLength={REPLY_LENGTH}
        value={body}
        aria-invalid={empty}
        aria-describedby={`${id}-to`}
        // Someone about to write keeps an empty box, even if a reply arrives.
        onFocus={() => {
          if (!body) onWrite('');
        }}
        onChange={(event) => onWrite(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey))
            return;
          event.preventDefault();
          if (!event.repeat) onSend();
        }}
      />
      <p id={`${id}-to`} className="today-to">
        {empty ? <strong role="alert">Write a reply first.</strong> : note}
      </p>
    </div>
  );
}
