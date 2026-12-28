import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import type { Today, WaitingEnquiry } from '@snapform/contracts/enquiries';
import { fetchToday, sendReply, setState, undoReply } from './api';
import { can } from '@snapform/contracts/workspace';
import { useBriefs } from './use-briefs';
import { apply, capital, dayTime, pick, tomorrowMorning } from './today';
import type { Act } from './today';
import type { Draft } from './brief';
export type Notice = {
  text: string;
  /** The act Undo reverses, for as long as that is possible. */
  undo?: Act;
  /** Someone to go back to when an action failed. */
  open?: string;
  key: number;
};
const calm = '(prefers-reduced-motion: reduce)';
// Pointer actions move the card and slide the queue. Keyboard ones are repeated
// all day, so they are instant. `after` runs once the page has changed, and
// `way` tells the stylesheet which way the card goes.
function show(
  update: () => void,
  after: () => void,
  animate: boolean,
  way = '',
) {
  const run = () => {
    flushSync(update);
    after();
  };
  if (
    !animate ||
    !('startViewTransition' in document) ||
    matchMedia(calm).matches
  )
    run();
  else {
    document.documentElement.dataset.way = way;
    // A newer change cuts an animation short, which is not an error.
    document.startViewTransition(run).ready.catch(() => {});
  }
}
const recent = 2 * 60 * 1000;
export function useToday(userId: string, workspaceId: string, wanted?: string) {
  const query = useQuery({
    queryKey: ['today', userId, workspaceId],
    queryFn: ({ signal }) => fetchToday(workspaceId, signal, wanted),
    // Only while a reply is on its way. Otherwise the page refreshes when the
    // person returns to it, so an open tab never keeps the database awake.
    refetchInterval: ({ state }) =>
      state.data?.done.some(
        ({ at, reply }) =>
          (reply?.status === 'pending' || reply?.status === 'sending') &&
          Date.now() - Date.parse(at) < recent,
      )
        ? 6000
        : false,
  });
  const [acts, setActs] = useState<ReadonlyMap<string, Act>>(new Map());
  const [current, setCurrent] = useState<{ id: string | null; index: number }>({
    id: null,
    index: 0,
  });
  const [notice, setNotice] = useState<Notice | null>(null);
  // The person a link asked for, until the page has looked for them once.
  const [asked, setAsked] = useState(wanted);
  const jobs = useRef(new Map<string, Promise<boolean>>());
  // The page's one heading: the person in front, or the words for nobody.
  const heading = useRef<HTMLHeadingElement>(null);
  const loaded = query.data && apply(query.data, acts.values());
  // Hold on to the person being read. A refresh may bring in someone more
  // urgent, and must not swap the card while a reply is being written.
  const { person: shown, index } = pick(loaded?.waiting ?? [], current, asked);
  const found = useBriefs(
    userId,
    workspaceId,
    loaded?.assistant === 'on' && can(loaded.role, 'enquiries.answer')
      ? loaded.waiting
      : [],
    index,
  );
  const withBrief = (item: WaitingEnquiry): WaitingEnquiry => ({
    ...item,
    brief: item.brief ?? found.get(item.id)?.brief ?? null,
  });
  const today = loaded && {
      ...loaded,
      waiting: loaded.waiting.map(withBrief),
    },
    person = shown && withBrief(shown);
  if (
    today &&
    ((person?.id ?? null) !== current.id || index !== current.index)
  ) {
    // Gone without being touched here: a teammate got there first.
    if (current.id && person?.id !== current.id)
      setNotice(
        (now) => now ?? { text: 'Someone else dealt with that one.', key: 1 },
      );
    setCurrent({ id: person?.id ?? null, index });
  }
  if (today && asked) {
    if (person?.id !== asked)
      setNotice(
        (now) =>
          now ?? { text: 'That enquiry isn’t waiting any more.', key: 1 },
      );
    setAsked(undefined);
  }
  // Acts whose request has finished. Any answer that arrives after that was
  // asked for after it too, so it already contains them.
  const settled = useRef(new Set<Act>());
  const drop = (gone: ReadonlySet<Act>) =>
    setActs((map) => new Map([...map].filter(([, act]) => !gone.has(act))));
  useEffect(() => {
    if (!settled.current.size) return;
    drop(settled.current);
    settled.current = new Set();
  }, [query.dataUpdatedAt]);

  const open = (id: string) => setCurrent({ id, index: 0 });
  const focus = () => heading.current?.focus();
  // Arriving starts at the heading without scrolling to it, even from the top
  // bar, whose link would otherwise keep focus outside the page and its keys.
  // Later, if the page takes away whatever had focus, move to the new person
  // so the keyboard keeps working.
  const arrived = useRef(false),
    ready = Boolean(today);
  useEffect(() => {
    if (!ready) return;
    const active = document.activeElement;
    if (arrived.current) {
      if (active === document.body) focus();
    } else if (
      !active?.closest('.today') &&
      !document.querySelector(':popover-open')
    )
      heading.current?.focus({ preventScroll: true });
    arrived.current = true;
  }, [ready, person?.id]);
  const say = (next: Omit<Notice, 'key'>) =>
    setNotice({ ...next, key: Date.now() });
  // Makes an act true. Later acts on the same person wait for earlier ones, so
  // an undo never overtakes the reply it undoes.
  function start(act: Act, work: () => Promise<Notice['text'] | null>) {
    const { id } = act.item,
      before = jobs.current.get(id) ?? Promise.resolve(true);
    const job = before.then(async (went) => {
      try {
        // Nothing to undo when the first act never happened.
        const problem = went || act.to !== 'waiting' ? await work() : null;
        if (problem) say({ text: problem });
        settled.current.add(act);
        return true;
      } catch (error) {
        drop(new Set([act]));
        say({
          text: `${act.to === 'waiting' ? 'Undo didn’t work.' : `Nothing changed for ${act.item.respondent ?? 'this enquiry'}.`} ${error instanceof Error ? error.message : ''}`,
          open: id,
        });
        return false;
      } finally {
        // Replaces any request already under way, which may be out of date.
        void query.refetch();
      }
    });
    jobs.current.set(id, job);
  }
  // Show the act, then make it true. An animated change reaches the page a
  // frame later, and a request that fails sooner than that (offline) must find
  // the act there to take it back.
  function leave(
    act: Act,
    text: string,
    animate: boolean,
    work: () => Promise<unknown>,
  ) {
    show(
      () => {
        setActs((map) => new Map(map).set(act.item.id, act));
        setCurrent({ id: null, index: act.index });
        say({ text, undo: act });
      },
      () => {
        focus();
        start(act, async () => {
          await work();
          return null;
        });
      },
      animate,
      act.to === 'done' && act.reply ? 'send' : 'aside',
    );
  }
  const name = (item: WaitingEnquiry) => item.respondent ?? 'this person';
  return {
    query,
    today,
    person,
    reading: !!person && !person.brief && !!found.get(person.id)?.reading,
    /** The plan's readings for the month ran out before this person. */
    limit: !!person && !person.brief && !!found.get(person.id)?.limit,
    notice,
    heading,
    dismiss: (key: number) =>
      setNotice((now) => (now?.key === key ? null : now)),
    open(id: string, animate: boolean) {
      show(() => open(id), focus, animate);
    },
    step(direction: 1 | -1) {
      const next = today?.waiting[index + direction];
      if (next) show(() => open(next.id), focus, false);
    },
    reply(
      item: WaitingEnquiry & { email: string },
      { id, body, offerCall = false }: Draft,
      animate: boolean,
      sent: () => void,
    ) {
      leave(
        {
          item,
          index,
          to: 'done',
          at: new Date().toISOString(),
          reply: { id, body: body.trim(), offerCall },
        },
        `Sending to ${name(item)}.`,
        animate,
        async () => {
          await sendReply(workspaceId, item.id, {
            id,
            to: item.email,
            body,
            // An API without call times refuses a field it doesn't know.
            ...(offerCall && { offerCall }),
          });
          sent();
        },
      );
    },
    later(item: WaitingEnquiry, animate: boolean) {
      const until = tomorrowMorning(new Date());
      leave(
        { item, index, to: 'later', until },
        `${capital(name(item))} comes back ${dayTime(until, new Date())}.`,
        animate,
        () => setState(workspaceId, item.id, { state: 'later', until }),
      );
    },
    done(item: WaitingEnquiry, animate: boolean) {
      leave(
        { item, index, to: 'done', at: new Date().toISOString() },
        `${capital(name(item))} is done.`,
        animate,
        () => setState(workspaceId, item.id, { state: 'done' }),
      );
    },
    undo(act: Act, animate: boolean, late: () => void) {
      const { item, index } = act,
        back: Act = { to: 'waiting', item, index };
      show(
        () => {
          setActs((map) => new Map(map).set(item.id, back));
          open(item.id);
          setNotice(null);
        },
        () => {
          focus();
          start(back, async () => {
            if (act.to !== 'done' || !act.reply) {
              await setState(workspaceId, item.id, { state: 'waiting' });
              return null;
            }
            const stopped = await undoReply(workspaceId, item.id, act.reply.id);
            if (stopped) return null;
            late();
            return `Too late to undo. Your reply to ${name(item)} is already on its way.`;
          });
        },
        animate,
        'back',
      );
    },
    /** From the Later and Done lists, which don't hold the whole enquiry. */
    async putBack(entry: Today['later'][number] | Today['done'][number]) {
      try {
        await setState(workspaceId, entry.id, { state: 'waiting' });
        await query.refetch();
        show(() => open(entry.id), focus, true);
      } catch (error) {
        say({ text: error instanceof Error ? error.message : 'Try again.' });
      }
    },
  };
}
