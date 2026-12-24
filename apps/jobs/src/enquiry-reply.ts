import type { EmailOutcome } from '@snapform/contracts/notifications';
import { replyMessageSchema } from '@snapform/contracts/enquiries';
import type {
  ReplyClaim,
  ReplyContent,
} from '@snapform/database/enquiry-delivery';
import { escape, line, mailAddress, sendEmail } from './provider-email';
import type { EmailSettings } from './provider-email';
export type EnquiryReplyEmail = ReplyClaim & { summary: ReplyContent };
const day = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
// The business's name on Snapform's address. "via Snapform" stays, so a
// workspace called after a bank can't pass as that bank.
export function replySender(business: string, from: string): string | null {
  const address = mailAddress(/^[^<>]*<([^<>]+)>$/.exec(from)?.[1] ?? from);
  const name = line(line(business, 80).replace(/["\\<>()[\],:;@]/g, ' '));
  return address && `${name || 'Someone'} via Snapform <${address}>`;
}
// The owner's own words: every line break and right-to-left mark stays; only
// controls and direction overrides, which can disguise text, are removed.
function words(value: string) {
  return value
    .toWellFormed()
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(/(?![\n\t])\p{Cc}|[\u202A-\u202E\u2066-\u2069]/gu, '');
}
// Looks like an email from a person, because it is one.
function render({ summary }: EnquiryReplyEmail) {
  const title = line(summary.formTitle),
    business = line(summary.business) || 'Someone',
    body = words(summary.body),
    about = `${business} sent this through Snapform because this email address was given in ${title ? `“${title}”` : 'their form'} on ${day.format(new Date(summary.submittedAt))}. Reply to this email to write back to them.`,
    report = 'https://snapform.jacked.dev/report-abuse',
    subject = `Re: ${title || 'your enquiry'}`;
  return {
    subject,
    text: `${body}\n\n--\n${about}\nWasn’t you? Tell us: ${report}`,
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(subject)}</title></head><body style="margin:0;padding:24px;background:#FFFFFF;color:#13151A;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.5"><div dir="auto" style="max-width:600px;white-space:pre-wrap;word-break:break-word">${escape(body).replaceAll('\n', '<br>')}</div><p style="max-width:600px;margin:32px 0 0;padding:16px 0 0;border-top:1px solid #E3E6EC;font-size:13px;color:#4F5563;word-break:break-word">${escape(about)} <a href="${report}" style="color:#4F5563">Wasn’t you? Tell us.</a></p></body></html>`,
  };
}
export async function sendEnquiryReply(
  reply: EnquiryReplyEmail,
  settings: EmailSettings,
  now = Date.now(),
  transport: typeof fetch = fetch,
): Promise<EmailOutcome> {
  const from = replySender(reply.summary.business, settings.from),
    replyTo = mailAddress(reply.summary.replyTo);
  if (!from || !replyTo || !mailAddress(reply.recipient))
    return { status: 'needs_action', reason: 'configuration' };
  return sendEmail(
    reply,
    `enquiry-reply-v1-${reply.id}`,
    settings,
    () => ({ from, reply_to: replyTo, ...render(reply) }),
    now,
    transport,
  );
}
type Message = Pick<
  globalThis.Message<unknown>,
  'body' | 'attempts' | 'ack' | 'retry'
>;
// Sends the replies named in a batch and returns the messages that are not
// replies. `send` resolves to the provider's wait in seconds when it must be
// tried again. The last delivery is left to the 30-minute sweep, so a reply
// that is still being retried never lands in the dead-letter queue.
export async function consumeReplies<T extends Message>(
  messages: readonly T[],
  send: (id: string) => Promise<number | null>,
): Promise<T[]> {
  const others: T[] = [];
  for (const message of messages) {
    const input = replyMessageSchema.safeParse(message.body);
    if (!input.success) {
      others.push(message);
      continue;
    }
    try {
      const wait = await send(input.data.replyId);
      if (wait !== null && message.attempts < 5)
        message.retry({ delaySeconds: wait + 1 });
      else message.ack();
    } catch {
      message.retry({ delaySeconds: 60 });
    }
  }
  return others;
}
