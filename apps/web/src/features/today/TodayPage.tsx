import { Link, Navigate } from '@tanstack/react-router';
import type { WaitingEnquiry } from '@snapform/contracts/enquiries';
import { can } from '@snapform/contracts/workspace';
import { useAccountUser } from '../auth/AccountLayout';
import { replyChoices } from './brief';
import { EnquiryCard } from './EnquiryCard';
import { TodayLists } from './TodayLists';
import { TodayNotice } from './TodayNotice';
import { WorkspaceNav } from './WorkspaceNav';
import { headline } from './today';
import type { Act } from './today';
import { useReplyDrafts } from './use-reply-drafts';
import { useToday } from './use-today';
import './today.css';
export function TodayPage({ workspaceId }: { workspaceId: string }) {
  const user = useAccountUser(),
    page = useToday(user.id, workspaceId),
    drafts = useReplyDrafts(user.id, workspaceId);
  const { query, today, person, notice, title } = page;
  const refresh = () => void query.refetch();
  if (query.isPending || query.isLoadingError)
    return (
      <div className="workspace-home today">
        <WorkspaceNav workspaceId={workspaceId} />
        {query.isPending ? (
          <div className="today-loading" role="status">
            <span className="visually-hidden">Loading your enquiries…</span>
          </div>
        ) : (
          <div className="workspace-empty">
            <h1>Your enquiries didn’t load.</h1>
            <p role="alert">{query.error.message}</p>
            <button className="button primary" onClick={refresh}>
              Try again
            </button>
          </div>
        )}
      </div>
    );
  if (!today) return null;
  if (!today.started)
    return (
      <Navigate
        to="/workspaces/$workspaceId"
        params={{ workspaceId }}
        replace
      />
    );
  const canAnswer = can(today.role, 'enquiries.answer'),
    // Nothing to offer until the owner has said when they can talk.
    offers = today.calls?.ready === true;
  const replyOf = (item: WaitingEnquiry) =>
    replyChoices(item, drafts.draft(item.id), user.name);
  function send(item: WaitingEnquiry, animate: boolean) {
    const { email } = item;
    if (!email) return;
    const { body, offerCall } = replyOf(item),
      draft = drafts.keep(item.id, body, offers && offerCall);
    page.reply({ ...item, email }, draft, animate, () =>
      drafts.forget(item.id, draft.id),
    );
  }
  function undo(act: Act, animate: boolean) {
    page.undo(act, animate, () => drafts.forget(act.item.id));
    if (act.to === 'done' && act.reply)
      drafts.reopen(act.item.id, act.reply.body, act.reply.offerCall);
  }
  return (
    <div
      className="workspace-home today"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        if (
          event.target instanceof Element &&
          event.target.closest('input, textarea, select')
        )
          return;
        if (event.key === 'j') page.step(1);
        else if (event.key === 'k') page.step(-1);
        else if (event.key === 'z' && notice?.undo) undo(notice.undo, false);
      }}
    >
      <WorkspaceNav workspaceId={workspaceId} />
      <header className="today-top">
        <h1 ref={title} tabIndex={-1}>
          {headline(today.waitingCount)}
        </h1>
        {today.waitingCount === 0 && (
          <p>New enquiries appear here as they arrive.</p>
        )}
        {query.isRefetchError && (
          <p role="alert">
            This may be out of date.{' '}
            <button type="button" className="text-button" onClick={refresh}>
              Refresh
            </button>
          </p>
        )}
      </header>
      <div className="today-layout">
        {person ? (
          <EnquiryCard
            key={person.id}
            person={person}
            workspaceId={workspaceId}
            heading={page.heading}
            canAnswer={canAnswer}
            replyTo={user.email}
            reading={page.reading}
            reply={replyOf(person)}
            calls={
              offers
                ? 'ready'
                : today.calls && today.role === 'owner'
                  ? 'unset'
                  : 'off'
            }
            onWrite={(body, offerCall) =>
              drafts.write(person.id, body, offerCall)
            }
            onChoose={(body, offerCall) =>
              drafts.choose(person.id, body, offerCall)
            }
            onSend={(animate) => send(person, animate)}
            onLater={(animate) => page.later(person, animate)}
            onDone={(animate) => page.done(person, animate)}
          />
        ) : (
          <section
            className="workspace-empty"
            style={{ viewTransitionName: 'enquiry-card' }}
          >
            <h2>Nothing needs you right now.</h2>
            <p>Anything you set aside comes back when it’s due.</p>
            <Link
              className="button secondary"
              to="/workspaces/$workspaceId"
              params={{ workspaceId }}
            >
              Go to your forms
            </Link>
            {today.assistant === 'on' && (
              // Sits on the panel's bottom edge.
              <img
                src="/vicky/resting.svg"
                alt=""
                width="160"
                height="165"
                style={{ display: 'block', margin: '32px auto -48px' }}
              />
            )}
          </section>
        )}
        <TodayLists
          today={today}
          current={person?.id}
          canAnswer={canAnswer}
          onOpen={page.open}
          onPutBack={page.putBack}
          onCancelled={async (gone) => {
            await query.refetch();
            if (gone) title.current?.focus({ preventScroll: true });
          }}
          workspaceId={workspaceId}
        />
      </div>
      <TodayNotice
        notice={notice}
        onDismiss={page.dismiss}
        onUndo={undo}
        onOpen={page.open}
      />
    </div>
  );
}
