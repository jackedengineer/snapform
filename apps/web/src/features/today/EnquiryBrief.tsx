import type { WaitingEnquiry } from '@snapform/contracts/enquiries';
import type { AssistantBrief } from '@snapform/contracts/enquiry-assistant';
import { moodOf, sourcesOf } from './brief';
type Row = WaitingEnquiry['rows'][number];
export function Answers({ rows }: { rows: Row[] }) {
  return (
    <dl className="today-facts">
      {rows.map((row, index) => (
        <div key={index}>
          <dt>{row.label}</dt>
          <dd dir="auto">{row.answer}</dd>
        </div>
      ))}
    </dl>
  );
}
/** Vicky, drawn once in `public/vicky/perch.svg` with a group for each mood. */
export function Vicky({ mood }: { mood: string }) {
  return (
    <svg
      className="vicky"
      // Asleep, her head hangs further left than any other pose reaches.
      viewBox={mood === 'resting' ? '10 0 380 400' : '30 0 340 400'}
      aria-hidden="true"
    >
      <use href={`/vicky/perch.svg#${mood}`} />
    </svg>
  );
}
const kinds: Record<AssistantBrief['points'][number]['kind'], string> = {
  fits: 'Fits',
  concern: 'Check',
  missing: 'Missing',
  asks: 'They ask',
};
type Line = {
  kind?: keyof typeof kinds;
  text: string;
  from: readonly number[];
};
/** One line of the brief. Opening it shows the client's own words. */
function Claim({ line, rows }: { line: Line; rows: Row[] }) {
  const sources = sourcesOf(line.from, rows),
    text = (
      <>
        {line.kind && <b data-kind={line.kind}>{kinds[line.kind]}</b>}
        <span dir="auto">{line.text}</span>
      </>
    );
  if (!sources.length) return <p className="today-line">{text}</p>;
  return (
    <details>
      <summary className="today-line">{text}</summary>
      <Answers rows={sources} />
    </details>
  );
}
/** Vicky sits on the card. Once she has read the answers, she opens what she found. */
export function Perch({
  id,
  brief,
  rows,
}: {
  id: string;
  brief: AssistantBrief | null;
  rows: Row[];
}) {
  const bird = <Vicky mood={moodOf(brief)} />;
  // With nothing behind the headline, opening her would only repeat it.
  if (
    !brief ||
    !(brief.points.length || sourcesOf(brief.summary.from, rows).length)
  )
    return <span className="today-perch">{bird}</span>;
  return (
    <>
      <button
        type="button"
        className="today-perch"
        popoverTarget={id}
        aria-label="What Vicky found"
      >
        {bird}
      </button>
      <div
        id={id}
        className="menu today-why"
        popover="auto"
        // Opens under Vicky, flush with the card she stands on, wherever the
        // page has scrolled to.
        onBeforeToggle={({ currentTarget: bubble }) => {
          const bird = bubble.previousElementSibling!,
            card = bird.parentElement!.getBoundingClientRect();
          bubble.style.top = `${bird.getBoundingClientRect().bottom + scrollY + 8}px`;
          bubble.style.right = `${document.documentElement.clientWidth - card.right}px`;
        }}
      >
        {/* Kept apart from the rows an account menu has. */}
        <div>
          <p className="today-label">What Vicky found</p>
          {[brief.summary, ...brief.points].map((line, index) => (
            <Claim key={index} line={line} rows={rows} />
          ))}
        </div>
      </div>
    </>
  );
}
