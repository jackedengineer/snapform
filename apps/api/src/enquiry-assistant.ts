import type { Request, Response } from 'express';
import { openDatabase } from '@snapform/database';
import {
  claimSubmittedBrief,
  finishBrief,
} from '@snapform/database/enquiry-assistant';
import type {
  BriefClaim,
  BriefResult,
} from '@snapform/database/enquiry-assistant';
import { businessInputSchema } from '@snapform/contracts/business';
import type { Business, BusinessInput } from '@snapform/contracts/business';
import type { BriefReceipt } from '@snapform/contracts/enquiry-assistant';
import {
  checkBrief,
  readableEnquiry,
} from '@snapform/contracts/enquiry-reading';
import { assembleContext } from '@snapform/contracts/form-context';
import { createWorkspaceSchema } from '@snapform/contracts/workspace';
import { enquiryRequest } from './enquiry-assistant-request.ts';
import { makeEnquiryReader } from './enquiry-reader.ts';
import type { ReadEnquiry } from './enquiry-reader.ts';

type Settings = { AI_ENQUIRY_ASSISTANT?: string; ANTHROPIC_API_KEY?: string };
/** Null unless the operator switched the assistant on and there is a key. */
export function enquiryReader(settings: Settings): ReadEnquiry | null {
  return settings.AI_ENQUIRY_ASSISTANT === 'on' && settings.ANTHROPIC_API_KEY
    ? makeEnquiryReader(settings.ANTHROPIC_API_KEY)
    : null;
}

/**
 * Reads one claimed enquiry and saves the checked result (ADR-028). The log
 * line has sizes and an outcome; never the answers, the card or the reply.
 */
export async function prepareBrief(
  claim: BriefClaim,
  read: ReadEnquiry,
  finish: (token: string, result: BriefResult) => Promise<unknown>,
): Promise<BriefReceipt> {
  if (claim.state !== 'claimed') return claim;
  const started = performance.now();
  let result: BriefResult = {
    outcome: 'failed',
    brief: null,
    model: null,
    usage: null,
  };
  try {
    const { title, rows } = readableEnquiry(claim.definition, claim.answers),
      card = assembleContext({ request: '', profile: claim.profile }).business,
      { output, outcome, model, usage } = await read(
        enquiryRequest({ title, rows, card }),
      ),
      brief =
        outcome === 'read' ? checkBrief(output, { title, rows, card }) : null;
    result = {
      outcome: outcome === 'read' && !brief ? 'rejected' : outcome,
      brief,
      model,
      usage,
    };
  } catch {
    // Counted as a failed attempt below; Today asks again up to three times.
  }
  await finish(claim.token, result);
  console.log(
    JSON.stringify({
      event: 'ai_enquiry_brief',
      outcome: result.outcome,
      model: result.model,
      usage: result.usage,
      durationMs: Math.round(performance.now() - started),
    }),
  );
  return result.brief
    ? { state: 'ready', brief: result.brief }
    : { state: 'none' };
}

/**
 * Runs after a client has their confirmation, so nothing here can slow or fail
 * a submission. If it is lost, Today asks again when the owner opens it.
 */
export async function readSubmittedEnquiry(
  settings: Settings & { DATABASE_URL: string },
  publicId: string,
  sessionId: string,
  hash: string,
  read = enquiryReader(settings),
) {
  if (!read) return;
  try {
    const { db, close } = await openDatabase(settings.DATABASE_URL);
    try {
      await prepareBrief(
        await claimSubmittedBrief(db, publicId, sessionId, hash),
        read,
        (token, result) => finishBrief(db, token, result),
      );
    } finally {
      await close();
    }
  } catch {
    console.error(JSON.stringify({ event: 'ai_enquiry_brief_unavailable' }));
  }
}

const businessPath = /^\/api\/v1\/workspaces\/([A-Fa-f0-9-]{36})\/business$/;
export function matchBusinessRoute(path: string) {
  const id = createWorkspaceSchema.shape.id.safeParse(
    businessPath.exec(path)?.[1],
  );
  return id.success ? { workspaceId: id.data } : null;
}
const statuses = new Map([
  ['FORBIDDEN', 403],
  ['WORKSPACE_NOT_FOUND', 404],
  ['WORKSPACE_DELETION_PENDING', 409],
]);
export async function handleBusinessRequest(
  req: Request,
  res: Response,
  { workspaceId }: { workspaceId: string },
  commands: {
    enabled: boolean;
    get: (workspaceId: string) => Promise<Business>;
    save: (workspaceId: string, input: BusinessInput) => Promise<Business>;
  },
) {
  if (req.method !== 'GET' && req.method !== 'PUT') {
    res.setHeader('Allow', 'GET, PUT');
    res.status(405).json({ error: { code: 'METHOD_NOT_ALLOWED' } });
    return;
  }
  if (!commands.enabled) {
    res.status(503).json({ error: { code: 'AI_UNAVAILABLE' } });
    return;
  }
  try {
    if (req.method === 'GET') {
      res.json(await commands.get(workspaceId));
      return;
    }
    const input = businessInputSchema.safeParse(req.body);
    if (!input.success) {
      res.status(422).json({ error: { code: 'INVALID_BUSINESS' } });
      return;
    }
    res.json(await commands.save(workspaceId, input.data));
  } catch (error) {
    const code = error instanceof Error ? error.message : '',
      status = statuses.get(code);
    if (!status) throw error;
    res.status(status).json({ error: { code } });
  }
}
