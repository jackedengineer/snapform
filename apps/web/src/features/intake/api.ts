import {
  intakeEnvelopeSchema,
  intakeConfigurationSchema,
} from '@snapform/contracts/intake';
import { publicFormEnvelopeSchema } from '@snapform/contracts/public-form';
import {
  intakeMutationSchema,
  intakeMutationReceiptSchema,
} from '@snapform/contracts/intake-progress';
import type { IntakeMutation } from '@snapform/contracts/intake-progress';
export type IntakeIdentity = { id: string; capability: string };
type Failure =
  | 'unavailable'
  | 'missing'
  | 'closed'
  | 'expired'
  | 'challenge'
  | 'conflict'
  | 'quota'
  | 'rate-limited'
  | 'invalid';
export class IntakeRequestError extends Error {
  constructor(
    readonly code: Failure,
    message: string,
  ) {
    super(message);
  }
}
const unavailable = () =>
  new IntakeRequestError(
    'unavailable',
    'We couldn’t confirm that request. Your answers have not been cleared.',
  );
const closed = () =>
  new IntakeRequestError(
    'closed',
    'This form isn’t accepting responses right now.',
  );
/**
 * What a respondent reads when the form or their saved response did not load.
 * Someone who has typed nothing is not told about answers; someone with saved
 * answers sees them below this message.
 */
export function loadFailureMessage(
  failure: unknown,
  saved: boolean,
  online: boolean,
) {
  if (failure instanceof IntakeRequestError && failure.code !== 'unavailable')
    return failure.message;
  if (!online)
    return saved
      ? 'You’re offline, so your saved response couldn’t be opened.'
      : 'You’re offline. Reconnect and this form will open.';
  return saved
    ? 'We couldn’t reach Snapform to open your saved response.'
    : 'Something went wrong on our side, not with your link. Try again in a moment.';
}
const limit = 20000;
async function request<T>(
  path: string,
  init: RequestInit,
  decode: (value: unknown) => T,
  absent: 'missing' | 'closed' | 'expired' = 'expired',
  timeout = limit,
): Promise<T> {
  try {
    const response = await fetch(path, {
      ...init,
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(timeout),
    });
    if (!response.ok) {
      if (response.status === 404 && absent === 'missing')
        throw new IntakeRequestError('missing', 'This form isn’t available.');
      if (response.status === 404 && absent === 'closed') throw closed();
      if (response.status === 401 || response.status === 404)
        throw new IntakeRequestError(
          'expired',
          'This form or saved session is no longer available. Contact the business for help.',
        );
      if (response.status === 429)
        throw new IntakeRequestError(
          'rate-limited',
          'Too many requests. Wait a minute, then try again.',
        );
      const body: unknown = await response.json();
      const error =
        typeof body === 'object' && body !== null && 'error' in body
          ? body.error
          : null;
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? error.code
          : null;
      if (response.status === 403)
        throw new IntakeRequestError(
          'challenge',
          'The security check needs another try.',
        );
      // FORM_NOT_ACCEPTING: the workspace's monthly response allowance is used.
      const full =
        code === 'INTAKE_QUOTA_UNAVAILABLE' || code === 'FORM_NOT_ACCEPTING';
      if (response.status === 409)
        throw new IntakeRequestError(
          full ? 'quota' : 'conflict',
          full
            ? 'This form isn’t accepting responses right now. If you need to reach the business, contact whoever sent you the link.'
            : 'Your saved response changed. Reload the saved version before continuing.',
        );
      if (response.status === 422)
        throw new IntakeRequestError(
          'invalid',
          'Review the highlighted answers before submitting.',
        );
      throw unavailable();
    }
    return decode(await response.json());
  } catch (error) {
    if (error instanceof IntakeRequestError) throw error;
    throw unavailable();
  }
}
// A read is safe to repeat, so a brief outage should not reach the
// respondent: up to three tries inside the time one try was already allowed.
const pauses = [1000, 2000];
async function reread<T>(read: (timeout: number) => Promise<T>): Promise<T> {
  const deadline = Date.now() + limit;
  for (let attempt = 0; ; attempt++) {
    try {
      return await read(Math.min(10000, deadline - Date.now()));
    } catch (failure) {
      const pause = pauses[attempt];
      if (
        !(failure instanceof IntakeRequestError) ||
        failure.code !== 'unavailable' ||
        pause === undefined ||
        Date.now() + pause >= deadline
      )
        throw failure;
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }
}
const root = (publicId: string) =>
  '/api/v1/public/forms/' + encodeURIComponent(publicId);
const sessionPath = (publicId: string, identity: IntakeIdentity) =>
  root(publicId) + '/sessions/' + encodeURIComponent(identity.id);
const bearer = (identity: IntakeIdentity) => ({
  Authorization: 'Bearer ' + identity.capability,
});
export const readPublicForm = (publicId: string) =>
  reread((timeout) =>
    request(
      root(publicId),
      {},
      (value) => publicFormEnvelopeSchema.parse(value).form,
      'missing',
      timeout,
    ),
  );
export const readIntakeConfiguration = () =>
  reread((timeout) =>
    request(
      '/api/v1/public/intake-config',
      {},
      (value) => intakeConfigurationSchema.parse(value),
      'expired',
      timeout,
    ),
  );
export function startIntakeRequest(
  publicId: string,
  identity: IntakeIdentity,
  challengeToken: string,
) {
  return request(
    root(publicId) + '/sessions',
    {
      method: 'POST',
      headers: { ...bearer(identity), 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: identity.id, challengeToken }),
    },
    (value) => {
      const session = intakeEnvelopeSchema.parse(value).session;
      if (session.id !== identity.id || session.publicId !== publicId)
        throw unavailable();
      return session;
    },
    'closed',
  );
}
export function readIntakeRequest(publicId: string, identity: IntakeIdentity) {
  return reread((timeout) =>
    request(
      sessionPath(publicId, identity),
      { headers: bearer(identity) },
      (value) => {
        const session = intakeEnvelopeSchema.parse(value).session;
        if (session.id !== identity.id || session.publicId !== publicId)
          throw unavailable();
        return session;
      },
      'expired',
      timeout,
    ),
  );
}
export function writeIntakeRequest(
  publicId: string,
  identity: IntakeIdentity,
  raw: IntakeMutation,
  kind: 'save' | 'submit',
) {
  const input = intakeMutationSchema.parse(raw);
  return request(
    sessionPath(publicId, identity) + (kind === 'submit' ? '/submission' : ''),
    {
      method: kind === 'submit' ? 'POST' : 'PATCH',
      headers: { ...bearer(identity), 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
    (value) => {
      if (
        typeof value !== 'object' ||
        value === null ||
        !('receipt' in value) ||
        Object.keys(value).length !== 1
      )
        throw unavailable();
      const receipt = intakeMutationReceiptSchema.parse(value.receipt);
      if (
        receipt.operationId !== input.operationId ||
        receipt.revision !== input.expectedRevision + 1 ||
        receipt.currentRevision < receipt.revision ||
        receipt.status !== (kind === 'submit' ? 'submitted' : 'collecting')
      )
        throw unavailable();
      return receipt;
    },
  );
}
