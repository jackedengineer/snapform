import { Link } from '@tanstack/react-router';
export function WorkspaceNav({ workspaceId }: { workspaceId: string }) {
  const params = { workspaceId };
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
      <Link to="/app">All workspaces</Link>
    </nav>
  );
}
