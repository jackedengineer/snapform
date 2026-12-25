import { SELF } from 'cloudflare:test';
import { expect, it } from 'vitest';
import { featuresBody } from '../src/form-builder.ts';

it('says each AI feature is off unless it is switched on with a key', async () => {
  const response = await SELF.fetch('http://127.0.0.1:5173/api/v1/features');
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  // Which one depends on whether this machine has a key; the rule is below.
  expect(await response.json()).toEqual({
    formBuilding: expect.any(Boolean),
    formChanges: expect.any(Boolean),
    enquiryAssistant: expect.any(Boolean),
    callTimes: expect.any(Boolean),
  });
  const off = {
    formBuilding: false,
    formChanges: false,
    enquiryAssistant: false,
    callTimes: false,
  };
  expect(
    featuresBody({ AI_FORM_BUILDING: 'on', AI_ENQUIRY_ASSISTANT: 'on' }),
  ).toEqual(off);
  expect(featuresBody({ ANTHROPIC_API_KEY: 'set' })).toEqual(off);
  expect(
    featuresBody({ AI_ENQUIRY_ASSISTANT: 'on', ANTHROPIC_API_KEY: 'set' }),
  ).toEqual({ ...off, enquiryAssistant: true });
  expect(
    featuresBody({ AI_FORM_BUILDING: 'on', ANTHROPIC_API_KEY: 'set' }),
  ).toEqual({ ...off, formBuilding: true });
  // Changing a form has its own switch: building being on does not turn it on.
  expect(featuresBody({ AI_FORM_CHANGES: 'on' })).toEqual(off);
  expect(
    featuresBody({ AI_FORM_CHANGES: 'on', ANTHROPIC_API_KEY: 'set' }),
  ).toEqual({ ...off, formChanges: true });
});
