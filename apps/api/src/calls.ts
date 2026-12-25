import { json, Router } from 'express';
import type { Request, RequestHandler, Response } from 'express';
import { openDatabase } from '@snapform/database';
import {
  bookClientCall,
  cancelClientCall,
  readClientCall,
} from '@snapform/database/calls';
import type { OfferedCall } from '@snapform/database/calls';
import { calendarFile } from '@snapform/contracts/call-calendar';
import { callHash } from '@snapform/contracts/call-link';
import { openTimes } from '@snapform/contracts/call-times';
import {
  CALL_CHANGES,
  callHoursInputSchema,
  callPageSchema,
  callTimeSchema,
} from '@snapform/contracts/calls';
import type {
  CallHoursInput,
  CallSettings,
  CallTime,
} from '@snapform/contracts/calls';
import { publicPlanFlags } from '@snapform/contracts/plans';
import { createWorkspaceSchema } from '@snapform/contracts/workspace';
import { queueCall } from './reply-queue.ts';
import { requestScope } from './request-context.ts';

/** Off unless the operator switched it on and links can be made (ADR-030). */
export function callsOn(settings: {
  CALL_TIMES?: string;
  WEBHOOK_ENCRYPTION_KEY?: string;
}): boolean {
  return (
    settings.CALL_TIMES === 'on' &&
    /^[A-Za-z0-9+/]{43}=$/.test(settings.WEBHOOK_ENCRYPTION_KEY ?? '')
  );
}

const statuses = new Map([
  ['FORBIDDEN', 403],
  ['WORKSPACE_NOT_FOUND', 404],
  ['CALL_NOT_FOUND', 404],
  ['TIME_TAKEN', 409],
  ['CALL_STARTED', 409],
  ['TOO_MANY_CHANGES', 409],
  ['WORKSPACE_DELETION_PENDING', 409],
]);
function refuse(res: Response, error: unknown) {
  const code = error instanceof Error ? error.message : '',
    status = statuses.get(code);
  if (!status) throw error;
  res.status(status).json({ error: { code } });
}
function notAllowed(res: Response, methods: string) {
  res.setHeader('Allow', methods);
  res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED' } });
}

export type ClientCallCommands = {
  now: () => number;
  read: (hash: string) => Promise<OfferedCall | null>;
  book: (hash: string, input: CallTime) => Promise<string>;
  cancel: (hash: string) => Promise<string>;
  sendSoon: (callId: string) => void;
};
const timesOf = ({ hours, busy }: OfferedCall, now: number) =>
  openTimes(hours, busy, now);
// The owner's hours, zone and other calls stay here; the page gets only times.
function pageOf(offer: OfferedCall, now: number) {
  const canChange =
    offer.change < CALL_CHANGES &&
    !(offer.call && Date.parse(offer.call.startsAt) <= now);
  const call = offer.call && {
    id: offer.id,
    change: offer.change,
    ...offer.call,
  };
  return callPageSchema.parse({
    business: offer.business,
    formTitle: offer.formTitle,
    accent: offer.accent,
    badge: publicPlanFlags(offer.plan)?.badge ?? true,
    minutes: offer.hours.minutes,
    revision: offer.hours.revision,
    times: canChange
      ? timesOf(offer, now).filter((time) => time !== offer.call?.startsAt)
      : [],
    call: call && {
      ...call,
      calendar: calendarFile(
        { ...call, title: `Call with ${offer.business}` },
        now,
      ),
    },
    cancelledBy: offer.cancelledBy,
    canChange,
  });
}
/** One client's link: read it, pick or move a time, or cancel. */
export async function handleClientCall(
  req: Request,
  res: Response,
  commands: ClientCallCommands,
) {
  if (!['GET', 'PUT', 'DELETE'].includes(req.method))
    return notAllowed(res, 'GET, PUT, DELETE');
  const hash = await callHash(
    /^Bearer ([^ ]+)$/i.exec(req.get('Authorization') ?? '')?.[1] ?? null,
  );
  const missing = () =>
    void res.status(404).json({ error: { code: 'CALL_NOT_FOUND' } });
  if (!hash) return missing();
  try {
    let changed: string | null = null;
    if (req.method === 'DELETE') changed = await commands.cancel(hash);
    if (req.method === 'PUT') {
      const input = callTimeSchema.safeParse(req.body);
      if (!input.success) {
        res.status(422).json({ error: { code: 'INVALID_CALL_REQUEST' } });
        return;
      }
      const offer = await commands.read(hash);
      if (!offer) return missing();
      const startsAt = new Date(input.data.startsAt).toISOString();
      if (offer.call?.startsAt !== startsAt) {
        // The database repeats the checks that another request could change.
        if (
          offer.hours.revision !== input.data.revision ||
          !timesOf(offer, commands.now()).includes(startsAt)
        )
          throw Error('TIME_TAKEN');
        changed = await commands.book(hash, { ...input.data, startsAt });
      }
    }
    // The rows are committed; if this wake is lost the sweep still sends them.
    if (changed) commands.sendSoon(changed);
    const offer = await commands.read(hash);
    if (!offer) return missing();
    res.json(pageOf(offer, commands.now()));
  } catch (error) {
    refuse(res, error);
  }
}

