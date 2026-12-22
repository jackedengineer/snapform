import { createFileRoute } from '@tanstack/react-router';
import { WorkspaceHome } from '../features/workspaces/WorkspaceHome';
import { useAccountUser } from '../features/auth/AccountLayout';
import { GuestImport } from '../features/start/GuestImport';
import { GuestWelcome } from '../features/start/GuestWelcome';
export const Route = createFileRoute('/_account/app')({
  // Added by the API when an emailed link has just signed this browser in.
  validateSearch: (search: Record<string, unknown>): { confirmed?: 1 } =>
    search.confirmed === 1 || search.confirmed === '1' ? { confirmed: 1 } : {},
  head: () => ({
    meta: [
      { name: 'robots', content: 'noindex, nofollow' },
      { title: 'Your workspaces · Snapform' },
    ],
  }),
  component: Account,
});
function Account() {
  const user = useAccountUser();
  const { confirmed } = Route.useSearch();
  return (
    <div className="account-home">
      <h1>
        Welcome, {user.name}
        <span className="accent-dot">.</span>
      </h1>
      {confirmed ? (
        <GuestWelcome key={'welcome:' + user.id} />
      ) : (
        <>
          <p className="intro-copy">
            Your forms and their responses live in a workspace.
          </p>
          <GuestImport key={'guest:' + user.id} />
          <WorkspaceHome key={user.id} userId={user.id} />
        </>
      )}
    </div>
  );
}
