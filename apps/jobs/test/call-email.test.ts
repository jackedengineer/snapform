import { expect, it, vi } from 'vitest';
import { callHash, callToken } from '@snapform/contracts/call-link';
import type { CallEmailContent } from '@snapform/database/call-delivery';
import { sendCallEmail } from '../src/call-email';
import { consumeReplies, sendEnquiryReply } from '../src/enquiry-reply';
const now = Date.parse('2026-12-24T12:00:00Z'),
  master = btoa('k'.repeat(32)),
  callId = '11111111-1111-4111-8111-111111111111',
  providerId = '55555555-5555-4555-8555-555555555555',
  token = (await callToken(master, callId)) ?? '',
  link = `https://snapform.jacked.dev/call#token=${token}`;
const settings = {
  apiKey: 'synthetic',
  from: 'Snapform <no-reply@jacked.dev>',
};
const summary: CallEmailContent = {
  callId,
  capabilityHash: (await callHash(token)) ?? '',
  workspaceId: '33333333-3333-4333-8333-333333333333',
  audience: 'client',
  kind: 'booked',
  change: 1,
  startsAt: '2026-12-25T13:30:00.000Z',
  endsAt: '2026-12-25T14:00:00.000Z',
  timeZone: 'Europe/London',
  otherZone: 'Asia/Kolkata',
  place: 'https://meet.example.com/north',
  business: 'Studio North',
  formTitle: 'Website enquiry',
  clientName: 'Asha <b>Rao</b>',
  clientEmail: 'client@example.invalid',
  senderEmail: 'owner@example.invalid',
};
const claim = {
  id: '99999999-9999-4999-8999-999999999999',
  leaseToken: '22222222-2222-4222-8222-222222222222',
  recipient: 'client@example.invalid',
  firstAttemptAt: new Date(now).toISOString(),
};
type Email = {
  from: string;
  to: string[];
  reply_to: string;
  subject: string;
  text: string;
  html: string;
  attachments?: { filename: string; content: string; content_type: string }[];
};
async function sent(change: Partial<CallEmailContent> = {}, key = master) {
  const requests: Request[] = [];
  const outcome = await sendCallEmail(
    { ...claim, summary: { ...summary, ...change } },
    settings,
    key,
    now + 90000,
    async (url, init) => {
      requests.push(new Request(url, init));
      return Response.json({ id: providerId });
    },
  );
  return {
    outcome,
    email: requests.length ? await requests[0].json<Email>() : null,
  };
}
const plain = (text = '') => text.replace(/\s+/g, ' ');

