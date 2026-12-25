import { useState } from 'react';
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
export function EnquiryBrief({
  brief,
  rows,
}: {
  brief: AssistantBrief | null;
  rows: Row[];
}) {
  // Only a brief that arrives while someone watches needs to fade in.
  const [watched] = useState(!brief);
  return (
    <div className="today-brief" aria-busy={!brief}>
      {/* One row from start to finish, so only the bird and the words change. */}
      <div className="today-to today-vicky">
        <img
          src={`/vicky/${moodOf(brief)}.svg`}
          alt=""
          width="48"
          height="48"
        />
        <p role="status">
          {!brief ? (
            'Vicky is reading their answers…'
          ) : (
            <>
              {watched && (
                <span className="visually-hidden">
                  The summary and reply are ready.{' '}
                </span>
              )}
              Read by Vicky. Open a line to see their own words.
            </>
          )}
        </p>
      </div>
      {brief && (
        <div className={watched ? 'today-arrived' : undefined}>
          {[brief.summary, ...brief.points].map((line, index) => (
            <Claim key={index} line={line} rows={rows} />
          ))}
        </div>
      )}
    </div>
  );
}
