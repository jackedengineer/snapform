import { createFileRoute } from '@tanstack/react-router';
import { TodayPage } from '../features/today/TodayPage';
export const Route = createFileRoute('/_account/workspaces/$workspaceId/today')(
  {
    head: () => ({
      meta: [
        { name: 'robots', content: 'noindex, nofollow' },
        { title: 'Today · Snapform' },
      ],
    }),
    validateSearch: (search: Record<string, unknown>): { person?: string } => ({
      person: typeof search.person === 'string' ? search.person : undefined,
    }),
    component: Page,
  },
);
function Page() {
  const { workspaceId } = Route.useParams();
  const { person } = Route.useSearch();
  return (
    <TodayPage key={workspaceId} workspaceId={workspaceId} person={person} />
  );
}
