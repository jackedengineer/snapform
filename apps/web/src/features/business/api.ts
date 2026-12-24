import { businessSchema } from '@snapform/contracts/business';
import type { BusinessInput } from '@snapform/contracts/business';
import { request } from '../forms/api';
const path = (workspaceId: string) =>
  `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/business`;
export const businessKey = (userId: string, workspaceId: string) => [
  'business',
  userId,
  workspaceId,
];
export const fetchBusiness = (workspaceId: string, signal?: AbortSignal) =>
  request(path(workspaceId), { signal }, (value) =>
    businessSchema.parse(value),
  );
export const saveBusiness = (workspaceId: string, input: BusinessInput) =>
  request(
    path(workspaceId),
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
    (value) => businessSchema.parse(value),
  );
