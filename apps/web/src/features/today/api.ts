import {
  enquiryStateReceiptSchema,
  replyReceiptSchema,
  replyUndoSchema,
  todayQuerySchema,
  todaySchema,
} from '@snapform/contracts/enquiries';
import { briefReceiptSchema } from '@snapform/contracts/enquiry-assistant';
import type {
  EnquiryStateInput,
  ReplyInput,
} from '@snapform/contracts/enquiries';
import { request } from '../forms/api';
import { dayStart } from './today';
const base = (workspaceId: string) =>
  `/api/v1/workspaces/${encodeURIComponent(workspaceId)}`;
const enquiryPath = (workspaceId: string, id: string) =>
  `${base(workspaceId)}/enquiries/${encodeURIComponent(id)}`;
const messages = {
  ALREADY_ANSWERED: 'Someone has already replied to this enquiry.',
  REPLY_CONFLICT: 'An earlier version of this reply is already on its way.',
  RECIPIENT_UNAVAILABLE: 'This enquiry’s email address has changed.',
  REPLY_LIMIT_REACHED:
    'Your workspace has sent 50 replies in 24 hours, the most Snapform allows. Try again later.',
  NOT_FOUND: 'This enquiry has been deleted.',
  CALLS_UNAVAILABLE:
    'Picking a call time isn’t available right now. Untick it to send your reply.',
  CALL_STARTED: 'This call has already started.',
};
const send = (method: string, body: unknown) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
export const fetchToday = (
  workspaceId: string,
  signal?: AbortSignal,
  person?: string,
) =>
  request(
    // Anything in the address that isn't a person is left out, not sent.
    `${base(workspaceId)}/today?since=${encodeURIComponent(dayStart(new Date()))}${person && todayQuerySchema.shape.person.safeParse(person).success ? `&person=${person}` : ''}`,
    { signal },
    (value) => todaySchema.parse(value),
  );
export const setState = (
  workspaceId: string,
  id: string,
  input: EnquiryStateInput,
) =>
  request(
    enquiryPath(workspaceId, id),
    send('PUT', input),
    (value) => enquiryStateReceiptSchema.parse(value),
    messages,
  );
export const sendReply = (workspaceId: string, id: string, input: ReplyInput) =>
  request(
    `${enquiryPath(workspaceId, id)}/replies`,
    send('POST', input),
    (value) => replyReceiptSchema.parse(value).reply,
    messages,
  );
/** Starts reading if nobody has, so asking twice is harmless. */
export const askForBrief = (workspaceId: string, id: string) =>
  request(
    `${enquiryPath(workspaceId, id)}/brief`,
    { method: 'POST' },
    (value) => briefReceiptSchema.parse(value),
  );
export const undoReply = (workspaceId: string, id: string, replyId: string) =>
  request(
    `${enquiryPath(workspaceId, id)}/replies/${encodeURIComponent(replyId)}`,
    { method: 'DELETE' },
    (value) => replyUndoSchema.parse(value).undone,
    messages,
  );
export const cancelCall = (workspaceId: string, id: string, callId: string) =>
  request(
    `${enquiryPath(workspaceId, id)}/calls/${encodeURIComponent(callId)}`,
    { method: 'DELETE' },
    () => true,
    { ...messages, CALLS_UNAVAILABLE: 'Calls can’t be cancelled right now.' },
  );