const publicPath = '/api/v1/public/call';
const body = json({ limit: 1024, strict: true, inflate: false });
export const callBody: RequestHandler = (req, res, next) => {
  if (req.method !== 'PUT') return next();
  if (!req.is('application/json')) {
    res.status(415).json({ error: { code: 'JSON_REQUIRED' } });
    return;
  }
  body(req, res, next);
};
export const callRoutes = Router();
callRoutes.all(publicPath, async (req, res, next) => {
  const scope = requestScope.getStore();
  if (!scope) throw new Error('Request context is required.');
  const settings = scope.environment,
    key = req.get('cf-connecting-ip') || 'local';
  if (!(await settings.PUBLIC_READ_RATE_LIMIT.limit({ key })).success) {
    res.setHeader('Retry-After', '60');
    res.status(429).json({ error: { code: 'RATE_LIMITED' } });
    return;
  }
  if (!callsOn(settings) || !settings.DATABASE_URL) {
    res.status(503).json({ error: { code: 'CALLS_UNAVAILABLE' } });
    return;
  }
  next();
});
callRoutes.all(publicPath, callBody, async (req, res, next) => {
  const scope = requestScope.getStore();
  if (!scope) throw new Error('Request context is required.');
  const completion = (async () => {
    const { db, close } = await openDatabase(scope.environment.DATABASE_URL);
    try {
      await handleClientCall(req, res, {
        now: Date.now,
        read: (hash) => readClientCall(db, hash),
        book: (hash, input) => bookClientCall(db, hash, input),
        cancel: (hash) => cancelClientCall(db, hash),
        sendSoon: (callId) =>
          scope.context.waitUntil(queueCall(scope.environment.REPLIES, callId)),
      });
    } finally {
      await close();
    }
  })();
  // Keeps the connection's cleanup alive after the response has gone.
  scope.context.waitUntil(completion.catch(() => {}));
  try {
    await completion;
  } catch (error) {
    if (res.headersSent) res.destroy();
    else next(error);
  }
});

const settingsPath = /^\/api\/v1\/workspaces\/([A-Fa-f0-9-]{36})\/calls$/;
export function matchCallSettingsRoute(path: string) {
  const id = createWorkspaceSchema.shape.id.safeParse(
    settingsPath.exec(path)?.[1],
  );
  return id.success ? { workspaceId: id.data } : null;
}
export async function handleCallSettings(
  req: Request,
  res: Response,
  { workspaceId }: { workspaceId: string },
  commands: {
    enabled: boolean;
    get: (workspaceId: string) => Promise<CallSettings>;
    save: (workspaceId: string, input: CallHoursInput) => Promise<CallSettings>;
  },
) {
  if (req.method !== 'GET' && req.method !== 'PUT')
    return notAllowed(res, 'GET, PUT');
  if (!commands.enabled) {
    res.status(503).json({ error: { code: 'CALLS_UNAVAILABLE' } });
    return;
  }
  try {
    if (req.method === 'GET') {
      res.json(await commands.get(workspaceId));
      return;
    }
    const input = callHoursInputSchema.safeParse(req.body);
    if (!input.success) {
      res.status(422).json({ error: { code: 'INVALID_CALL_HOURS' } });
      return;
    }
    res.json(await commands.save(workspaceId, input.data));
  } catch (error) {
    refuse(res, error);
  }
}
