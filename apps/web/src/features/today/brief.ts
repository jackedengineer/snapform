import type { WaitingEnquiry } from '@snapform/contracts/enquiries';
import { formatRelativeTime } from '@snapform/contracts/response-display';
import type {
  AssistantBrief,
  BriefReceipt,
} from '@snapform/contracts/enquiry-assistant';
/** `own` is what the person last wrote, kept when they try a ready reply. */
export type Draft = {
  id: string;
  body: string;
  own?: string;
  /** Whether the client gets a button to pick a call time. */
  offerCall?: boolean;
};
type Choice = { label: string; body: string; offerCall: boolean };
const labels: Record<AssistantBrief['replies'][number]['intent'], string> = {
  answer: 'Answer them',
  ask: 'Ask what’s missing',
  call: 'Suggest a call',
  smaller: 'Offer a smaller start',
  decline: 'Say no kindly',
};
export function replyChoices(
  { brief, failed }: Pick<WaitingEnquiry, 'brief' | 'failed'>,
  draft: Draft | undefined,
  name: string,
): { body: string; offerCall: boolean; options: Choice[]; send: string } {
  const replies = brief?.replies ?? [],
    ready = replies.map(({ intent, body }) => ({
      label: labels[intent],
      body: `${body}\n\n${name}`.trim(),
      offerCall: intent === 'call',
    }));
  const offerCall =
    draft?.offerCall ?? (!draft && !failed && ready[0]?.offerCall === true);
  const body = draft?.body ?? failed?.body ?? ready[0]?.body ?? '',
    own = draft?.own ?? failed?.body ?? '';
  const options = [...ready];
  if (own.trim() && !ready.some((reply) => reply.body === own))
    options.push({
      label: 'Your version',
      body: own,
      // A call ticked by a suggestion doesn't follow them back to their words.
      offerCall: offerCall && own === body,
    });
  // The one reply already in the box is not a choice.
  const same = options.every((option) => option.body === body);
  // The button says what the reply in the box does.
  const intent =
    replies[ready.findIndex((reply) => reply.body === body)]?.intent;
  return {
    body,
    offerCall,
    options: same ? [] : options,
    send: !intent
      ? 'Send reply'
      : intent === 'answer'
        ? 'Send answer'
        : labels[intent],
  };
}
/** The few words that say who is waiting and what matters about them. */
export function saying(
  person: Pick<
    WaitingEnquiry,
    'respondent' | 'formTitle' | 'submittedAt' | 'email' | 'failed' | 'brief'
  >,
  reading: boolean,
  now: number,
) {
  const { brief, failed } = person,
    name = person.respondent ?? 'No name given',
    form = person.formTitle || 'Untitled form',
    time = formatRelativeTime(person.submittedAt, now);
  const trouble = failed
    ? failed.certain
      ? `Your last reply didn’t reach ${person.email ?? 'this person'}. Check the address, or try another way to reach them.`
      : 'We couldn’t confirm that your last reply was sent, so it may have arrived.'
    : brief?.spam
      ? 'This looks like spam. If it isn’t, reply as usual.'
      : null;
  return {
    over: brief ? `${name} · ${time}` : undefined,
    title: brief ? brief.summary.text : name,
    sub:
      trouble ??
      brief?.points[0]?.text ??
      (reading
        ? 'Vicky is reading their answers…'
        : brief
          ? form
          : `${form} · ${time}`),
    warn: trouble !== null,
  };
}
/** Which picture of Vicky, from `public/vicky`, goes with the brief. */
export function moodOf(brief: AssistantBrief | null) {
  if (!brief) return 'reading';
  const has = (kind: AssistantBrief['points'][number]['kind']) =>
    brief.points.some((point) => point.kind === kind);
  if (brief.spam || has('concern')) return 'found';
  return has('missing') ? 'unsure' : 'ready';
}
/** The client's own words behind a line of the brief. */
export const sourcesOf = (
  from: readonly number[],
  rows: WaitingEnquiry['rows'],
) => from.flatMap((index) => (rows[index]?.answer ? [rows[index]] : []));

const patience = 8000;
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
/**
 * The brief, or null to carry on without it, or 'limit' when the plan's
 * readings for the month are used up. It never waits longer than a person
 * would: the server finishes anyway, so the next visit has it.
 */
export async function readBrief(
  ask: () => Promise<BriefReceipt>,
  wait = pause,
): Promise<AssistantBrief | 'limit' | null> {
  let waiting = true;
  async function answer() {
    try {
      while (waiting) {
        const receipt = await ask();
        if (receipt.state === 'ready') return receipt.brief;
        if (receipt.state !== 'reading')
          return receipt.state === 'limit' ? receipt.state : null;
        await wait(1500);
      }
    } catch {
      // The enquiry itself is already on the page.
    }
    return null;
  }
  const brief = await Promise.race([answer(), wait(patience).then(() => null)]);
  waiting = false;
  return brief;
}
