import { expect, it } from 'vitest';
import { callHash, callToken } from './call-link.ts';
const key = btoa('k'.repeat(32)),
  id = '7a1f8a6e-32f1-4d59-9e53-0f1f0f7bb001',
  other = '7a1f8a6e-32f1-4d59-9e53-0f1f0f7bb002';
it('gives the same secret for the same reply, and only for it', async () => {
  const token = await callToken(key, id);
  expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(await callToken(key, id.toUpperCase())).toBe(token);
  expect(await callToken(key, other)).not.toBe(token);
  expect(await callToken(btoa('j'.repeat(32)), id)).not.toBe(token);
});
it('makes nothing without a whole key or a real id', async () => {
  expect(await callToken('', id)).toBeNull();
  expect(await callToken(btoa('short'), id)).toBeNull();
  await expect(callToken(key, 'not-an-id')).rejects.toThrow();
});
it('hashes only something that could be a link', async () => {
  expect(await callHash(await callToken(key, id))).toMatch(/^[0-9a-f]{64}$/);
  for (const bad of [null, '', 'x'.repeat(43) + '=', 'x'.repeat(42)])
    expect(await callHash(bad)).toBeNull();
});
