import { useState } from 'react';
import { formatRelativeTime } from '@snapform/contracts/response-display';
import type { Today, WaitingEnquiry } from '@snapform/contracts/enquiries';
import { NextCalls } from './NextCalls';
import { capital, dayTime, replyTime, statusOf } from './today';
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
const since = (item: WaitingEnquiry, now: number) =>
  item.brief?.spam
    ? 'Looks like spam'
    : item.why === 'new'
      ? formatRelativeTime(item.submittedAt, now)
      : reasons[item.why];
/** Whoever is next, as the edges of the cards behind this one. */
export function Waiting({
  others,
  onOpen,
}: {
  others: WaitingEnquiry[];
  onOpen: (id: string, animate: boolean) => void;
}) {
  if (!others.length) return null;
  const now = Date.now();
  return (
    <ul className="today-stack" aria-label="Next">
      {others.slice(0, 2).map((item) => (
        <li key={item.id} style={row('waiting', item.id)}>
          <button
            type="button"
            onClick={(event) => onOpen(item.id, event.detail > 0)}
          >
            <b dir="auto">{item.respondent ?? nobody}</b>
            <span>{since(item, now)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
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
const some = (count: number, one: string, many = one) =>
  count ? [`${count} ${count === 1 ? one : many}`] : [];
/** Everything that isn't the person in front of you, behind one line. */
export function TodayMore({
  today,
  others,
  canAnswer,
  onOpen,
  onPutBack,
  onCancelled,
  workspaceId,
}: {
  today: Today;
  /** Whoever waits behind the two card edges. */
  others: WaitingEnquiry[];
  canAnswer: boolean;
  onOpen: (id: string, animate: boolean) => void;
  onPutBack: (entry: Entry) => Promise<void>;
  onCancelled: (gone: boolean) => Promise<unknown>;
  workspaceId: string;
}) {
  const { later, done, week } = today,
    calls = today.calls?.next ?? [],
    now = new Date(),
    // Those not loaded yet arrive as the owner works through these.
    more = today.waitingCount - today.waiting.length + others.length;
  return (
    <details className="today-more">
      <summary>
        {[
          ...some(more, 'more waiting'),
          ...some(calls.length, 'call', 'calls'),
          ...some(later.length, 'later'),
          ...some(done.length, 'done today'),
        ].join(', ') || 'Last 7 days'}
      </summary>
      <div>
        {calls.length > 0 && (
          <NextCalls
            calls={calls}
            workspaceId={workspaceId}
            canAnswer={canAnswer}
            onCancelled={onCancelled}
          />
        )}
        {others.length > 0 && (
          <section>
            <h2>Waiting</h2>
            <ul>
              {others.map((item) => (
                <li key={item.id} style={row('waiting', item.id)}>
                  <b dir="auto">{item.respondent ?? nobody}</b>
                  <span>{since(item, now.getTime())}</span>
                  <button
                    type="button"
                    className="text-button"
                    aria-label={`Open ${item.respondent ?? 'this enquiry'}`}
                    onClick={(event) => onOpen(item.id, event.detail > 0)}
                  >
                    Open
                  </button>
                </li>
              ))}
            </ul>
            {more > others.length && (
              <p>
                {more - others.length} more appear as you work through these.
              </p>
            )}
          </section>
        )}
        {later.length > 0 && (
          <section>
            <h2>Later</h2>
            <ul>
              {later.map((item) => (
                <li key={item.id} style={row('later', item.id)}>
                  <b dir="auto">{item.respondent ?? nobody}</b>
                  <span>{capital(dayTime(item.until, now))}</span>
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
        {canAnswer && today.waiting.length > 0 && (
          <p className="today-keys">
            <kbd>J</kbd> <kbd>K</kbd> move,{' '}
            <kbd>{mac ? '⌘' : 'Ctrl'} Enter</kbd> send, <kbd>Z</kbd> undo
          </p>
        )}
      </div>
    </details>
  );
}
