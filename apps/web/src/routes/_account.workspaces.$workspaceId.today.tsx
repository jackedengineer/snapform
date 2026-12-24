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
    component: Page,
  },
);
function Page() {
  const { workspaceId } = Route.useParams();
  return <TodayPage key={workspaceId} workspaceId={workspaceId} />;
}
