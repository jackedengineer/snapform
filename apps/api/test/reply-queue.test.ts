import { expect, it, vi } from 'vitest';
import { queueReply } from '../src/reply-queue.ts';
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
