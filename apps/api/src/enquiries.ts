import { json } from 'express';
import type { Request, RequestHandler, Response } from 'express';
import {
  enquiryStateInputSchema,
  enquiryStateReceiptSchema,
  replyInputSchema,
  replyReceiptSchema,
  replyUndoSchema,
  todayQuerySchema,
} from '@snapform/contracts/enquiries';
import type {
  EnquiryStateInput,
  ReplyInput,
  ReplyState,
  Today,
} from '@snapform/contracts/enquiries';
import { briefReceiptSchema } from '@snapform/contracts/enquiry-assistant';
import type { BriefReceipt } from '@snapform/contracts/enquiry-assistant';
import { createWorkspaceSchema } from '@snapform/contracts/workspace';
const identity = createWorkspaceSchema.shape.id;
type EnquiryRoute =
  | { kind: 'today'; workspaceId: string }
  | { kind: 'state'; workspaceId: string; id: string }
  | { kind: 'brief'; workspaceId: string; id: string }
  | { kind: 'replies'; workspaceId: string; id: string }
  | { kind: 'reply'; workspaceId: string; id: string; replyId: string }
  | { kind: 'call'; workspaceId: string; id: string; callId: string };
export type EnquiryCommands = {
  today: (
    workspaceId: string,
    query: { since: string; person?: string },
  ) => Promise<Today>;
  setState: (
    workspaceId: string,
    id: string,
    input: EnquiryStateInput,
  ) => Promise<{ state: EnquiryStateInput['state'] }>;
  reply: (
    workspaceId: string,
    id: string,
    input: ReplyInput,
  ) => Promise<{ id: string; status: ReplyState }>;
  undo: (
    workspaceId: string,
    id: string,
    replyId: string,
  ) => Promise<{ undone: boolean }>;
  sendSoon: (replyId: string) => void;
  /** Cancels a client's call and tells them. Null while calls are off. */
  cancelCall:
    ((workspaceId: string, id: string, callId: string) => Promise<void>) | null;
  /** Null while the assistant is switched off. */
  brief: ((workspaceId: string, id: string) => Promise<BriefReceipt>) | null;
};
const methods = {
  today: 'GET',
  state: 'PUT',
  brief: 'POST',
  replies: 'POST',
  reply: 'DELETE',
  call: 'DELETE',
} as const;
const id = '([A-Fa-f0-9-]{36})';
const pattern = new RegExp(
  `^/api/v1/workspaces/${id}/(?:(today)|enquiries/${id}(?:/(?:(replies)(?:/${id})?|(brief)|calls/${id}))?)$`,
);
export function matchEnquiryRoute(path: string): EnquiryRoute | null {
  const match = pattern.exec(path);
  if (!match) return null;
  const [workspace, enquiry, reply, call] = [
    match[1],
    match[3],
    match[5],
    match[7],
  ].map((value) => (value ? identity.safeParse(value) : undefined));
  if (!workspace?.success) return null;
  const workspaceId = workspace.data;
  if (match[2]) return { kind: 'today', workspaceId };
  if (!enquiry?.success) return null;
  if (match[6]) return { kind: 'brief', workspaceId, id: enquiry.data };
  if (call)
    return call.success
      ? { kind: 'call', workspaceId, id: enquiry.data, callId: call.data }
      : null;
  if (!match[4]) return { kind: 'state', workspaceId, id: enquiry.data };
  if (!reply) return { kind: 'replies', workspaceId, id: enquiry.data };
  return reply.success
    ? { kind: 'reply', workspaceId, id: enquiry.data, replyId: reply.data }
    : null;
}
// 5,000 characters are at most 20 KB of UTF-8, and up to twice that escaped.
const body = json({ limit: 49152, strict: true, inflate: false });
export const enquiryBody: RequestHandler = (req, res, next) => {
  const route = matchEnquiryRoute(req.path);
  if (
    !(route?.kind === 'state' && req.method === 'PUT') &&
    !(route?.kind === 'replies' && req.method === 'POST')
  )
    return next();
  if (!req.is('application/json')) {
    res.status(415).json({ error: { code: 'JSON_REQUIRED' } });
    return;
  }
  body(req, res, next);
};
const statuses: Record<string, number> = {
  INVALID_DAY: 422,
  INVALID_TIME: 422,
  FORBIDDEN: 403,
  WORKSPACE_NOT_FOUND: 404,
  RESPONSE_NOT_FOUND: 404,
  ALREADY_ANSWERED: 409,
  REPLY_CONFLICT: 409,
  RECIPIENT_UNAVAILABLE: 409,
  CALLS_UNAVAILABLE: 409,
  CALL_STARTED: 409,
  CALL_NOT_FOUND: 404,
  WORKSPACE_DELETION_PENDING: 409,
  REPLY_LIMIT_REACHED: 429,
};
export async function handleEnquiryRequest(
  req: Request,
  res: Response,
  route: EnquiryRoute,
  commands: EnquiryCommands,
) {
  if (req.method !== methods[route.kind]) {
    res.setHeader('Allow', methods[route.kind]);
    res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED' } });
    return;
  }
  const invalid = () =>
    void res.status(422).json({ error: { code: 'INVALID_ENQUIRY_REQUEST' } });
  if (route.kind !== 'today' && Object.keys(req.query).length) return invalid();
  try {
    if (route.kind === 'today') {
      const query = todayQuerySchema.safeParse(req.query);
      if (!query.success) return invalid();
      // getToday returns only what todaySchema allows.
      res.json(await commands.today(route.workspaceId, query.data));
    } else if (route.kind === 'state') {
      const input = enquiryStateInputSchema.safeParse(req.body);
      if (!input.success) return invalid();
      res.json(
        enquiryStateReceiptSchema.parse(
          await commands.setState(route.workspaceId, route.id, input.data),
        ),
      );
    } else if (route.kind === 'replies') {
      const input = replyInputSchema.safeParse(req.body);
      if (!input.success) return invalid();
      const reply = await commands.reply(
        route.workspaceId,
        route.id,
        input.data,
      );
      // The row is committed; if this wake is lost the sweep still sends it.
      if (reply.status === 'pending') commands.sendSoon(reply.id);
      res.status(202).json(replyReceiptSchema.parse({ reply }));
    } else if (route.kind === 'brief') {
      if (!commands.brief) {
        res.status(503).json({ error: { code: 'AI_UNAVAILABLE' } });
        return;
      }
      res.json(
        briefReceiptSchema.parse(
          await commands.brief(route.workspaceId, route.id),
        ),
      );
    } else if (route.kind === 'call') {
      if (!commands.cancelCall) throw Error('CALLS_UNAVAILABLE');
      await commands.cancelCall(route.workspaceId, route.id, route.callId);
      res.json({ cancelled: true });
    } else {
      res.json(
        replyUndoSchema.parse(
          await commands.undo(route.workspaceId, route.id, route.replyId),
        ),
      );
    }
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    if (!Object.hasOwn(statuses, code)) throw error;
    const status = statuses[code];
    res
      .status(status)
      .json({ error: { code: status === 404 ? 'NOT_FOUND' : code } });
  }
}
