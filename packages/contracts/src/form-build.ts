import { z } from './zod.ts';

/** What the owner sends to have a form built: their description, typed or dictated. */
export const buildRequestSchema = z.strictObject({
  request: z.string().check(z.minLength(3), z.maxLength(4000)),
});
