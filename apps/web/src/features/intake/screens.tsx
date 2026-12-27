import { useEffect, useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { nextStepLink } from '@snapform/contracts/form';
import type { EndingButton } from '@snapform/contracts/form';
import { resizeMessage } from './embed';
import { paintFormColours } from './form-colours';
import { responseReference } from './reference';
import type { ReviewRow, ReviewSection } from './summary';
import type { ProgressState } from './progress';
// Screens move keyboard and screen-reader focus to this element.
export const focusTarget = 'intake-heading';
const newTab = (
  <>
    <span aria-hidden="true"> ↗</span>
    <span className="visually-hidden"> (opens in a new tab)</span>
  </>
);
export function RespondentFrame({
  business,
  title,
  card = false,
  embed = false,
  badge = true,
  preview = false,
  accent,
  children,
}: {
  business?: string;
  title?: string;
  /** The form's brand colour; Snapform's blue without one. */
  accent?: string;
  card?: boolean;
  embed?: boolean;
  /** False only when the workspace plan removes "Powered by Snapform". */
  badge?: boolean;
  /** Shown over the editor, which already has the page's main landmark. */
  preview?: boolean;
  children?: ReactNode;
}) {
  const Main = preview ? 'div' : 'main';
  const shell = useRef<HTMLDivElement>(null);
  // Before paint, so a form never shows a frame in the wrong colour.
  useLayoutEffect(() => {
    if (shell.current) paintFormColours(shell.current.style, accent);
  }, [accent]);
  useEffect(() => {
    const element = shell.current;
    if (!embed || !element || window.parent === window) return;
    const observer = new ResizeObserver(() =>
      window.parent.postMessage(
        resizeMessage(element.getBoundingClientRect().height),
        '*',
      ),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [embed]);
  return (
    <div
      ref={shell}
      className={'intake-shell' + (embed ? ' intake-embed' : '')}
    >
      {/* A logo can join the business name once forms carry one. */}
      {(business || title) && (
        <header className="intake-bar">
          {business && <p className="intake-business">{business}</p>}
          {title && <h1>{title}</h1>}
        </header>
      )}
      <Main
        id={preview ? undefined : 'main'}
        className={'intake-main' + (card ? ' intake-card' : '')}
      >
        {children}
      </Main>
      <footer className="intake-footer">
        <nav aria-label="Help and privacy">
          <a href="/privacy" target="_blank" rel="noopener">
            Privacy{newTab}
          </a>
          <a href="/report-abuse" target="_blank" rel="noopener">
            Report abuse{newTab}
          </a>
        </nav>
        {badge && (
          <a href="/" target="_blank" rel="noopener">
            Powered by Snapform{newTab}
          </a>
        )}
      </footer>
    </div>
  );
}
// A Free workspace's form opened with ?embed=1. The host page keeps its frame
// (the CSP is unchanged); respondents answer on Snapform in a new tab instead.
export function EmbedUnavailable({ publicId }: { publicId: string }) {
  return (
    <section className="intake-unavailable">
      <h1 id={focusTarget} tabIndex={-1}>
        Embedding is available on Snapform Pro
      </h1>
      <p className="intake-description">
        <a href={`/f/${publicId}`} target="_blank" rel="noopener">
          Open the form
          <span className="visually-hidden"> (opens in a new tab)</span>
        </a>{' '}
        to answer it.
      </p>
    </section>
  );
}
// The form or a saved response did not load after the quiet retries.
export function LoadFailed({
  message,
  business,
  onRetry,
}: {
  message: string;
  business?: string;
  onRetry: () => void;
}) {
  const contact = business || 'whoever sent you the link';
  return (
    <section className="intake-unavailable">
      <h1 id={focusTarget} tabIndex={-1}>
        We couldn’t open this form
      </h1>
      <p role="alert" className="intake-description">
        {message}
      </p>
      <div className="intake-start">
        <button type="button" className="button primary" onClick={onRetry}>
          Try again
        </button>
      </div>
      <p className="intake-privacy-lead">
        If it keeps happening, tell {contact}
        {/[.!?]$/.test(contact) ? '' : '.'}
      </p>
    </section>
  );
}
export function Unavailable({ closed }: { closed: boolean }) {
  return (
    <section className="intake-unavailable">
      <h1 id={focusTarget} tabIndex={-1}>
        {closed
          ? 'This form isn’t accepting responses right now'
          : 'This form isn’t available'}
      </h1>
      <p className="intake-description">
        {closed ? '' : 'It may have been closed. '}If you need to reach the
        business, contact whoever sent you the link.
      </p>
    </section>
  );
}
function Privacy({
  children,
  onClear,
}: {
  children: ReactNode;
  /** A preview saves nothing, so it has nothing to clear. */
  onClear?: () => void;
}) {
  return (
    <details className="intake-privacy">
      <summary>Saving and privacy</summary>
      <p>{children}</p>
      {onClear && (
        <button type="button" className="intake-text-button" onClick={onClear}>
          Clear saved answers
        </button>
      )}
    </details>
  );
}
export function Welcome({
  title,
  description,
  business,
  check,
  busy,
  onStart,
  onRetryCheck,
  onClear,
  children,
}: {
  title: string;
  description: string;
  business?: string;
  check: 'checking' | 'ready' | 'failed';
  busy: boolean;
  onStart: () => void;
  onRetryCheck: () => void;
  onClear?: () => void;
  children?: ReactNode;
}) {
  return (
    <section className="intake-welcome">
      <h1 id={focusTarget} tabIndex={-1}>
        {title}
      </h1>
      {description && <p className="intake-description">{description}</p>}
      <p className="intake-privacy-lead">
        {business
          ? // A name such as "Studio North Inc." already ends the sentence.
            `Your answers go to ${business}${/[.!?]$/.test(business) ? '' : '.'}`
          : 'Your answers go to the business that shared this form.'}
      </p>
      {children}
      <div className="intake-start">
        <button
          type="button"
          className="button primary"
          disabled={check !== 'ready' || busy}
          aria-describedby="intake-check"
          onClick={onStart}
        >
          {busy ? 'Opening…' : 'Start'}
        </button>
        <p id="intake-check" role="status" className="intake-check-status">
          {check === 'checking' && !busy ? 'Checking your browser…' : ''}
        </p>
      </div>
      {check === 'failed' && (
        <div role="alert" className="intake-notice">
          <p>
            We couldn’t check your browser. Check your connection, then try
            again.
          </p>
          <button
            type="button"
            className="intake-text-button"
            onClick={onRetryCheck}
          >
            Try again
          </button>
        </div>
      )}
      <Privacy onClear={onClear}>
        Progress is saved as you go and can be recovered in this browser for up
        to seven days. Avoid shared devices for private information.
      </Privacy>
    </section>
  );
}
export function Receipt({
  sessionId,
  ending,
  onAnother,
  onClear,
}: {
  sessionId: string;
  ending?: { title: string; description: string; button?: EndingButton };
  onAnother: () => void;
  onClear?: () => void;
}) {
  // The owner's link is checked again here, where it becomes something a
  // client can press: only the https address the shared rule accepts.
  const next =
    ending?.button && nextStepLink(ending.button.url) === ending.button.url
      ? ending.button
      : undefined;
  return (
    <section className="intake-completion">
      <span className="intake-check" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <path d="M6 12.5l4 4 8-9" pathLength={1} />
        </svg>
      </span>
      <h2 id={focusTarget} tabIndex={-1}>
        {ending?.title || 'Thank you'}
      </h2>
      <p className="intake-description">
        {ending?.description || 'Your response was sent to the business.'}
      </p>
      {next && (
        <>
          <a
            className="button primary"
            href={next.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            {next.label}
            {newTab}
          </a>
          <p className="intake-next-site">Opens {new URL(next.url).hostname}</p>
        </>
      )}
      <div className="intake-reference">
        <p>Your reference</p>
        <p className="intake-reference-code">{responseReference(sessionId)}</p>
        <p>Keep it if you need to follow up.</p>
      </div>
      <button
        type="button"
        className="button intake-secondary"
        onClick={onAnother}
      >
        Submit another response
      </button>
      <Privacy onClear={onClear}>
        This browser keeps a copy of your answers for a short time. If other
        people use this device, clear it now.
      </Privacy>
    </section>
  );
}
export function Review({
  sections,
  status,
  frozen,
  pendingSubmit,
  sending,
  failure,
  onEdit,
  onBack,
  onSend,
  onRetry,
}: {
  sections: ReviewSection[];
  status: ProgressState['status'] | undefined;
  frozen: boolean;
  pendingSubmit: boolean;
  sending: boolean;
  /** Why the last try at sending didn't get through. */
  failure?: string;
  onEdit: (row: ReviewRow) => void;
  onBack: () => void;
  onSend: () => void;
  onRetry?: () => void;
}) {
  // Send is at the end of a long page, so a failure is told and mended there.
  const failed = pendingSubmit && status === 'offline';
  return (
    <div className="intake-answer-form">
      <h2 id={focusTarget} tabIndex={-1}>
        Review your answers
      </h2>
      <p className="intake-help">
        Check everything, then send. Answers can’t be changed after sending.
      </p>
      {sections.map((section) => (
        <section key={section.pageId} className="intake-summary-section">
          {section.title && <h3>{section.title}</h3>}
          <dl className="intake-summary">
            {section.rows.map((row) => (
              <div key={row.id} className="intake-summary-row">
                <dt>{row.label}</dt>
                <dd className="intake-summary-answer">
                  {row.answer}
                  {row.issue && (
                    <span className="intake-field-error">{row.issue}</span>
                  )}
                </dd>
                {!frozen && (
                  <dd className="intake-summary-edit">
                    <button
                      type="button"
                      id={'edit-' + row.id}
                      className="intake-text-button"
                      onClick={() => onEdit(row)}
                    >
                      Edit<span className="visually-hidden"> {row.label}</span>
                    </button>
                  </dd>
                )}
              </div>
            ))}
          </dl>
        </section>
      ))}
      {failed && failure && (
        <p role="alert" className="intake-field-error">
          {failure}
        </p>
      )}
      <div className="intake-actions intake-review-actions">
        <button
          type="button"
          className="button primary"
          disabled={!failed && (frozen || sending)}
          onClick={failed ? onRetry : onSend}
        >
          {pendingSubmit
            ? status === 'saving'
              ? 'Sending…'
              : failed
                ? 'Try sending again'
                : 'Waiting to confirm'
            : sending
              ? 'Saving your answers…'
              : 'Send response'}
        </button>
        {!frozen && (
          <button
            type="button"
            className="button intake-secondary intake-back"
            onClick={onBack}
          >
            ← Back
          </button>
        )}
      </div>
    </div>
  );
}
