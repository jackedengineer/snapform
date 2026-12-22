import { expect, it } from 'vitest';
import { onlyOwned } from './upgrade';

const owner = (id: string) => ({ id, role: 'owner' as const });
const member = (id: string) => ({ id, role: 'editor' as const });

it('sends an upgrade straight to billing when one workspace can be upgraded', () => {
  expect(onlyOwned([owner('a')])).toBe('a');
  // Only an owner can change a plan, so workspaces joined as an editor don't count.
  expect(onlyOwned([member('m'), owner('a'), member('n')])).toBe('a');
});
it('asks which workspace when there is a choice or nothing to upgrade', () => {
  expect(onlyOwned([owner('a'), owner('b')])).toBeNull();
  expect(onlyOwned([member('m')])).toBeNull();
  expect(onlyOwned([])).toBeNull();
});
