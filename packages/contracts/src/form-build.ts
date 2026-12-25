import { formDefinitionSchema } from './form.ts';
import { z } from './zod.ts';

const request = z.string().check(z.minLength(3), z.maxLength(4000));

/** What the owner sends to have a form built: their description, typed or dictated. */
export const buildRequestSchema = z.strictObject({ request });

/**
 * What the owner sends to have a form changed: what should change, and the
 * draft as it stands in their editor, saved or not.
 */
export const changeRequestSchema = z.strictObject({
  request,
  form: formDefinitionSchema,
});
