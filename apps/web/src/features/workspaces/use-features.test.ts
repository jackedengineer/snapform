import { afterEach, expect, it, vi } from 'vitest';
import { fetchFeatures } from './use-features';
afterEach(() => vi.unstubAllGlobals());
const answers = (body: unknown, status = 200) =>
  vi.stubGlobal('fetch', async () => Response.json(body, { status }));
it('turns a feature on only when the API says so', async () => {
  answers({
    formBuilding: true,
    formChanges: true,
    enquiryAssistant: true,
    callTimes: true,
  });
  expect(await fetchFeatures()).toEqual({
    formBuilding: true,
    formChanges: true,
    enquiryAssistant: true,
    callTimes: true,
  });
  answers({ formBuilding: 'yes' });
  expect(await fetchFeatures()).toEqual({
    formBuilding: false,
    formChanges: false,
    enquiryAssistant: false,
    callTimes: false,
  });
});
it('treats an unclear answer as off', async () => {
  const off = {
    formBuilding: false,
    formChanges: false,
    enquiryAssistant: false,
    callTimes: false,
  };
  answers(null);
  expect(await fetchFeatures()).toEqual(off);
  answers({ formBuilding: true }, 500);
  expect(await fetchFeatures()).toEqual(off);
});
