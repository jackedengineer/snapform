import type { EmailOutcome } from '@snapform/contracts/notifications';
import { calendarFile } from '@snapform/contracts/call-calendar';
import { callHash, callToken } from '@snapform/contracts/call-link';
import { sayTime } from '@snapform/contracts/call-times';
import type { CallEmailContent } from '@snapform/database/call-delivery';
import type { ReplyClaim } from '@snapform/database/enquiry-delivery';
import { respondentLabel } from './owner-email';
import { replySender } from './enquiry-reply';
import { button, escape, line, mailAddress, sendEmail } from './provider-email';
import type { EmailSettings } from './provider-email';
export type CallEmail = ReplyClaim & { summary: CallEmailContent };
const site = 'https://snapform.jacked.dev';
/** The client's link, or null when this key would make one that can't open. */
export async function callLink(master: string, callId: string, hash: string) {
  const token = await callToken(master, callId);
  return token && (await callHash(token)) === hash
    ? `${site}/call#token=${token}`
    : null;
}
// English with a 12-hour clock and the month in words, so no date is ambiguous.
const locale = 'en-AU';
const clock = (at: string, timeZone: string) =>
  line(
    new Date(at).toLocaleString(locale, {
      timeZone,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    }),
  );
function render({ summary, firstAttemptAt }: CallEmail, link: string) {
  const client = summary.audience === 'client',
    business = line(summary.business) || 'Someone',
    person = respondentLabel(summary.clientName, summary.clientEmail) ?? '',
    title = line(summary.formTitle),
    { kind, startsAt, timeZone, otherZone } = summary,
    short = clock(startsAt, timeZone),
    other = clock(startsAt, otherZone),
    time = line(sayTime(startsAt, timeZone, locale)),
    place = line(summary.place, 300),
    today = `${site}/workspaces/${summary.workspaceId}/today`;
  const subject = client
    ? {
        booked: `Your call with ${business}: ${short}`,
        moved: `New time for your call with ${business}: ${short}`,
        cancelled: `Cancelled: your call with ${business}, ${short}`,
      }[kind]
    : {
        booked: `Call booked: ${person}, ${short}`,
        moved: `Call moved: ${person}, ${short}`,
        cancelled: `Call cancelled: ${person}, ${short}`,
      }[kind];
  const heading = client
    ? {
        booked: `Your call with ${business} is booked`,
        moved: `Your call with ${business} has a new time`,
        cancelled: `${business} cancelled your call`,
      }[kind]
    : {
        booked: `${person} booked a call`,
        moved: `${person} moved your call`,
        cancelled: `${person} cancelled your call`,
      }[kind];
  const off = kind === 'cancelled',
    when = off ? `It was going to be ${time}.` : time,
    both =
      !off && other !== short
        ? `That is ${other} for ${client ? business : 'them'}.`
        : '',
    where = off || !place ? '' : `Where: ${place}`,
    placeHtml = /^https:\/\/[^\s"<>]+$/.test(place)
      ? `<a href="${escape(place)}" style="color:#2B4CFF">${escape(place)}</a>`
      : escape(place),
    next = client
      ? off
        ? 'You can pick another time.'
        : 'Add it to your calendar with the attached file.'
      : off
        ? 'They can still pick another time from the link you sent.'
        : 'Add it to your calendar with the attached file. Snapform can’t see your calendar, so check that you’re free.',
    action = client
      ? { link, label: off ? 'Pick another time' : 'Change or cancel' }
      : { link: today, label: 'Open Today' },
    write = `Reply to this email to write to ${client ? business : person}.`,
    why = client
      ? `You get this email because this address was given in ${title ? `“${title}”` : 'a form'}.`
      : `You get this email because you offered a call to someone who filled in ${title ? `“${title}”` : 'your form'}.`,
    report = `${site}/report-abuse`;
  const paragraph = (html: string, extra = '') =>
    html
      ? `<p style="margin:0 0 16px;word-break:break-word${extra}">${html}</p>`
      : '';
  return {
    subject,
    text: [
      heading,
      when,
      both,
      where,
      next,
      `${action.label}:\n${action.link}`,
      write,
      `--\n${why}${client ? `\nWasn’t you? Tell us: ${report}` : ''}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escape(subject)}</title></head><body style="margin:0;padding:24px;background:#FFFFFF;color:#13151A;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.5"><div style="max-width:560px"><h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;word-break:break-word">${escape(heading)}</h1>${paragraph(escape(when), off ? '' : ';font-weight:600')}${paragraph(escape(both))}${paragraph(where && `Where: ${placeHtml}`)}${paragraph(escape(next))}<p style="margin:24px 0">${button(action.link, action.label)}</p>${paragraph(escape(write))}<p style="margin:32px 0 0;padding:16px 0 0;border-top:1px solid #E3E6EC;font-size:13px;color:#4F5563;word-break:break-word">${escape(why)}${client ? ` <a href="${report}" style="color:#4F5563">Wasn’t you? Tell us.</a>` : ''}</p></div></body></html>`,
    ...(!off && {
      attachments: [
        {
          filename: 'call.ics',
          content: base64(
            calendarFile(
              {
                id: summary.callId,
                change: summary.change,
                startsAt,
                endsAt: summary.endsAt,
                title: `Call with ${client ? business : person}`,
                place,
              },
              // Fixed, so a retry repeats exactly the same email.
              Date.parse(firstAttemptAt),
            ),
          ),
          content_type: 'text/calendar; charset=utf-8; method=PUBLISH',
        },
      ],
    }),
  };
}
const base64 = (value: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(value)));
export async function sendCallEmail(
  email: CallEmail,
  settings: EmailSettings,
  master: string,
  now = Date.now(),
  transport: typeof fetch = fetch,
): Promise<EmailOutcome> {
  const { summary } = email,
    link = await callLink(master, summary.callId, summary.capabilityHash),
    from = replySender(
      summary.audience === 'client' ? summary.business : 'Snapform',
      settings.from,
    ),
    replyTo = mailAddress(
      summary.audience === 'client' ? summary.senderEmail : summary.clientEmail,
    );
  if (!link || !from || !replyTo || !mailAddress(email.recipient))
    return { status: 'needs_action', reason: 'configuration' };
  return sendEmail(
    email,
    `client-call-v1-${email.id}`,
    settings,
    () => ({
      from: summary.audience === 'client' ? from : settings.from,
      reply_to: replyTo,
      ...render(email, link),
    }),
    now,
    transport,
  );
}
