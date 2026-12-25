import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { formatRelativeTime } from '@snapform/contracts/response-display';
import type { Today } from '@snapform/contracts/enquiries';
import { NextCalls } from './NextCalls';
import { dayTime, replyTime, statusOf } from './today';
type Entry = Today['later'][number] | Today['done'][number];
const mac =
  typeof navigator !== 'undefined' && /Mac|iP/.test(navigator.userAgent);
const nobody = 'No name given';
const reasons = { failed: 'Reply didn’t arrive', due: 'Back now' };
// Rows keep a name within their list, so the queue closes up around whoever just
// left. Changing lists fades: flying there would cross everyone in between.
const row = (list: string, id: string) => ({
  viewTransitionName: `${list}-${id}`,
});
function PutBack({
  entry,
  onPutBack,
}: {
  entry: Entry;
  onPutBack: (entry: Entry) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="text-button"
      disabled={busy}
      aria-label={`Put ${entry.respondent ?? 'this enquiry'} back in the queue`}
      onClick={() => {
        setBusy(true);
        void onPutBack(entry).finally(() => setBusy(false));
      }}
    >
      Put back
    </button>
  );
}
export function TodayLists({
  today,
  current,
  canAnswer,
  onOpen,
  onPutBack,
  onCancelled,
  workspaceId,
}: {
  today: Today;
  current: string | undefined;
  canAnswer: boolean;
  onOpen: (id: string, animate: boolean) => void;
  onPutBack: (entry: Entry) => Promise<void>;
  onCancelled: (gone: boolean) => Promise<unknown>;
  workspaceId: string;
}) {
  const { waiting, waitingCount, later, done, week } = today,
    now = new Date();
  return (
    <aside className="today-side" aria-label="Your enquiries">
      {today.calls && today.calls.next.length > 0 && (
        <NextCalls
          calls={today.calls.next}
          workspaceId={workspaceId}
          canAnswer={canAnswer}
          onCancelled={onCancelled}
        />
      )}
      {waiting.length > 1 && (
        <section>
          <h2>Waiting</h2>
          <ul>
            {waiting.map((item) => (
              <li key={item.id} style={row('waiting', item.id)}>
                <button
                  type="button"
                  aria-current={item.id === current || undefined}
                  onClick={(event) => onOpen(item.id, event.detail > 0)}
                >
                  <b dir="auto">{item.respondent ?? nobody}</b>
                  <span>
                    {item.brief?.spam
                      ? 'Looks like spam'
                      : item.why === 'new'
                        ? formatRelativeTime(item.submittedAt, now.getTime())
                        : reasons[item.why]}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {waitingCount > waiting.length && (
            <p>
              {waitingCount - waiting.length} more appear as you work through
              these.
            </p>
          )}
        </section>
      )}
      {today.assistant === 'available' && today.role === 'owner' && (
        <section>
          <h2>Have replies ready for you</h2>
          <div className="today-vicky">
            <img src="/vicky/calm.svg" alt="" width="48" height="48" />
            <p>
              Vicky, Snapform’s AI assistant, can read each enquiry, sum it up
              and write a reply for you to check and send.
            </p>
          </div>
          <Link
            className="text-button"
            to="/workspaces/$workspaceId/business"
            params={{ workspaceId }}
          >
            Set it up
          </Link>
        </section>
      )}
      {later.length > 0 && (
        <section>
          <h2>Later</h2>
          <ul>
            {later.map((item) => (
              <li key={item.id} style={row('later', item.id)}>
                <b dir="auto">{item.respondent ?? nobody}</b>
                <span>Back {dayTime(item.until, now)}</span>
                {canAnswer && <PutBack entry={item} onPutBack={onPutBack} />}
              </li>
            ))}
          </ul>
        </section>
      )}
      {done.length > 0 && (
        <section>
          <h2>Done today</h2>
          <ul>
            {done.map((item) => (
              <li key={item.id} style={row('done', item.id)}>
                <b dir="auto">{item.respondent ?? nobody}</b>
                <span>{statusOf(item)}</span>
                {item.reply ? (
                  <details>
                    <summary>Read reply</summary>
                    <p dir="auto">{item.reply.body}</p>
                  </details>
                ) : (
                  canAnswer && <PutBack entry={item} onPutBack={onPutBack} />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2>Last 7 days</h2>
        <p>
          {week.received} {week.received === 1 ? 'enquiry' : 'enquiries'},{' '}
          {week.answered} answered from Snapform.
          {week.typicalMinutes !== null &&
            ` You usually reply within ${replyTime(week.typicalMinutes)}.`}
        </p>
      </section>
      {canAnswer && waiting.length > 0 && (
        <p className="today-keys">
          <kbd>J</kbd> <kbd>K</kbd> move, <kbd>{mac ? '⌘' : 'Ctrl'} Enter</kbd>{' '}
          send, <kbd>Z</kbd> undo
        </p>
      )}
    </aside>
  );
}
