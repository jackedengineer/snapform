import type { EmailOutcome } from '@snapform/contracts/notifications';
import type { OwnerEmailSummary } from '@snapform/database/notification-delivery';
import {
  escape,
  identity,
  line,
  mailAddress,
  sendEmail,
  unsafe,
} from './provider-email';
import type { EmailSettings } from './provider-email';
export type OwnerEmail = {
  id: string;
  workspaceId: string;
  formId: string;
  sessionId: string;
  recipient: string;
  firstAttemptAt: string;
  summary: OwnerEmailSummary;
};
// Client text may span lines, but only as text: no controls, no wall of blanks.
function paragraph(value: string) {
  return value
    .toWellFormed()
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(unsafe, (character) => (character === '\n' ? '\n' : ' '))
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
// Inbox rule: the first answered name-like short text, else the email answer.
export function respondentLabel(name: string | null, email: string | null) {
  return line(name) || line(email) || null;
}
const utc = new Intl.DateTimeFormat('en', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
});
// Workspaces have no stored locale or time zone yet, so the time is labelled UTC.
function renderOwnerEmail(delivery: OwnerEmail) {
  const { summary } = delivery,
    title = line(summary.formTitle) || 'Untitled form',
    respondent = respondentLabel(
      summary.respondentName,
      summary.respondentEmail,
    ),
    submitted = `${utc.format(new Date(summary.submittedAt))} UTC`,
    inbox = `https://snapform.jacked.dev/workspaces/${delivery.workspaceId}/responses/${delivery.formId}`,
    link = `${inbox}?response=${delivery.sessionId}`,
    subject = `New response: ${title}${respondent ? ` from ${respondent}` : ''}`,
    address = mailAddress(summary.respondentEmail),
    reply = address && `Reply to this email to write to ${address}.`,
    answers = summary.answers.rows.map((row) => ({
      label: line(row.label, 500) || 'Untitled question',
      answer: paragraph(row.answer),
    })),
    { more } = summary.answers,
    rest =
      more > 0 &&
      `${more} more ${more === 1 ? 'answer is' : 'answers are'} in Snapform.`,
    why =
      'You get this email because email notifications are on for this form. To turn them off, open';
  const rows = [
    ['Form', escape(title)],
    ['Respondent', escape(respondent ?? 'Not provided')],
    [
      'Submitted',
      `<time datetime="${escape(summary.submittedAt)}">${escape(submitted)}</time>`,
    ],
  ]
    .map(
      ([label, value]) =>
        `<tr><th scope="row" style="padding:8px 16px 8px 0;text-align:left;vertical-align:top;font-weight:600;color:#4F5563;white-space:nowrap">${label}</th><td style="padding:8px 0;color:#13151A;word-break:break-word">${value}</td></tr>`,
    )
    .join('');
  const brief = `${
    answers.length
      ? `<h2 style="margin:0 0 16px;font-size:18px;line-height:1.3;color:#13151A">Answers</h2><dl style="margin:0 0 24px">${answers
          .map(
            ({ label, answer }) =>
              `<dt style="margin:0 0 4px;font-size:14px;font-weight:600;color:#4F5563;word-break:break-word">${escape(label)}</dt><dd style="margin:0 0 16px;color:#13151A;word-break:break-word">${escape(answer).replaceAll('\n', '<br>')}</dd>`,
          )
          .join('')}</dl>`
      : ''
  }${rest ? `<p style="margin:0 0 16px;color:#4F5563">${rest}</p>` : ''}`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escape(subject)}</title></head><body style="margin:0;padding:0;background:#F6F7F9;color:#13151A;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.5"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F6F7F9"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border:1px solid #E3E6EC;border-radius:20px"><tr><td style="padding:32px"><p style="margin:0 0 24px;font-weight:700;color:#2B4CFF">Snapform</p><h1 style="margin:0 0 16px;font-size:24px;line-height:1.25;color:#13151A">New response</h1><table cellpadding="0" cellspacing="0" style="margin:0 0 24px;border-collapse:collapse">${rows}</table>${brief}<a href="${escape(link)}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#2B4CFF;color:#FFFFFF;font-weight:600;text-decoration:none">Open response</a>${reply ? `<p style="margin:16px 0 0;color:#13151A;word-break:break-word">${escape(reply)}</p>` : ''}<p style="margin:32px 0 0;font-size:14px;color:#4F5563">${why} <a href="${escape(inbox)}" style="color:#2B4CFF">the form’s responses</a> in Snapform and switch off Email notifications.</p></td></tr></table></td></tr></table></body></html>`;
  // Indented, so an answer can never pass as one of Snapform's own lines.
  const briefText = [
    ...answers.map(
      ({ label, answer }) =>
        `${label}\n${answer.replace(/^(?=.)/gm, '  ')}\n\n`,
    ),
    rest ? `${rest}\n\n` : '',
  ].join('');
  const text = `${subject}\n\nForm: ${title}\nRespondent: ${respondent ?? 'Not provided'}\nSubmitted: ${submitted}\n\n${briefText}Open response:\n${link}\n\n${reply ? `${reply}\n\n` : ''}${why} the form’s responses in Snapform and switch off Email notifications:\n${inbox}\n\nSnapform`;
  return { subject, html, text, ...(address ? { reply_to: address } : {}) };
}
export async function sendOwnerEmail(
  delivery: OwnerEmail,
  settings: EmailSettings,
  now = Date.now(),
  transport: typeof fetch = fetch,
): Promise<EmailOutcome> {
  if (
    ![delivery.workspaceId, delivery.formId, delivery.sessionId].every(
      (value) => identity.safeParse(value).success,
    ) ||
    !Number.isFinite(Date.parse(delivery.summary.submittedAt))
  )
    return { status: 'needs_action', reason: 'configuration' };
  return sendEmail(
    delivery,
    `response-owner-v2-${delivery.id}`,
    settings,
    () => ({ from: settings.from, ...renderOwnerEmail(delivery) }),
    now,
    transport,
  );
}
