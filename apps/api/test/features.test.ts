import { SELF } from 'cloudflare:test';
import { expect, it } from 'vitest';
import { featuresBody } from '../src/form-builder.ts';

it('says form building is off unless it is switched on with a key', async () => {
  const response = await SELF.fetch('http://127.0.0.1:5173/api/v1/features');
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(await response.json()).toEqual({ formBuilding: false });
  expect(featuresBody({ AI_FORM_BUILDING: 'on' })).toEqual({
    formBuilding: false,
  });
  expect(featuresBody({ ANTHROPIC_API_KEY: 'set' })).toEqual({
    formBuilding: false,
  });
  expect(
    featuresBody({ AI_FORM_BUILDING: 'on', ANTHROPIC_API_KEY: 'set' }),
  ).toEqual({
    formBuilding: true,
  });
});
