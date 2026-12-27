import { Link, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AuthFrame } from '../auth/AuthFrame';
import { currentUser } from '../auth/api';
import { useLinkToken } from '../auth/use-link-token';
import { acceptInvite } from './api';
import './team.css';

// The token stays in the URL fragment, which browsers never send to a server.
// It is read here, posted once in a request body, and dropped on success.
export function InviteAccept() {
  const token = useLinkToken();
  const navigate = useNavigate();
  const profile = useQuery({
    queryKey: ['me'],
    queryFn: currentUser,
    retry: false,
    gcTime: 0,
  });
  const accept = useMutation({
    mutationFn: acceptInvite,
    gcTime: 0,
    // Replace the entry so Back never returns to the spent link.
    onSuccess: (workspaceId) =>
      navigate({
        to: '/workspaces/$workspaceId',
        params: { workspaceId },
        replace: true,
      }),
  });
  return (
    <AuthFrame
      title={token === '' ? 'This link doesn’t work' : 'You’re invited'}
      signup={false}
    >
      <section className="auth-panel invite-accept" aria-label="Accept invite">
        {token === undefined || profile.isPending ? (
          <p role="status">Checking your invite…</p>
        ) : !token ? (
          <>
            <h1>This invite link isn’t complete</h1>
            <p className="panel-description">
              Open the link from your invite email again, or ask the workspace
              owner for a new invite.
            </p>
            <Link className="button primary compact-button" to="/login">
              Go to sign in
            </Link>
          </>
        ) : profile.isError ? (
          <>
            <h1>Let’s try that again</h1>
            <p role="alert">We couldn’t check your account.</p>
            <button
              className="button primary"
              onClick={() => void profile.refetch()}
            >
              Try again
            </button>
          </>
        ) : !profile.data ? (
          <>
            <h1>Join your team on Snapform</h1>
            <p className="panel-description">
              Sign in with the email address the invite was sent to.
            </p>
            <Link
              className="button primary"
              to="/login"
              search={{ redirect: '/invite' }}
              hash={`token=${token}`}
            >
              Sign in to accept
            </Link>
            <p className="panel-description">
              New to Snapform? <Link to="/signup">Create an account</Link> with
              that address and verify it, then open the invite link again.
            </p>
          </>
        ) : (
          <>
            <h1>Join your team on Snapform</h1>
            <p className="panel-description">
              You’re signed in as {profile.data.email}. Accepting adds you to
              the workspace with the role in your invite.
            </p>
            <button
              type="button"
              className="button primary compact-button"
              disabled={accept.isPending}
              onClick={() => accept.mutate(token)}
            >
              {accept.isPending ? 'Joining…' : 'Accept invite'}
            </button>
            {accept.isError && (
              <p role="alert" className="request-error">
                {accept.error.message} To use another account, sign out from{' '}
                <Link to="/app">your workspaces</Link> and open this link again.
              </p>
            )}
          </>
        )}
      </section>
    </AuthFrame>
  );
}
