import { z } from './zod.ts';
import { businessProfileSchema } from './form-context.ts';

/** What Claude found in one enquiry, after our checks (ADR-028). */
export const pointKinds = ['fits', 'concern', 'missing', 'asks'] as const;
export const replyIntents = [
  'answer',
  'ask',
  'call',
  'smaller',
  'decline',
] as const;
/** Positions in the enquiry's rows, so the page can show the client's words. */
const from = z
  .array(z.int().check(z.minimum(0), z.maximum(59)))
  .check(z.maxLength(4));
export const enquiryAssistantBriefSchema = z.strictObject({
  spam: z.boolean(),
  summary: z.strictObject({
    text: z.string().check(z.minLength(1), z.maxLength(320)),
    from,
  }),
  points: z
    .array(
      z.strictObject({
        kind: z.enum(pointKinds),
        text: z.string().check(z.minLength(1), z.maxLength(200)),
        from,
      }),
    )
    .check(z.maxLength(3)),
  replies: z
    .array(
      z.strictObject({
        intent: z.enum(replyIntents),
        body: z.string().check(z.minLength(1), z.maxLength(1500)),
      }),
    )
    .check(z.maxLength(2)),
});
export type AssistantBrief = z.infer<typeof enquiryAssistantBriefSchema>;
/** 'reading' means ask again shortly; 'none' means carry on without one. */
export const briefReceiptSchema = z.union([
  z.strictObject({
    state: z.literal('ready'),
    brief: enquiryAssistantBriefSchema,
  }),
  z.strictObject({ state: z.enum(['reading', 'none']) }),
]);
export type BriefReceipt = z.infer<typeof briefReceiptSchema>;
/** Off for everyone, waiting for this owner to turn it on, or on. */
export const assistantStates = ['off', 'available', 'on'] as const;

/** The owner's "Your business" page. Reading starts only when this is saved on. */
export const businessInputSchema = z
  .strictObject({ readsEnquiries: z.boolean(), profile: businessProfileSchema })
  .check(
    z.refine(
      ({ readsEnquiries, profile }) => !readsEnquiries || profile.fields.offer,
      'Say what your business does first.',
    ),
  );
export type BusinessInput = z.infer<typeof businessInputSchema>;
export const businessSchema = z.strictObject({
  canEdit: z.boolean(),
  readsEnquiries: z.boolean(),
  profile: z.nullable(businessProfileSchema),
});
export type Business = z.infer<typeof businessSchema>;
