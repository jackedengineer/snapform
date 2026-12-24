import { z } from './zod.ts';
import { businessProfileSchema } from './form-context.ts';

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
