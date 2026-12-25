import { env } from 'cloudflare:test';
import { beforeEach, expect, it, vi } from 'vitest';
import { openDatabase } from '@snapform/database';
import type { Database } from '@snapform/database';
import {
  claimEnquiryReplies,
  prepareEnquiryReply,
  recordEnquiryReply,
} from '@snapform/database/enquiry-delivery';
import { claimCallEmails } from '@snapform/database/call-delivery';
import { acknowledgeResponseEvent } from '@snapform/database/outbox';
import worker from '../src/worker';
vi.mock('@snapform/database', () => ({ openDatabase: vi.fn() }));
vi.mock('@snapform/database/outbox', () => ({
  claimResponseEvents: vi.fn(async () => []),
  recordResponseDispatch: vi.fn(),
  acknowledgeResponseEvent: vi.fn(),
}));
vi.mock('@snapform/database/enquiry-delivery', () => ({
  claimEnquiryReplies: vi.fn(),
  prepareEnquiryReply: vi.fn(),
  recordEnquiryReply: vi.fn(async () => true),
  recordReplyProviderStatus: vi.fn(),
}));
vi.mock('@snapform/database/call-delivery', () => ({
  claimCallEmails: vi.fn(async () => []),
  prepareCallEmail: vi.fn(),
  recordCallEmail: vi.fn(),
  replyCallHash: vi.fn(async () => null),
}));
const close = vi.fn(async () => {});
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(openDatabase).mockResolvedValue({ db: {} as Database, close });
});
const message = (body: unknown) => ({
  id: crypto.randomUUID(),
  timestamp: new Date(),
  attempts: 1,
  body,
  ack: vi.fn(),
  retry: vi.fn(),
});
const batchOf = (...messages: ReturnType<typeof message>[]) =>
  ({
    queue: 'snapform-response-events',
    messages,
    ackAll: vi.fn(),
    retryAll: vi.fn(),
  }) as unknown as MessageBatch<unknown>;
it('sends one reply from a mixed batch, and logs none of its words', async () => {
  const replyId = crypto.randomUUID(),
    eventId = crypto.randomUUID(),
    lines: string[] = [];
  const log = vi
    .spyOn(console, 'log')
    .mockImplementation((line: string) => void lines.push(line));
  vi.mocked(claimEnquiryReplies).mockResolvedValue([
    {
      id: replyId,
      leaseToken: crypto.randomUUID(),
      recipient: 'client@example.invalid',
      firstAttemptAt: new Date().toISOString(),
    },
  ]);
  vi.mocked(prepareEnquiryReply).mockResolvedValue({
    business: 'Studio North',
    replyTo: 'owner@example.invalid',
    formTitle: 'Website enquiry',
    submittedAt: new Date().toISOString(),
    body: 'Private words',
  });
  const reply = message({ version: 1, replyId }),
    event = message({ version: 1, eventId });
  await worker.queue(batchOf(reply, event), {
    ...env,
    DATABASE_URL: 'postgresql://snapform_jobs@localhost/snapform',
    // No provider key, so nothing can leave and the refusal is recorded.
    RESEND_API_KEY: '',
  });
  log.mockRestore();
  expect(claimEnquiryReplies).toHaveBeenCalledExactlyOnceWith(
    expect.anything(),
    replyId,
  );
  expect(recordEnquiryReply).toHaveBeenCalledExactlyOnceWith(
    expect.anything(),
    expect.objectContaining({ id: replyId }),
    { status: 'needs_action', reason: 'configuration' },
  );
  expect(acknowledgeResponseEvent).toHaveBeenCalledExactlyOnceWith(
    expect.anything(),
    eventId,
  );
  expect(reply.ack).toHaveBeenCalledOnce();
  expect(event.ack).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
  expect(lines.join()).not.toMatch(/Private words|example\.invalid/);
});

it('sends a call’s emails at once when nothing else is in the batch', async () => {
  const callId = crypto.randomUUID(),
    call = message({ version: 1, callId });
  await worker.queue(batchOf(call), {
    ...env,
    DATABASE_URL: 'postgresql://snapform_jobs@localhost/snapform',
    CALL_TIMES: 'on',
  });
  expect(claimCallEmails).toHaveBeenCalledExactlyOnceWith(
    expect.anything(),
    callId,
  );
  expect(call.ack).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
});
