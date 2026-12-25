import { useQuery } from '@tanstack/react-query';
type Features = {
  formBuilding: boolean;
  formChanges: boolean;
  enquiryAssistant: boolean;
  callTimes: boolean;
};
/** What the API has switched on. Anything unclear counts as off. */
export async function fetchFeatures(): Promise<Features> {
  let body: unknown;
  try {
    const response = await fetch('/api/v1/features', {
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
    if (response.ok) body = await response.json();
  } catch {
    // The page works without these.
  }
  const on = new Map(Object.entries(body ?? {}));
  return {
    formBuilding: on.get('formBuilding') === true,
    formChanges: on.get('formChanges') === true,
    enquiryAssistant: on.get('enquiryAssistant') === true,
    callTimes: on.get('callTimes') === true,
  };
}
export const useFeatures = () =>
  useQuery({
    queryKey: ['features'],
    queryFn: fetchFeatures,
    staleTime: 5 * 60 * 1000,
  }).data;
