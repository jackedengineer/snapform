import type { Workspace } from '@snapform/contracts/workspace';
import { createFormRequest, fetchForm } from '../forms/api';
import { createWorkspaceRequest } from '../workspaces/api';
import { guestDraftKey, importPlan, type GuestDraft } from './guest-draft';

export function forgetGuestDraft() {
  try {
    localStorage.removeItem(guestDraftKey);
  } catch {
    // Nothing to remove without storage.
  }
}
// Makes the waiting form this account's: in a new workspace named after the
// business, or in one the person can already edit. Safe to try again.
export async function addGuestDraft(
  draft: GuestDraft,
  workspaces: Workspace[],
) {
  const plan = importPlan(draft, workspaces);
  let workspaceId: string;
  if (plan.kind === 'existing') workspaceId = plan.workspaceId;
  else {
    // A retry after a lost reply finds the workspace it already made.
    const made = workspaces.find((item) => item.id === plan.workspace.id);
    workspaceId = made
      ? made.id
      : (await createWorkspaceRequest(plan.workspace)).id;
  }
  try {
    await createFormRequest(workspaceId, {
      id: draft.formId,
      definition: draft.definition,
    });
  } catch (error) {
    // The same retry rule: a form that already exists was made by us.
    await fetchForm(workspaceId, draft.formId).catch(() => {
      throw error;
    });
  }
  return { workspaceId, formId: draft.formId };
}
