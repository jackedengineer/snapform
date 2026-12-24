import { createFileRoute } from '@tanstack/react-router';
import { BusinessPage } from '../features/business/BusinessPage';
export const Route = createFileRoute(
  '/_account/workspaces/$workspaceId/business',
)({
  head: () => ({
    meta: [
      { name: 'robots', content: 'noindex, nofollow' },
      { title: 'Your business · Snapform' },
    ],
  }),
  component: Page,
});
function Page() {
  const { workspaceId } = Route.useParams();
  return <BusinessPage key={workspaceId} workspaceId={workspaceId} />;
}
