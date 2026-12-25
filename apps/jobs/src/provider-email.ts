import { responseEventMessageSchema } from '@snapform/contracts/response-event';
import type { EmailOutcome } from '@snapform/contracts/notifications';
export const identity = responseEventMessageSchema.shape.eventId;
export type EmailSettings = {
  apiKey: string;
  from: string;
  allowedRecipient?: string;
};
// C0/C1 controls, line/paragraph separators and bidirectional overrides.
export const unsafe =
  /[\p{Cc}\u2028\u2029\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu;
// One header-safe line, cut on code points.
export function line(value: string | null, limit = 120) {
  const text = (value ?? '')
    .toWellFormed()
    .replace(unsafe, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const characters = Array.from(text);
  return characters.length > limit
    ? `${characters
        .slice(0, limit - 1)
        .join('')
        .trimEnd()}…`
    : text;
}
// Same address shape the email question accepts; anything else is not a header.
const mailbox =
  /^(?!\.)(?!.*\.\.)[A-Za-z0-9_'+\-.]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;
export function mailAddress(value: string | null) {
  const address = value?.trim() ?? '';
  return address.length <= 254 && mailbox.test(address) ? address : null;
}
const entities: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
export const escape = (value: string) =>
  value.replace(/[&<>"']/g, (character) => entities[character]);
export const button = (link: string, label: string) =>
  `<a href="${escape(link)}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#2B4CFF;color:#FFFFFF;font-weight:600;text-decoration:none">${label}</a>`;
export async function boundedJson(response: Response): Promise<unknown> {
  if (!response.body) throw Error('Missing provider response');
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let bytes = 0,
    text = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 8192) throw Error('Oversized provider response');
      text += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    await reader.cancel();
  }
}
// One provider call for one saved email. The key is the email's own, so an
// uncertain result is retried with it and never becomes a second message.
export async function sendEmail(
  email: { id: string; recipient: string; firstAttemptAt: string },
  key: string,
  settings: EmailSettings,
  content: () => Record<string, unknown> & { from: string },
  now: number,
  transport: typeof fetch,
): Promise<EmailOutcome> {
  const started = Date.parse(email.firstAttemptAt);
  if (
    !settings.apiKey ||
    !settings.from ||
    /[\r\n]/.test(settings.from + email.recipient) ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.recipient) ||
    (settings.allowedRecipient &&
      email.recipient.toLowerCase() !==
        settings.allowedRecipient.toLowerCase()) ||
    !identity.safeParse(email.id).success ||
    !Number.isFinite(started) ||
    started > now + 60000
  )
    return { status: 'needs_action', reason: 'configuration' };
  // Stop conservatively before the provider's 24-hour idempotency expiry.
  if (now - started >= 23 * 3600000)
    return { status: 'needs_action', reason: 'idempotency-expired' };
  const retry = (delaySeconds = 60): EmailOutcome => ({
    status: 'retry',
    reason: 'provider-unavailable',
    delaySeconds,
  });
  try {
    const response = await transport('https://api.resend.com/emails', {
      method: 'POST',
      redirect: 'manual',
      headers: {
        Authorization: `Bearer ${settings.apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': key,
      },
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        ...content(),
        to: [email.recipient],
        tags: [{ name: 'snapform_delivery', value: email.id }],
      }),
    });
    if (
      response.status === 408 ||
      response.status === 429 ||
      response.status >= 500
    ) {
      const raw = response.headers.get('Retry-After') || '';
      const seconds = /^\d+$/.test(raw)
        ? Number(raw)
        : (Date.parse(raw) - now) / 1000;
      await response.body?.cancel();
      return retry(
        Number.isFinite(seconds)
          ? Math.min(3600, Math.max(60, Math.ceil(seconds)))
          : 60,
      );
    }
    if (!response.ok) {
      if (response.status === 409) {
        let result: unknown;
        try {
          result = await boundedJson(response);
        } catch {
          return { status: 'needs_action', reason: 'provider-rejected' };
        }
        if (
          typeof result === 'object' &&
          result !== null &&
          'name' in result &&
          result.name === 'concurrent_idempotent_requests'
        )
          return retry();
      } else await response.body?.cancel();
      return { status: 'needs_action', reason: 'provider-rejected' };
    }
    const result = await boundedJson(response);
    if (
      typeof result !== 'object' ||
      result === null ||
      !('id' in result) ||
      !identity.safeParse(result.id).success
    )
      return retry();
    return { status: 'accepted', providerId: String(result.id) };
  } catch {
    // An unknown provider outcome retries the same immutable message/key only.
    return retry();
  }
}
