import type { EmailOutcome } from '@snapform/contracts/notifications';

// Owner emails and replies to clients: claim, authorize, send, record.
export async function dispatchEmails<Claim, Summary>(commands: {
  claim: () => Promise<Claim[]>;
  // Authorizes the send, then reads only its bounded summary; null when fenced out.
  prepare: (claim: Claim) => Promise<Summary | null>;
  send: (email: Claim & { summary: Summary }) => Promise<EmailOutcome>;
  record: (claim: Claim, outcome: EmailOutcome) => Promise<boolean>;
}) {
  const claims = await commands.claim();
  const result = {
    claimed: claims.length,
    accepted: 0,
    retry: 0,
    attention: 0,
    superseded: 0,
  };
  for (const claim of claims) {
    const summary = await commands.prepare(claim);
    if (!summary) {
      result.superseded++;
      continue;
    }
    const outcome = await commands.send({ ...claim, summary });
    if (!(await commands.record(claim, outcome))) result.superseded++;
    else if (outcome.status === 'needs_action') result.attention++;
    else result[outcome.status]++;
  }
  return result;
}
