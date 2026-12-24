import { expect, it, vi } from 'vitest';
import {
  consumeReplies,
  replySender,
  sendEnquiryReply,
} from '../src/enquiry-reply';
import type { EnquiryReplyEmail } from '../src/enquiry-reply';
const now = Date.parse('2026-12-24T12:00:00Z');
const providerId = '55555555-5555-4555-8555-555555555555';
const reply: EnquiryReplyEmail = {
  id: '11111111-1111-4111-8111-111111111111',
  leaseToken: '22222222-2222-4222-8222-222222222222',
  recipient: 'client@example.invalid',
  firstAttemptAt: new Date(now).toISOString(),
  summary: {
    business: 'Studio North',
    replyTo: 'owner@example.invalid',
    formTitle: 'Website enquiry',
    submittedAt: '2026-12-23T11:58:00.000Z',
    body: 'Hi Asha,\n\nYes, March works.\n  - design\n  - build',
  },
};
const settings = {
  apiKey: 'synthetic',
  from: 'Snapform <no-reply@jacked.dev>',
};
async function sent(summary: Partial<EnquiryReplyEmail['summary']> = {}) {
  const requests: Request[] = [];
  const outcome = await sendEnquiryReply(
    { ...reply, summary: { ...reply.summary, ...summary } },
    settings,
    now,
    async (url, init) => {
      requests.push(new Request(url, init));
      return Response.json({ id: providerId });
    },
  );
  expect(outcome).toEqual({ status: 'accepted', providerId });
  return {
    key: requests[0].headers.get('Idempotency-Key'),
    email: await requests[0].json<{
      from: string;
      to: string[];
      reply_to: string;
      subject: string;
      text: string;
      html: string;
      tags: unknown;
    }>(),
  };
}
it('sends the owner’s words to one client, who can answer the owner directly', async () => {
  const { key, email } = await sent();
  expect(key).toBe(`enquiry-reply-v1-${reply.id}`);
  expect(email).toMatchObject({
    from: 'Studio North via Snapform <no-reply@jacked.dev>',
    to: ['client@example.invalid'],
    reply_to: 'owner@example.invalid',
    subject: 'Re: Website enquiry',
    tags: [{ name: 'snapform_delivery', value: reply.id }],
  });
  expect(email.text.startsWith(`${reply.summary.body}\n`)).toBe(true);
  // The client can see why they got this and who to tell if they shouldn't have.
  for (const part of [email.text, email.html]) {
    expect(part).toContain('Website enquiry');
    expect(part).toContain('23 Dec 2026');
    expect(part).toContain('https://snapform.jacked.dev/report-abuse');
  }
});
it('keeps line breaks and right-to-left writing, and never renders markup', async () => {
  const { email } = await sent({
    body: '<img src=x onerror=alert(1)> & "you"\nשלום\u200F\n\u202Eevil\u0007',
  });
  expect(email.html).not.toContain('<img');
  expect(email.html).toContain(
    '&lt;img src=x onerror=alert(1)&gt; &amp; &quot;you&quot;<br>שלום\u200F<br>evil',
  );
  expect(email.text).toContain('שלום\u200F\nevil');
});
it('keeps names out of the header’s syntax', async () => {
  const { email } = await sent({
    business: 'Bank" <boss@bank.example>, Pay\r\nBcc: x@example.invalid',
    formTitle: 'Hello\r\nBcc: x@example.invalid',
  });
  expect(email.from).toMatch(
    /^[^"<>@,:;\r\n]+ via Snapform <no-reply@jacked\.dev>$/,
  );
  expect(email.subject).toBe('Re: Hello Bcc: x@example.invalid');
  expect((await sent({ business: '"<>"' })).email.from).toBe(
    'Someone via Snapform <no-reply@jacked.dev>',
  );
  expect((await sent({ formTitle: ' ' })).email.subject).toBe(
    'Re: your enquiry',
  );
});
it('refuses an unsafe address, a missing sender or the wrong test recipient without a call', async () => {
  const transport = vi.fn<typeof fetch>();
  for (const [email, options] of [
    [{ ...reply, recipient: 'a@example.invalid, b@example.invalid' }, settings],
    [{ ...reply, recipient: 'a@example.invalid\nBcc: b@x.invalid' }, settings],
    [
      { ...reply, summary: { ...reply.summary, replyTo: 'not an address' } },
      settings,
    ],
    [reply, { ...settings, from: 'no address here' }],
    [reply, { ...settings, apiKey: '' }],
    [reply, { ...settings, allowedRecipient: 'me@example.invalid' }],
  ] as const)
    expect(await sendEnquiryReply(email, options, now, transport)).toEqual({
      status: 'needs_action',
      reason: 'configuration',
    });
  expect(transport).not.toHaveBeenCalled();
});
const message = (body: unknown, attempts = 1) => ({
  id: crypto.randomUUID(),
  timestamp: new Date(now),
  attempts,
  body,
  ack: vi.fn(),
  retry: vi.fn(),
});
it('sends each named reply, and leaves other messages alone', async () => {
  const one = message({ version: 1, replyId: reply.id }),
    event = message({ version: 1, eventId: crypto.randomUUID() }),
    send = vi.fn(async () => null);
  const left = await consumeReplies([one, event], send, send);
  expect(send).toHaveBeenCalledExactlyOnceWith(reply.id);
  expect(one.ack).toHaveBeenCalledOnce();
  expect(left).toEqual([event]);
  expect(event.ack).not.toHaveBeenCalled();
});
it('comes back when the provider asks, then leaves it to the sweep', async () => {
  const body = { version: 1, replyId: reply.id },
    early = message(body, 1),
    last = message(body, 5);
  await consumeReplies(
    [early, last],
    async () => 90,
    async () => null,
  );
  expect(early.retry).toHaveBeenCalledWith({ delaySeconds: 91 });
  expect(last.retry).not.toHaveBeenCalled();
  expect(last.ack).toHaveBeenCalledOnce();
});
it('keeps the message when the database fails, without stopping the others', async () => {
  const broken = message({ version: 1, replyId: crypto.randomUUID() }),
    fine = message({ version: 1, replyId: reply.id });
  await consumeReplies(
    [broken, fine],
    async (id) => {
      if (id !== reply.id) throw Error('Synthetic outage');
      return null;
    },
    async () => null,
  );
  expect(broken.retry).toHaveBeenCalledWith({ delaySeconds: 60 });
  expect(fine.ack).toHaveBeenCalledOnce();
});
it('reads the display address from the sender setting', () => {
  expect(replySender('Studio', 'Snapform <no-reply@jacked.dev>')).toBe(
    'Studio via Snapform <no-reply@jacked.dev>',
  );
  expect(replySender('Studio', 'no-reply@jacked.dev')).toBe(
    'Studio via Snapform <no-reply@jacked.dev>',
  );
  expect(replySender('Studio', 'Snapform <a@b.dev> <c@d.dev>')).toBeNull();
});
