import type { ReactNode } from 'react';
export const contact = 'trainwithchirag@gmail.com';
// Plain links: these pages are served without the app (info/pages.tsx).
export function PublicLinks({ newTab = false }: { newTab?: boolean }) {
  return (
    <nav className="public-links" aria-label="Help and privacy">
      {(
        [
          ['/support', 'Support'],
          ['/privacy', 'Privacy'],
          ['/terms', 'Terms'],
          ['/refunds', 'Refunds'],
          ['/report-abuse', 'Report abuse'],
        ] as const
      ).map(([to, label]) => (
        <a
          key={to}
          href={to}
          target={newTab ? '_blank' : undefined}
          rel={newTab ? 'noopener noreferrer' : undefined}
          aria-label={newTab ? `${label} (opens in a new tab)` : undefined}
        >
          {label}
          {newTab && <span aria-hidden="true"> ↗</span>}
        </a>
      ))}
    </nav>
  );
}
export function PublicInfo({
  title,
  intro,
  contactFirst = false,
  children,
}: {
  title: string;
  intro: string;
  /** On Support, how to reach Snapform comes before the reading. */
  contactFirst?: boolean;
  children: ReactNode;
}) {
  const talk = (
    <aside className="info-contact">
      <h2>Talk to Snapform</h2>
      <a href={`mailto:${contact}`}>{contact}</a>
      <p>
        Include a public form link or response reference when relevant. Keep
        passwords and private answers out of email.
      </p>
    </aside>
  );
  return (
    <div className="info-shell">
      <header className="intake-header">
        <a href="/" className="wordmark" aria-label="Snapform home">
          snapform
          <span className="wordmark-caret" aria-hidden="true" />
        </a>
        <a href="/login" className="header-link">
          Sign in
        </a>
      </header>
      <main id="main" className="info-main">
        <h1>{title}</h1>
        <p className="info-intro">{intro}</p>
        {contactFirst && talk}
        <div className="info-content">{children}</div>
        {!contactFirst && talk}
      </main>
      <footer className="info-footer">
        <a href="/">← Back to Snapform</a>
        <PublicLinks />
      </footer>
    </div>
  );
}
