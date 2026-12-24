import { createFileRoute } from '@tanstack/react-router';
import { ClientCall } from '../features/calls/ClientCall';
// The link's secret lives only in this page's URL fragment.
export const Route = createFileRoute('/call')({
  head: () => ({
    meta: [
      { name: 'robots', content: 'noindex, nofollow' },
      { name: 'referrer', content: 'no-referrer' },
      { title: 'Your call · Snapform' },
    ],
  }),
  component: ClientCall,
});
