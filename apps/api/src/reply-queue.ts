import { UNDO_SECONDS } from '@snapform/contracts/enquiries';
import type { CallMessage, ReplyMessage } from '@snapform/contracts/enquiries';
// One second past the undo window, so Jobs never arrives before the reply is
// due. A lost message is not a lost reply: the 30-minute sweep finds the row.
export async function queueReply(
  queue: Pick<Queue<ReplyMessage>, 'send'>,
  replyId: string,
) {
  try {
    await queue.send(
      { version: 1, replyId },
      { contentType: 'json', delaySeconds: UNDO_SECONDS + 1 },
    );
  } catch {
    console.error(JSON.stringify({ event: 'reply_queue_unavailable' }));
  }
}
/** Its rows are due at once; the same sweep covers a lost message. */
export async function queueCall(
  queue: Pick<Queue<CallMessage>, 'send'>,
  callId: string,
) {
  try {
    await queue.send({ version: 1, callId }, { contentType: 'json' });
  } catch {
    console.error(JSON.stringify({ event: 'call_queue_unavailable' }));
  }
}
