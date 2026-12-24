import { expect, it, vi } from 'vitest';
import { queueCall, queueReply } from '../src/reply-queue.ts';
it('hands over only the reply’s id, after the undo window', async () => {
  const send = vi.fn(async () => ({}) as QueueSendResponse),
    replyId = crypto.randomUUID();
  await queueReply({ send }, replyId);
  expect(send).toHaveBeenCalledWith(
    { version: 1, replyId },
    { contentType: 'json', delaySeconds: 11 },
  );
});
it('leaves the reply to the sweep when the queue is down', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  await expect(
    queueReply(
      {
        send: async () => {
          throw Error('secret detail');
        },
      },
      crypto.randomUUID(),
    ),
  ).resolves.toBeUndefined();
  expect(log.mock.calls).toEqual([
    [JSON.stringify({ event: 'reply_queue_unavailable' })],
  ]);
  log.mockRestore();
});
it('sends a call’s emails at once, and survives a lost message', async () => {
  const send = vi.fn(async () => {}),
    id = crypto.randomUUID();
  await queueCall({ send } as never, id);
  expect(send).toHaveBeenCalledWith(
    { version: 1, callId: id },
    { contentType: 'json' },
  );
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  await queueCall(
    { send: vi.fn(async () => Promise.reject(Error('down'))) } as never,
    id,
  );
  expect(quiet).toHaveBeenCalledWith(
    JSON.stringify({ event: 'call_queue_unavailable' }),
  );
  quiet.mockRestore();
});
