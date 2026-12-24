import { useState } from 'react';
import type { NextCall } from '@snapform/contracts/enquiries';
import { cancelCall } from './api';
import { capital, dayTime } from './today';
function Call({
  call,
  workspaceId,
  canAnswer,
  onCancelled,
}: {
  call: NextCall;
  workspaceId: string;
  canAnswer: boolean;
  onCancelled: (gone: boolean) => Promise<unknown>;
}) {
  const [step, setStep] = useState<'ask' | 'busy' | 'back' | null>(null),
    [problem, setProblem] = useState('');
  const { id, callId, startsAt, respondent, place } = call,
    name = respondent ?? 'No name given',
    asking = step === 'ask' || step === 'busy';
  async function cancel() {
    if (step === 'busy') return;
    setStep('busy');
    setProblem('');
    let gone = true;
    try {
      await cancelCall(workspaceId, id, callId);
    } catch (error) {
      gone = false;
      setProblem(error instanceof Error ? error.message : 'Try again.');
    }
    // Either way the list may have changed.
    await onCancelled(gone);
    setStep('back');
  }
  return (
    <li style={{ viewTransitionName: `call-${callId}` }}>
      <b dir="auto">{name}</b>
      <time dateTime={startsAt}>{capital(dayTime(startsAt, new Date()))}</time>
      {canAnswer && !asking && (
        <button
          type="button"
          className="text-button"
          aria-label={`Cancel the call with ${name}`}
          // The keyboard comes back to where it was before the question.
          autoFocus={step === 'back'}
          onClick={() => setStep('ask')}
        >
          Cancel
        </button>
      )}
      <p dir="auto">
        {/^https:\/\/\S+$/.test(place) ? (
          <a href={place} target="_blank" rel="noopener noreferrer">
            Join the call
          </a>
        ) : (
          place
        )}
      </p>
      {asking && (
        <div role="group" aria-label="Cancel this call?">
          <p>Cancel this call? We’ll email them, and they can pick again.</p>
          <button
            type="button"
            className="text-button"
            autoFocus
            aria-disabled={step === 'busy'}
            onClick={() => void cancel()}
          >
            {step === 'busy' ? 'Cancelling…' : 'Cancel the call'}
          </button>
          <button
            type="button"
            className="text-button"
            disabled={step === 'busy'}
            onClick={() => setStep('back')}
          >
            Keep it
          </button>
        </div>
      )}
      {problem && <p role="alert">{problem}</p>}
    </li>
  );
}
export function NextCalls({
  calls,
  ...shared
}: {
  calls: readonly NextCall[];
  workspaceId: string;
  canAnswer: boolean;
  onCancelled: (gone: boolean) => Promise<unknown>;
}) {
  return (
    <section className="today-calls">
      <h2>Calls</h2>
      <ul>
        {calls.map((call) => (
          <Call key={call.callId} call={call} {...shared} />
        ))}
      </ul>
    </section>
  );
}
