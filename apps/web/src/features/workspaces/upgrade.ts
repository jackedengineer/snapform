import type { Workspace } from '@snapform/contracts/workspace';
/**
 * The workspace "Upgrade to Pro" on /pricing means: the only one this person
 * owns. Null when they must choose, or own none.
 */
export function onlyOwned(
  workspaces: readonly Pick<Workspace, 'id' | 'role'>[],
) {
  const owned = workspaces.filter((workspace) => workspace.role === 'owner');
  return owned.length === 1 ? owned[0].id : null;
}
