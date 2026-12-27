import { Link, Navigate } from '@tanstack/react-router';
import type { WaitingEnquiry } from '@snapform/contracts/enquiries';
import { plans } from '@snapform/contracts/plans';
import { can } from '@snapform/contracts/workspace';
import { useAccountUser } from '../auth/AccountLayout';
import { replyChoices } from './brief';
import { Vicky } from './EnquiryBrief';
import { EnquiryCard } from './EnquiryCard';
import { TodayMore, Waiting } from './TodayLists';
import { TodayNotice } from './TodayNotice';
import type { Act } from './today';
import { useReplyDrafts } from './use-reply-drafts';
import { useToday } from './use-today';
import './today.css';
export function TodayPage({
  workspaceId,
  person: wanted,
}: {
  workspaceId: string;
  /** Someone to start with, from a link on the answers page. */
  person?: string;
}) {
  const user = useAccountUser(),
    page = useToday(user.id, workspaceId, wanted),
    drafts = useReplyDrafts(user.id, workspaceId);
  const { query, today, person, notice, heading } = page;
  const refresh = () => void query.refetch();
  if (query.isPending || query.isLoadingError)
    return (
      <div className="today">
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
  const others = today.waiting.filter(({ id }) => id !== person?.id);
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
      // A new element, so the page fades in when the enquiries arrive.
      key="ready"
      className="today"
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
      {person ? (
        <EnquiryCard
          key={person.id}
          person={person}
          workspaceId={workspaceId}
          heading={heading}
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
        <header className="today-say today-clear">
          <h1 ref={heading} tabIndex={-1}>
            Everyone has an answer.
          </h1>
          <p>
            {today.later.length
              ? 'Anyone you set aside comes back when they’re due.'
              : 'New enquiries appear here as they arrive.'}
          </p>
          {today.assistant === 'on' && <Vicky mood="resting" />}
        </header>
      )}
      <Waiting others={others} onOpen={page.open} />
      {query.isRefetchError && (
        <p className="today-aside" role="alert">
          This may be out of date.{' '}
          <button type="button" className="text-button" onClick={refresh}>
            Refresh
          </button>
        </p>
      )}
      {page.limit && (
        <p className="today-aside">
          Vicky has read {plans.free.monthlyBriefs} enquiries this month. On
          Pro, Vicky reads every one.
          {today.role === 'owner' && (
            <>
              {' '}
              <Link
                to="/workspaces/$workspaceId/billing"
                params={{ workspaceId }}
              >
                See Pro
              </Link>
            </>
          )}
        </p>
      )}
      {today.assistant === 'available' && today.role === 'owner' && (
        <p className="today-aside">
          Vicky, Snapform’s AI assistant, can have a reply ready for each
          enquiry.{' '}
          <Link to="/workspaces/$workspaceId/business" params={{ workspaceId }}>
            Set it up
          </Link>
        </p>
      )}
      <TodayMore
        today={today}
        others={others.slice(2)}
        canAnswer={canAnswer}
        onOpen={page.open}
        onPutBack={page.putBack}
        onCancelled={async (gone) => {
          await query.refetch();
          if (gone) heading.current?.focus({ preventScroll: true });
        }}
        workspaceId={workspaceId}
      />
      <TodayNotice
        notice={notice}
        onDismiss={page.dismiss}
        onUndo={undo}
        onOpen={page.open}
      />
    </div>
  );
}
