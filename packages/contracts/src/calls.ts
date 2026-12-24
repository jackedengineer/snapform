import { z } from './zod.ts';
import { isTimeZone } from './call-times.ts';
import { isStorableText } from './text.ts';

export const CALL_LENGTHS = [15, 20, 30, 45, 60] as const;
export const CALL_NOTICE = [1, 2, 4, 12, 24, 48] as const;
/** After this many changes the page asks the client to write instead. */
export const CALL_CHANGES = 10;
const time = z.iso.datetime();
const zone = z
  .string()
  .check(z.refine(isTimeZone, 'Choose a time zone from the list.'));
const revision = z.int().check(z.minimum(1), z.maximum(2147483647));
const quarter = z.int().check(z.minimum(0), z.maximum(1440), z.multipleOf(15));
const place = z.string().check(
  z.trim(),
  z.minLength(1, 'Say where the call happens.'),
  z.maxLength(300, 'Keep this under 300 characters.'),
  z.refine(
    (value) => isStorableText(value) && !/\p{Cc}/u.test(value),
    'Keep this on one line.',
  ),
);
const hours = {
  timeZone: zone,
  /** Monday first; null is a day off. */
  days: z
    .array(z.nullable(z.strictObject({ from: quarter, to: quarter })))
    .check(z.length(7)),
  minutes: z.literal(CALL_LENGTHS),
  noticeHours: z.literal(CALL_NOTICE),
  place,
};
export const callHoursInputSchema = z
  .strictObject(hours)
  .check(
    z.refine(
      ({ days, minutes }) =>
        days.every((day) => !day || day.to - day.from >= minutes),
      'Each day needs room for at least one call.',
    ),
  );
export type CallHoursInput = z.infer<typeof callHoursInputSchema>;
export const callHoursSchema = z.strictObject({ ...hours, revision });
export type CallHours = z.infer<typeof callHoursSchema>;
/** The owner's settings page. */
export const callSettingsSchema = z.strictObject({
  canEdit: z.boolean(),
  hours: z.nullable(callHoursSchema),
});
export type CallSettings = z.infer<typeof callSettingsSchema>;
/** The time a client presses, and which hours it was worked out from. */
export const callTimeSchema = z.strictObject({
  startsAt: time,
  timeZone: zone,
  revision,
});
export type CallTime = z.infer<typeof callTimeSchema>;
/** Everything a client's link shows. */
export const callPageSchema = z.strictObject({
  business: z.string(),
  formTitle: z.string(),
  /** The form's own colour, when it has one. */
  accent: z.nullable(z.string()),
  /** Whether the plan shows "Powered by Snapform". */
  badge: z.boolean(),
  minutes: z.int(),
  revision,
  times: z.array(time).check(z.maxLength(1500)),
  /** Null until they pick, and again after a cancellation. */
  call: z.nullable(
    z.strictObject({
      id: z.uuid(),
      change: z.int(),
      startsAt: time,
      endsAt: time,
      place: z.string(),
      /** The call as a calendar file. */
      calendar: z.string(),
    }),
  ),
  /** Who called it off, when nothing has been picked since. */
  cancelledBy: z.nullable(z.enum(['client', 'owner'])),
  /** False after too many changes, and once the call has started. */
  canChange: z.boolean(),
});
export type CallPage = z.infer<typeof callPageSchema>;
