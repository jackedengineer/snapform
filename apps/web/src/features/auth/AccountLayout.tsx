import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useSyncExternalStore,
} from 'react';
import {
  Link,
  Outlet,
  useLocation,
  useNavigate,
  useParams,
} from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { authPost, currentUser } from './api';
import { signInSearch } from './redirect';
import { markPageEnd } from './page-end';
import { initialsOf, skyAt, skyChoice } from './sky';
import { useFeatures } from '../workspaces/use-features';
import { billingQueryKey, fetchBilling } from '../billing/api';
import { upgradeOpen } from '../billing/usage';
import type { User } from './api';
import {
  endDraftSession,
  prepareDraftSignOut,
  draftSessionChannel,
  draftSessionEnded,
} from '../forms/draft-session';
const SignOutGuardContext = createContext<React.RefObject<
  (() => Promise<void>) | null
> | null>(null);
export function useSignOutGuard() {
  return useContext(SignOutGuardContext);
}
const AccountContext = createContext<User | null>(null);
export function useAccountUser() {
  const user = useContext(AccountContext);
  if (!user) throw new Error('A verified account layout is required.');
  return user;
}
const still = () => () => {};
export function AccountLayout() {
  const { workspaceId } = useParams({ strict: false }),
    features = useFeatures();
  // Read after the page loads, so the server and the browser start the same.
  const choice = useSyncExternalStore(
      skyChoice.watch,
      skyChoice.now,
      () => null,
    ),
    hour = useSyncExternalStore(
      still,
      () => new Date().getHours(),
      () => null,
    );
  const queryClient = useQueryClient(),
    navigate = useNavigate();
  const profile = useQuery({
    queryKey: ['me'],
    queryFn: currentUser,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
  // The same answer the Forms, Team and billing pages read, so it is asked once.
  const billing = useQuery({
    queryKey: billingQueryKey(profile.data?.id ?? '', workspaceId ?? ''),
    queryFn: ({ signal }) => fetchBilling(workspaceId ?? '', signal),
    enabled: Boolean(profile.data && workspaceId),
  }).data;
  const location = useLocation();
  const signedOut = !profile.data && !profile.isPending && !profile.isError;
  const returnTo = signInSearch(location.pathname, location.searchStr);
  // Today, Forms and Answers share the sky. Other pages keep their plain
  // background.
  const [, area, , place] = location.pathname.split('/'),
    sky =
      area === 'workspaces' &&
      (!place || place === 'today' || place === 'responses') &&
      choice &&
      hour !== null
        ? choice === 'auto'
          ? skyAt(hour)
          : choice
        : undefined;
  const redirected = useRef(false);
  useEffect(() => {
    // Send signed-out visitors straight to sign-in once, and bring them back
    // here afterwards. The layout can briefly outlive the navigation, so the
    // guard prevents re-redirecting from the sign-in page itself.
    if (!signedOut || redirected.current) return;
    redirected.current = true;
    void navigate({ to: '/login', search: returnTo, replace: true });
  }, [signedOut, returnTo, navigate]);
  const signOutGuard = useRef<(() => Promise<void>) | null>(null);
  const logout = useMutation({
    mutationFn: async () => {
      if (!(await prepareDraftSignOut(signOutGuard.current))) return false;
      await authPost('sign-out', {});
      return true;
    },
    onSuccess: async (signedOut) => {
      if (!signedOut) return;
      try {
        await endDraftSession();
      } finally {
        queryClient.clear();
      }
      await navigate({ to: '/login' });
    },
  });
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(draftSessionChannel);
    channel.onmessage = (event: MessageEvent<unknown>) => {
      if (event.data !== 'signed-out') return;
      window.dispatchEvent(new Event(draftSessionEnded));
      queryClient.clear();
      void navigate({ to: '/login' });
    };
    return () => channel.close();
  }, [queryClient, navigate]);
  const shell = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    const mark = () => {
      if (shell.current && main.current)
        markPageEnd(shell.current, main.current, window);
    };
    const sized = new ResizeObserver(mark);
    if (main.current) sized.observe(main.current);
    window.addEventListener('resize', mark);
    return () => {
      sized.disconnect();
      window.removeEventListener('resize', mark);
    };
  }, []);
  return (
    <div className="app-shell" data-sky={sky} ref={shell}>
      <header className="topbar">
        <Link className="wordmark" to="/app" aria-label="Snapform workspaces">
          snapform
          <span className="wordmark-caret" aria-hidden="true" />
        </Link>
        {profile.data && workspaceId && (
          <nav className="top-nav" aria-label="Workspace">
            <Link to="/workspaces/$workspaceId/today" params={{ workspaceId }}>
              Today
            </Link>
            <Link
              to="/workspaces/$workspaceId"
              params={{ workspaceId }}
              activeOptions={{ exact: true }}
              aria-current={
                !place || place === 'forms' || place === 'responses'
                  ? 'page'
                  : undefined
              }
            >
              Forms
            </Link>
          </nav>
        )}
        {profile.data && (
          <>
            {workspaceId && upgradeOpen(billing) && place !== 'billing' && (
              <Link
                className="upgrade"
                to="/workspaces/$workspaceId/billing"
                params={{ workspaceId }}
              >
                Upgrade
              </Link>
            )}
            <button
              type="button"
              className="avatar"
              popoverTarget="account-menu"
              aria-label="Account menu"
            >
              {initialsOf(profile.data.name)}
            </button>
            <div
              id="account-menu"
              className="menu"
              popover="auto"
              onClick={(event) => {
                if ((event.target as Element).closest('a'))
                  event.currentTarget.hidePopover();
              }}
            >
              <p>
                {profile.data.name}
                <span>{profile.data.email}</span>
              </p>
              {workspaceId && (
                <>
                  {features?.enquiryAssistant && (
                    <Link
                      to="/workspaces/$workspaceId/business"
                      params={{ workspaceId }}
                    >
                      Your business
                    </Link>
                  )}
                  {features?.callTimes && (
                    <Link
                      to="/workspaces/$workspaceId/calls"
                      params={{ workspaceId }}
                    >
                      Calls
                    </Link>
                  )}
                  <Link
                    to="/workspaces/$workspaceId/team"
                    params={{ workspaceId }}
                  >
                    Team
                  </Link>
                  <Link
                    to="/workspaces/$workspaceId/billing"
                    params={{ workspaceId }}
                  >
                    Plan and billing
                    {billing && <span>{billing.plan}</span>}
                  </Link>
                </>
              )}
              <Link to="/app">Switch workspace</Link>
              {sky && (
                <button type="button" onClick={skyChoice.turn}>
                  Sky <span>{choice}</span>
                </button>
              )}
              <button
                type="button"
                disabled={logout.isPending}
                onClick={() => logout.mutate()}
              >
                {logout.isPending ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
          </>
        )}
      </header>
      <main id="main" inert={logout.isPending} ref={main}>
        {profile.data ? (
          <AccountContext.Provider value={profile.data}>
            {profile.isError && (
              <p
                role="alert"
                className="request-error account-home"
                style={{ marginBottom: 0 }}
              >
                We couldn’t refresh your session. Local edits are preserved;
                saving still requires a valid session.
              </p>
            )}
            <SignOutGuardContext.Provider value={signOutGuard}>
              <Outlet key={profile.data.id} />
            </SignOutGuardContext.Provider>
          </AccountContext.Provider>
        ) : profile.isPending ? (
          <div className="account-home">
            <p role="status" className="late">
              Loading your account…
            </p>
          </div>
        ) : profile.isError ? (
          <div className="account-home">
            <h1>Your account is a moment away.</h1>
            <p role="alert">We couldn’t load your account.</p>
            <button
              className="button primary"
              onClick={() => void profile.refetch()}
            >
              Try again
            </button>
          </div>
        ) : (
          <div className="account-home">
            <p role="status">Taking you to sign in…</p>
            <Link to="/login" search={returnTo}>
              Sign in
            </Link>
          </div>
        )}
        {logout.isError && (
          <p role="alert" className="request-error account-home">
            {logout.error.message}
          </p>
        )}
      </main>
    </div>
  );
}
