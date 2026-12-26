import { z } from './zod.ts';
import {
  assistantStates,
  enquiryAssistantBriefSchema,
} from './enquiry-assistant.ts';
import { emailDeliveryStates } from './notifications.ts';
import { SUMMARY_TEXT_LENGTH } from './responses.ts';
import { isStorableText } from './text.ts';
import { roleSchema } from './workspace.ts';
export const REPLY_LENGTH = 5000;
export const UNDO_SECONDS = 10;
/** Enquiries nobody touched for this long stay in their form's responses. */
export const WAITING_DAYS = 30;
/** How far ahead "later" may be. */
export const LATER_DAYS = 60;
const DAY = 86400000;
const identity = z.pipe(
  z.uuid(),
  z.transform((value: string) => value.toLowerCase()),
);
const time = z.iso.datetime();
const email = z.string().check(z.minLength(3), z.maxLength(254));
// The browser makes the id, so repeating the same press never sends twice, and
// names the address it showed, so a reply can't go to one the sender didn't see.
export const replyInputSchema = z.strictObject({
  id: identity,
  to: email,
  body: z.string().check(
    z.overwrite((value) => value.replace(/\r\n?/g, '\n')),
    z.trim(),
    z.minLength(1, 'Write a reply first.'),
    z.maxLength(REPLY_LENGTH, 'Keep the reply under 5,000 characters.'),
    z.refine(isStorableText, 'Use valid text characters.'),
  ),
  /** Adds a link where the client picks a call time (ADR-030). */
  offerCall: z.optional(z.boolean()),
});
export type ReplyInput = z.infer<typeof replyInputSchema>;
export const enquiryStateInputSchema = z.union([
  z.strictObject({ state: z.enum(['waiting', 'done']) }),
  z.strictObject({ state: z.literal('later'), until: time }),
]);
export type EnquiryStateInput = z.infer<typeof enquiryStateInputSchema>;
export function isLaterTime(until: string, now: number): boolean {
  const ahead = Date.parse(until) - now;
  return ahead > 0 && ahead <= LATER_DAYS * DAY;
}
// "Done today" needs the start of the reader's day, which only the browser
// knows. Two days covers every time zone and a tab left open overnight.
// `person` is someone a link asked for: if they are waiting, they are in the
// list even when it is longer than the page shows.
export const todayQuerySchema = z.strictObject({
  since: time,
  person: z.optional(z.uuid()),
});
export function isDayStart(since: string, now: number): boolean {
  const ago = now - Date.parse(since);
  return ago >= -60000 && ago <= 2 * DAY;
}
const enquiryBriefSchema = z.strictObject({
  rows: z
    .array(
      z.strictObject({
        label: z.string(),
        answer: z.string(),
        place: z.enum(['message', 'key', 'rest', 'missing']),
      }),
    )
    .check(z.maxLength(60)),
  more: z.int().check(z.minimum(0)),
  outcome: z.nullable(z.string()),
});
export type EnquiryBrief = z.infer<typeof enquiryBriefSchema>;
const enquiry = {
  id: z.uuid(),
  formId: z.uuid(),
  formTitle: z.string(),
  submittedAt: time,
  respondent: z.nullable(
    z.string().check(z.minLength(1), z.maxLength(SUMMARY_TEXT_LENGTH)),
  ),
};
const count = z.int().check(z.minimum(0));
export const todaySchema = z.strictObject({
  role: roleSchema,
  /** False until the workspace's first enquiry, when there is nothing to do here. */
  started: z.boolean(),
  assistant: z.enum(assistantStates),
  waitingCount: count,
  waiting: z
    .array(
      z.strictObject({
        ...enquiry,
        ...enquiryBriefSchema.shape,
        email: z.nullable(email),
        /** Why it is here: a reply didn't get through, "later" is now, or new. */
        why: z.enum(['failed', 'due', 'new']),
        /** What Claude found; null until it is ready, or without the assistant. */
        brief: z.nullable(enquiryAssistantBriefSchema),
        /** The reply that failed, so its words are not lost. */
        failed: z.nullable(
          z.strictObject({
            body: z.string(),
            /** False when the provider's answer was never known. */
            certain: z.boolean(),
          }),
        ),
      }),
    )
    // The first twenty, and the person the link asked for.
    .check(z.maxLength(21)),
  later: z.array(z.strictObject({ ...enquiry, until: time })),
  done: z.array(
    z.strictObject({
      ...enquiry,
      at: time,
      /** The teammate who did it; null when it was the reader. */
      by: z.nullable(z.string()),
      reply: z.nullable(
        z.strictObject({
          id: z.uuid(),
          status: z.enum(emailDeliveryStates),
          body: z.string(),
        }),
      ),
    }),
  ),
  /** Absent while the operator has call times switched off. */
  calls: z.optional(
    z.strictObject({
      /** False until the owner has said when they can talk. */
      ready: z.boolean(),
      next: z.array(
        z.strictObject({
          ...enquiry,
          callId: z.uuid(),
          startsAt: time,
          endsAt: time,
          place: z.string(),
        }),
      ),
    }),
  ),
  week: z.strictObject({
    received: count,
    answered: count,
    /** Middle reply time in minutes, once there are enough replies to mean it. */
    typicalMinutes: z.nullable(count),
  }),
});
export type ReplyState = (typeof emailDeliveryStates)[number];
export type Today = z.infer<typeof todaySchema>;
export type WaitingEnquiry = Today['waiting'][number];
export type NextCall = NonNullable<Today['calls']>['next'][number];
export const replyReceiptSchema = z.strictObject({
  reply: z.strictObject({ id: z.uuid(), status: z.enum(emailDeliveryStates) }),
});
export const replyUndoSchema = z.strictObject({ undone: z.boolean() });
export const enquiryStateReceiptSchema = z.strictObject({
  state: z.enum(['waiting', 'later', 'done']),
});
/** The queue message that sends a reply. It names the row and carries no words. */
export const replyMessageSchema = z.strictObject({
  version: z.literal(1),
  replyId: z.uuid(),
});
export type ReplyMessage = z.infer<typeof replyMessageSchema>;
/** Sends whatever emails a changed call still has waiting. */
export const callMessageSchema = z.strictObject({
  version: z.literal(1),
  callId: z.uuid(),
});
export type CallMessage = z.infer<typeof callMessageSchema>;
