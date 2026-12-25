import { callPageSchema, callSettingsSchema } from '@snapform/contracts/calls';
import type { CallHoursInput, CallTime } from '@snapform/contracts/calls';
import { request } from '../forms/api';
const settingsPath = (workspaceId: string) =>
  `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/calls`;
const put = (body: unknown) => ({
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
const off = {
  CALLS_UNAVAILABLE: 'Picking a call time isn’t available right now.',
};
export const fetchCallSettings = (workspaceId: string, signal?: AbortSignal) =>
  request(
    settingsPath(workspaceId),
    { signal },
    (value) => callSettingsSchema.parse(value),
    off,
  );
export const saveCallHours = (workspaceId: string, input: CallHoursInput) =>
  request(
    settingsPath(workspaceId),
    put(input),
    (value) => callSettingsSchema.parse(value),
    off,
  );
const messages = {
  ...off,
  CALL_NOT_FOUND: 'This link no longer works.',
  TIME_TAKEN: 'That time has just gone. Pick another one.',
  CALL_STARTED: 'This call has already started.',
  TOO_MANY_CHANGES: 'This call has been changed too many times.',
};
// The link's secret goes in a header, so no address or log ever holds it.
const link = (token: string, init: RequestInit = {}) =>
  request(
    '/api/v1/public/call',
    {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${token}` },
    },
    (value) => callPageSchema.parse(value),
    messages,
  );
export const fetchCall = (token: string, signal?: AbortSignal) =>
  link(token, { signal });
/** Picks or moves the time; null cancels. */
export const changeCall = (token: string, time: CallTime | null) =>
  link(token, time ? put(time) : { method: 'DELETE' });
