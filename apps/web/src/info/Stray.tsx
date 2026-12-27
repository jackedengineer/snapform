import { useEffect } from 'react';
import { PublicInfo } from './PublicInfo';
/** A wrong address, or a page that broke: the site's own frame and a way on. */
export function Stray({ broke = false }: { broke?: boolean }) {
  useEffect(() => {
    document.title = `${broke ? 'Something went wrong' : 'Page not found'} · Snapform`;
  }, [broke]);
  return (
    <PublicInfo
      title={
        broke
          ? 'Something interrupted this page.'
          : 'We couldn’t find that page.'
      }
      intro={
        broke
          ? 'Reload to try again, then check your saved work before continuing.'
          : 'The address may be mistyped, or the page may have moved.'
      }
      talk="none"
    >
      <a className="button primary compact-button" href="/">
        {broke ? 'Start again' : 'Back to Snapform'}
      </a>
    </PublicInfo>
  );
}