it('gives the client their own time, the place, a file and a way to change it', async () => {
  const { email } = await sent();
  expect(email).toMatchObject({
    from: 'Studio North via Snapform <no-reply@jacked.dev>',
    to: ['client@example.invalid'],
    reply_to: 'owner@example.invalid',
  });
  expect(plain(email?.subject)).toBe(
    'Your call with Studio North: Fri, 25 Dec, 1:30 pm',
  );
  for (const part of [email?.text, email?.html]) {
    expect(plain(part)).toContain(
      'Friday, 25 December 2026 at 1:30 pm (Greenwich Mean Time)',
    );
    expect(plain(part)).toContain('7:00 pm for Studio North');
    expect(part).toContain('https://meet.example.com/north');
    expect(part).toContain(link);
    expect(part).toContain('https://snapform.jacked.dev/report-abuse');
  }
  const [file] = email?.attachments ?? [];
  expect(file.filename).toBe('call.ics');
  const calendar = atob(file.content);
  expect(calendar).toContain('DTSTART:20261225T133000Z');
  // The same on every retry, or the provider refuses the repeated key.
  expect(calendar).toContain('DTSTAMP:20261224T120000Z');
});
it('tells the owner who picked, without the client’s private link', async () => {
  const { email } = await sent({
    audience: 'owner',
    timeZone: 'Asia/Kolkata',
    otherZone: 'Europe/London',
  });
  expect(plain(email?.subject)).toBe(
    'Call booked: Asha <b>Rao</b>, Fri, 25 Dec, 7:00 pm',
  );
  expect(email?.html).not.toContain('<b>Rao');
  expect(email?.reply_to).toBe('client@example.invalid');
  expect(plain(email?.text)).toContain('1:30 pm for them');
  for (const part of [email?.text, email?.html]) {
    expect(part).not.toContain(token);
    expect(part).toContain(
      `https://snapform.jacked.dev/workspaces/${summary.workspaceId}/today`,
    );
  }
});
it('says what changed, and sends no file for a call that is off', async () => {
  const moved = (await sent({ kind: 'moved', change: 2 })).email;
  expect(moved?.subject).toMatch(/^New time for your call with Studio North/);
  expect(moved?.attachments).toHaveLength(1);
  const off = (await sent({ kind: 'cancelled', place: null })).email;
  expect(off?.subject).toMatch(/^Cancelled: your call with Studio North/);
  expect(off?.attachments).toBeUndefined();
  expect(off?.text).toContain('pick another time');
  expect(off?.text).toContain(link);
  const owner = (
    await sent({ audience: 'owner', kind: 'cancelled', place: null })
  ).email;
  expect(owner?.subject).toMatch(/^Call cancelled: Asha/);
});
it('leaves out the second clock when both read the same', async () => {
  const { email } = await sent({ otherZone: 'Europe/Lisbon' });
  expect(email?.text).not.toContain('for Studio North');
});
it('never sends a link that would not open', async () => {
  for (const [change, key] of [
    [{}, ''],
    [{}, btoa('j'.repeat(32))],
    [{ capabilityHash: 'f'.repeat(64) }, master],
  ] as const) {
    const { outcome, email } = await sent(change, key);
    expect(outcome).toEqual({
      status: 'needs_action',
      reason: 'configuration',
    });
    expect(email).toBeNull();
  }
});
it('adds the button to a reply after the owner’s own words', async () => {
  let email: Email | undefined;
  await sendEnquiryReply(
    {
      ...claim,
      summary: {
        business: 'Studio North',
        replyTo: 'owner@example.invalid',
        formTitle: 'Website enquiry',
        submittedAt: '2026-12-23T11:58:00.000Z',
        body: 'Hi Asha,\nLet’s talk.',
        callLink: link,
      },
    },
    settings,
    now,
    async (_url, init) => {
      email = JSON.parse(String(init?.body)) as Email;
      return Response.json({ id: providerId });
    },
  );
  expect(email?.text).toMatch(
    /^Hi Asha,\nLet’s talk\.\n\nPick a time for a call:\nhttps:\/\/snapform\.jacked\.dev\/call#token=/,
  );
  expect(email?.html).toContain(`href="${link}"`);
});
it('holds a reply back when its link can’t be made', async () => {
  const transport = vi.fn();
  const outcome = await sendEnquiryReply(
    {
      ...claim,
      summary: {
        business: 'Studio North',
        replyTo: 'owner@example.invalid',
        formTitle: 'Website enquiry',
        submittedAt: '2026-12-23T11:58:00.000Z',
        body: 'Pick a time below.',
        callLink: null,
      },
    },
    settings,
    now,
    transport,
  );
  expect(outcome).toEqual({ status: 'needs_action', reason: 'configuration' });
  expect(transport).not.toHaveBeenCalled();
});
it('sends a call’s emails from its message and leaves others alone', async () => {
  const message = (body: unknown) => ({
      body,
      attempts: 1,
      ack: vi.fn(),
      retry: vi.fn(),
    }),
    call = message({ version: 1, callId }),
    slow = message({ version: 1, callId: providerId }),
    other = message({ version: 1, eventId: callId }),
    reply = vi.fn(async () => null),
    calls = vi.fn(async (id: string) => (id === callId ? null : 120));
  expect(await consumeReplies([call, slow, other], reply, calls)).toEqual([
    other,
  ]);
  expect(call.ack).toHaveBeenCalledOnce();
  expect(slow.retry).toHaveBeenCalledWith({ delaySeconds: 121 });
  expect(reply).not.toHaveBeenCalled();
});
