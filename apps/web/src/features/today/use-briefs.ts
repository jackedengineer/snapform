import { useQueries, useQueryClient } from '@tanstack/react-query';
import type { WaitingEnquiry } from '@snapform/contracts/enquiries';
import type { AssistantBrief } from '@snapform/contracts/enquiry-assistant';
import { askForBrief } from './api';
import { readBrief } from './brief';
/**
 * Asks for the briefs that weren't ready when the page loaded: the person being
 * read and the next two, so moving on never waits. Briefs already here stay.
 */
export function useBriefs(
  userId: string,
  workspaceId: string,
  waiting: readonly WaitingEnquiry[],
  index: number,
): ReadonlyMap<
  string,
  { brief: AssistantBrief | null; reading: boolean; limit: boolean }
> {
  const cache = useQueryClient(),
    keyOf = (id: string) => ['brief', userId, workspaceId, id];
  const ids = waiting.flatMap(({ id, brief }, place) =>
    !brief &&
    ((place >= index && place < index + 3) || cache.getQueryData(keyOf(id)))
      ? [id]
      : [],
  );
  return useQueries({
    queries: ids.map((id) => ({
      queryKey: keyOf(id),
      queryFn: () => readBrief(() => askForBrief(workspaceId, id)),
      staleTime: Infinity,
      retry: false,
    })),
    combine: (results) =>
      new Map(
        results.map(({ data, isPending }, index) => [
          ids[index],
          {
            brief: (data !== 'limit' && data) || null,
            reading: isPending,
            limit: data === 'limit',
          },
        ]),
      ),
  });
}
