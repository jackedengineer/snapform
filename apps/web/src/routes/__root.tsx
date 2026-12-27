import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  redirect,
  Scripts,
} from '@tanstack/react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { samePolicy } from '../content-security';
import { Stray } from '../info/Stray';
import styles from '../styles.css?url';

// The path this document was served for; read before any in-app navigation.
const servedPath =
  typeof window === 'undefined' ? null : window.location.pathname;

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()(
  {
    // The browser enforces the policy of the page it loaded, not of the page
    // shown, so a page with another policy (billing, public forms) is loaded
    // fresh instead of opened inside this document.
    beforeLoad: ({ location }) => {
      if (servedPath !== null && !samePolicy(servedPath, location.pathname))
        throw redirect({
          href: location.href,
          reloadDocument: true,
          replace: true,
        });
    },
    // A wrong address is served with its own title and no description, so a
    // link preview of it doesn't borrow another page's. The router marks the
    // route that shows the not-found page with _notFound.
    head: ({ match }) => ({
      meta: [
        { charSet: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        ...(match._notFound
          ? [{ title: 'Page not found · Snapform' }]
          : [
              { title: 'Your next project · Snapform' },
              {
                name: 'description',
                content:
                  'A clear start for your next project. Build and review a project brief.',
              },
            ]),
      ],
      links: [
        { rel: 'stylesheet', href: styles },
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
      ],
    }),
    component: Root,
    shellComponent: Document,
    notFoundComponent: () => <Stray />,
    errorComponent: () => <Stray broke />,
  },
);
function Root() {
  const { queryClient } = Route.useRouteContext();
  return (
    <QueryClientProvider client={queryClient}>
      <Outlet />
    </QueryClientProvider>
  );
}
function Document({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
