import { Link } from '@tanstack/react-router';
import { useFeatures } from '../workspaces/use-features';
export function WorkspaceNav({ workspaceId }: { workspaceId: string }) {
  const params = { workspaceId },
    features = useFeatures();
  return (
    <nav className="workspace-nav" aria-label="Workspace">
      <Link to="/workspaces/$workspaceId/today" params={params}>
        Today
      </Link>
      <Link
        to="/workspaces/$workspaceId"
        params={params}
        activeOptions={{ exact: true }}
      >
        Forms
      </Link>
      {features?.enquiryAssistant && (
        <Link to="/workspaces/$workspaceId/business" params={params}>
          Your business
        </Link>
      )}
      {features?.callTimes && (
        <Link to="/workspaces/$workspaceId/calls" params={params}>
          Calls
        </Link>
      )}
      <Link to="/app">All workspaces</Link>
    </nav>
  );
}
