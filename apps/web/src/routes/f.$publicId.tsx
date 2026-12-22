import { createFileRoute } from '@tanstack/react-router';
import { getGlobalStartContext } from '@tanstack/react-start';
import { Collector } from '../features/intake/Collector';
import { readCollectorSearch } from '../features/intake/navigation';
import { RespondentFrame, Unavailable } from '../features/intake/screens';
import { responseTitle, unavailableTitle } from '../features/intake/titles';
import type { FormPage } from '../features/intake/served-form';
const publicIdPattern =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export const Route = createFileRoute('/f/$publicId')({
  validateSearch: readCollectorSearch,
  // The server reads the form before it sends this page (server.ts), so link
  // previews can name it and it opens without asking again. The browser has
  // nothing to add, so what the page arrived with is kept while it stays open.
  loader: (): FormPage | undefined => {
    const context: unknown = getGlobalStartContext();
    return typeof context === 'object' &&
      context !== null &&
      'formPage' in context
      ? (context.formPage as FormPage | undefined)
      : undefined;
  },
  staleTime: Infinity,
  head: ({ params, loaderData }) => ({
    meta: loaderData?.meta ?? [
      {
        title: publicIdPattern.test(params.publicId)
          ? responseTitle
          : unavailableTitle,
      },
      { name: 'robots', content: 'noindex, nofollow' },
    ],
  }),
  component: PublicForm,
});
function PublicForm() {
  const { publicId } = Route.useParams();
  const search = Route.useSearch();
  const page = Route.useLoaderData();
  const navigate = Route.useNavigate();
  if (!publicIdPattern.test(publicId))
    return (
      <RespondentFrame embed={search.embed === 1}>
        <Unavailable closed={false} />
      </RespondentFrame>
    );
  return (
    <Collector
      key={publicId}
      publicId={publicId.toLowerCase()}
      served={page?.form}
      search={search}
      onNavigate={(next, replace = false) =>
        // The collector moves focus and scroll itself after each step, and
        // an embedded form stays embedded.
        void navigate({
          search: search.embed ? { ...next, embed: search.embed } : next,
          replace,
          resetScroll: false,
        })
      }
    />
  );
}
