import { createFileRoute } from '@tanstack/react-router';
import { CallHours } from '../features/calls/CallHours';
export const Route = createFileRoute('/_account/workspaces/$workspaceId/calls')(
  {
    head: () => ({
      meta: [
        { name: 'robots', content: 'noindex, nofollow' },
        { title: 'Calls · Snapform' },
      ],
    }),
    component: Page,
  },
);
function Page() {
  const { workspaceId } = Route.useParams();
  return <CallHours key={workspaceId} workspaceId={workspaceId} />;
}
