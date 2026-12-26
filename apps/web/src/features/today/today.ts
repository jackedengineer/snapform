import type { Today, WaitingEnquiry } from '@snapform/contracts/enquiries';
type Done = Today['done'][number];
type Person = { item: WaitingEnquiry; index: number };
/** Something just done, shown at once and dropped when the server agrees. */
export type Act = Person &
  (
    | { to: 'waiting' }
    | { to: 'later'; until: string }
    | {
        to: 'done';
        at: string;
        reply?: { id: string; body: string; offerCall?: boolean };
      }
  );
const summary = ({
  id,
  formId,
  formTitle,
  submittedAt,
  respondent,
}: WaitingEnquiry) => ({ id, formId, formTitle, submittedAt, respondent });
// The page is the server's answer with these acts on top. Applying an act the
// server already knows about changes nothing, so a refresh never makes it jump.
export function apply(today: Today, acts: Iterable<Act>): Today {
  let { waiting, waitingCount, later, done } = today;
  for (const act of acts) {
    const { id } = act.item,
      known = done.find((item) => item.id === id),
      was = waiting.length;
    waiting = waiting.filter((item) => item.id !== id);
    later = later.filter((item) => item.id !== id);
    done = done.filter((item) => item.id !== id);
    if (act.to === 'waiting')
      waiting = waiting.toSpliced(act.index, 0, act.item);
    else if (act.to === 'later')
      later = [...later, { ...summary(act.item), until: act.until }].sort(
        (a, b) => a.until.localeCompare(b.until),
      );
    else
      done = [
        known && known.reply?.id === act.reply?.id
          ? known
          : {
              ...summary(act.item),
              at: act.at,
              by: null,
              reply: act.reply
                ? { id: act.reply.id, body: act.reply.body, status: 'pending' }
                : null,
            },
        ...done,
      ];
    waitingCount += waiting.length - was;
  }
  return { ...today, waiting, waitingCount, later, done };
}
/**
 * Who to show. When the person being read leaves the list, whoever takes their
 * place is next, or the last person when nobody does. Someone a link asked for
 * comes first while they are in the list.
 */
export function pick<T extends { id: string }>(
  list: readonly T[],
  { id, index }: { id: string | null; index: number },
  asked?: string,
): { person: T | undefined; index: number } {
  const find = (who?: string | null) =>
    list.findIndex((item) => item.id === who);
  const wanted = find(asked),
    at = wanted < 0 ? find(id) : wanted;
  const next = at < 0 ? Math.max(0, Math.min(index, list.length - 1)) : at;
  return { person: list[next], index: next };
}
export const dayStart = (now: Date) =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
export const tomorrowMorning = (now: Date) =>
  new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    9,
  ).toISOString();
/** "today at 9:00", "tomorrow at 9:00" or "Fri 26 Dec at 9:00" */
export function dayTime(at: string, now: Date, locale?: string): string {
  const date = new Date(at),
    time = date.toLocaleTimeString(locale, { timeStyle: 'short' }),
    day = dayStart(date);
  const name =
    day === dayStart(now)
      ? 'today'
      : day === dayStart(new Date(tomorrowMorning(now)))
        ? 'tomorrow'
        : date
            .toLocaleDateString(locale, {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
            })
            .replace(',', '');
  return `${name} at ${time}`;
}
const words: Partial<Record<NonNullable<Done['reply']>['status'], string>> = {
  accepted: 'Sent',
  delivered: 'Delivered',
  complained: 'Marked as spam',
};
export function statusOf({ by, reply }: Pick<Done, 'by' | 'reply'>): string {
  const status = reply ? (words[reply.status] ?? 'Sending…') : 'Done';
  return by ? `${status} by ${by}` : status;
}
export function replyTime(minutes: number): string {
  const [count, unit] =
    minutes < 60
      ? [Math.max(1, minutes), 'minute']
      : minutes < 60 * 36
        ? [Math.round(minutes / 60), 'hour']
        : [Math.round(minutes / 1440), 'day'];
  if (count === 1 && unit === 'minute') return 'a minute';
  return `${count} ${unit}${count === 1 ? '' : 's'}`;
}
export const capital = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);
