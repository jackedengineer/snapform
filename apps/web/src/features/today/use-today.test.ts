import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Today } from '@snapform/contracts/enquiries';
import { sendReply, setState } from './api';
import { dayTime } from './today';
import { useToday } from './use-today';
// A page's worth of React, small enough to read: state lives in numbered
// cells, and calling the hook again is a render.
const page = vi.hoisted(() => ({
  cells: [] as unknown[],
  at: 0,
  data: undefined as unknown,
}));
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useState(first: unknown) {
    const cell = page.at++;
    if (!(cell in page.cells))
      page.cells[cell] = typeof first === 'function' ? first() : first;
    return [
      page.cells[cell],
      (next: unknown) => {
        page.cells[cell] =
          typeof next === 'function' ? next(page.cells[cell]) : next;
      },
    ];
  },
  useRef: (current: unknown) => (page.cells[page.at++] ??= { current }),
  useEffect() {},
}));
vi.mock('react-dom', () => ({ flushSync: (update: () => void) => update() }));
vi.mock('@tanstack/react-query', () => ({
  useQuery: () => ({
    data: page.data,
    dataUpdatedAt: 1,
    refetch: () => Promise.resolve(),
  }),
}));
vi.mock('./use-briefs', () => ({ useBriefs: () => new Map() }));
vi.mock('./api');
const asha = {
  id: 'asha',
  formId: 'form',
  formTitle: 'Website enquiry',
  submittedAt: '2026-12-24T08:00:00.000Z',
  respondent: 'Asha',
  rows: [],
  more: 0,
  outcome: null,
  email: 'asha@example.invalid',
  why: 'new' as const,
  failed: null,
  brief: null,
};
const data: Today = {
  role: 'owner',
  started: true,
  assistant: 'off',
  waitingCount: 1,
  waiting: [asha],
  later: [],
  done: [],
  week: { received: 1, answered: 0, typicalMinutes: null },
};
function render() {
  // Twice, because the hook settles on its person during the first pass.
  for (let pass = 0; pass < 2; pass++) {
    page.at = 0;
    useToday('user', 'space');
  }
  page.at = 0;
  return useToday('user', 'space');
}
const frame = () => new Promise((resolve) => setTimeout(resolve, 30));
beforeEach(() => {
  page.cells = [];
  page.data = data;
  // A browser that animates: the page changes one frame after it is asked to.
  vi.stubGlobal('document', {
    documentElement: { dataset: {} },
    startViewTransition(change: () => void) {
      setTimeout(change, 10);
      return { ready: Promise.resolve() };
    },
  });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});
afterEach(() => vi.unstubAllGlobals());

it('puts the person back and says so when a reply fails at once', async () => {
  vi.mocked(sendReply).mockRejectedValue(new Error('You’re offline.'));
  render().reply(asha, { id: 'reply', body: 'Hello Asha' }, true, () => {});
  await frame();
  const { today, notice } = render();
  expect(today?.waiting.map(({ id }) => id)).toEqual(['asha']);
  expect(today?.done).toEqual([]);
  expect(notice?.text).toBe('Nothing changed for Asha. You’re offline.');
  expect(notice?.undo).toBeUndefined();
});

it('gives the time someone comes back the way the Later list does', async () => {
  vi.mocked(setState).mockResolvedValue(undefined as never);
  render().later(asha, true);
  await frame();
  const { today, notice } = render();
  expect(notice?.text).toBe(
    `Asha comes back ${dayTime(today!.later[0]!.until, new Date())}.`,
  );
});

it('keeps a sent reply under Done with its undo', async () => {
  vi.mocked(sendReply).mockResolvedValue(undefined as never);
  render().reply(asha, { id: 'reply', body: 'Hello Asha' }, true, () => {});
  await frame();
  const { today, notice } = render();
  expect(today?.waiting).toEqual([]);
  expect(today?.done.map(({ id }) => id)).toEqual(['asha']);
  expect(notice?.text).toBe('Sending to Asha.');
  expect(notice?.undo?.item.id).toBe('asha');
});

it('leaves the person under Done when an undo fails at once', async () => {
  vi.mocked(setState)
    .mockResolvedValueOnce(undefined as never)
    .mockRejectedValueOnce(new Error('You’re offline.'));
  render().done(asha, true);
  await frame();
  const undo = render().notice?.undo;
  // The server now has Asha as done.
  const { id, formId, formTitle, submittedAt, respondent } = asha;
  page.data = {
    ...data,
    waitingCount: 0,
    waiting: [],
    done: [
      {
        id,
        formId,
        formTitle,
        submittedAt,
        respondent,
        at: '2026-12-24T09:00:00.000Z',
        by: null,
        reply: null,
      },
    ],
  } satisfies Today;
  render().undo(undo!, true, () => {});
  await frame();
  const { today, notice } = render();
  expect(today?.waiting).toEqual([]);
  expect(today?.done.map(({ id }) => id)).toEqual(['asha']);
  expect(notice?.text).toBe('Undo didn’t work. You’re offline.');
});
