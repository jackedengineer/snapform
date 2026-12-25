import { useId, useRef, useState } from 'react';
import { Link, useBlocker } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Business } from '@snapform/contracts/business';
import { supportedCurrencyCodes } from '@snapform/contracts/currency';
import { useAccountUser } from '../auth/AccountLayout';
import { WorkspaceNav } from '../today/WorkspaceNav';
import { businessKey, fetchBusiness, saveBusiness } from './api';
import { limitOf, problemWith, toProfile, valuesOf } from './profile';
import type { Line } from './profile';
const main: [Line, string, string][] = [
  ['offer', 'What do you do?', 'Websites and booking apps for local shops'],
  [
    'fit',
    'What suits you, and what doesn’t?',
    'Best with small teams. We don’t do games or logo-only jobs',
  ],
  ['budgets', 'Usual budgets', '₹1 to 5 lakh. Nothing under ₹50,000'],
  ['nextStep', 'What happens next, usually?', 'A 20-minute call, then a quote'],
  ['tone', 'How do you like to sound?', 'Warm and short, no jargon'],
];
const more: [Line, string, string][] = [
  ['location', 'Where you are', 'Pune, and online'],
  ['currency', 'Currency', ''],
  ['timelines', 'Usual timelines', 'Six to ten weeks. Booked until March'],
  [
    'mustKnow',
    'What you must know before quoting',
    'Who writes the text, and who signs it off',
  ],
];
const tall: readonly Line[] = ['offer', 'fit', 'mustKnow'];
export function BusinessPage({ workspaceId }: { workspaceId: string }) {
  const user = useAccountUser();
  const query = useQuery({
    queryKey: businessKey(user.id, workspaceId),
    queryFn: ({ signal }) => fetchBusiness(workspaceId, signal),
    // A refresh must not replace words being typed.
    refetchOnWindowFocus: false,
  });
  return (
    <div className="workspace-home">
      <WorkspaceNav workspaceId={workspaceId} />
      <div style={{ maxWidth: '44rem' }}>
        <h1>Your business</h1>
        <p className="intro-copy" style={{ marginBottom: 24 }}>
          Vicky, Snapform’s AI assistant, can read each new enquiry, sum it up
          and write a reply for you to check and send. What you write here tells
          Vicky who suits you and how you sound.
        </p>
        {query.data ? (
          <BusinessForm workspaceId={workspaceId} business={query.data} />
        ) : query.isError ? (
          <div className="workspace-empty">
            <p role="alert">{query.error.message}</p>
            <button
              className="button primary"
              onClick={() => void query.refetch()}
            >
              Try again
            </button>
          </div>
        ) : (
          <p role="status">Loading your business…</p>
        )}
      </div>
    </div>
  );
}
function BusinessForm({
  workspaceId,
  business,
}: {
  workspaceId: string;
  business: Business;
}) {
  const id = useId(),
    user = useAccountUser(),
    cache = useQueryClient(),
    offer = useRef<HTMLTextAreaElement>(null);
  const { canEdit, readsEnquiries: on, profile } = business,
    saved = valuesOf(profile);
  const [values, setValues] = useState(saved),
    [problem, setProblem] = useState<string | null>(null);
  // Shown beside the one line that is needed; anything else is by the button.
  const missing = !!problem && !values.offer?.trim();
  const changed = [...main, ...more].some(
    ([line]) => (values[line] ?? '') !== saved[line],
  );
  useBlocker({
    shouldBlockFn: () =>
      changed && !window.confirm('Leave without saving your changes?'),
    enableBeforeUnload: () => changed,
  });
  const save = useMutation({
    mutationFn: (readsEnquiries: boolean) =>
      saveBusiness(workspaceId, {
        readsEnquiries,
        profile: toProfile(values, profile),
      }),
    onSuccess: (next) => {
      cache.setQueryData(businessKey(user.id, workspaceId), next);
      setValues(valuesOf(next.profile));
      // What was prepared before no longer matches this page.
      cache.removeQueries({ queryKey: ['brief', user.id, workspaceId] });
      void cache.invalidateQueries({
        queryKey: ['today', user.id, workspaceId],
      });
    },
  });
  function submit(readsEnquiries: boolean) {
    if (save.isPending) return;
    const wrong = problemWith(toProfile(values, profile), readsEnquiries);
    setProblem(wrong);
    save.reset();
    if (!wrong) save.mutate(readsEnquiries);
    else if (!values.offer?.trim()) offer.current?.focus();
  }
  const field = ([line, label, example]: [Line, string, string]) => {
    const shared = {
      id: `${id}-${line}`,
      value: values[line] ?? '',
      onChange: (event: { target: { value: string } }) => {
        setProblem(null);
        setValues((now) => ({ ...now, [line]: event.target.value }));
      },
    };
    const text = {
      ...shared,
      dir: 'auto',
      maxLength: limitOf(line),
      'aria-describedby': `${id}-${line}-help`,
    };
    return (
      <div className="field" key={line}>
        <label htmlFor={shared.id}>{label}</label>
        {line === 'currency' ? (
          <select {...shared}>
            <option value="">Not set</option>
            {supportedCurrencyCodes.map((code) => (
              <option key={code}>{code}</option>
            ))}
          </select>
        ) : tall.includes(line) ? (
          <textarea
            {...text}
            rows={2}
            style={{ minHeight: 72 }}
            ref={line === 'offer' ? offer : undefined}
            aria-invalid={line === 'offer' && missing}
          />
        ) : (
          <input {...text} />
        )}
        {line === 'offer' && missing && (
          <p role="alert" className="field-error">
            {problem}
          </p>
        )}
        {example && (
          <p className="field-help" id={`${id}-${line}-help`}>
            Example: {example}
          </p>
        )}
      </div>
    );
  };
  return (
    <form
      className="workspace-create"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit(true);
      }}
    >
      {!canEdit && (
        <p style={{ marginTop: 0 }}>
          Only the workspace’s owner can change this page.
        </p>
      )}
      <fieldset disabled={!canEdit}>
        {main.map(field)}
        <details>
          <summary className="text-button">More details (optional)</summary>
          {more.map(field)}
        </details>
      </fieldset>
      <p className="panel-description">
        {on
          ? 'Vicky reads new enquiries as they arrive. While this is on, we'
          : 'Vicky isn’t reading your enquiries. If you turn this on, we'}{' '}
        send each enquiry’s questions and answers, and what you write here, to
        Anthropic. Vicky runs on its AI model, Claude. Uploaded files and
        answers to email questions are not sent. Nothing goes to a client until
        you send it. <a href="/privacy">Privacy</a>
      </p>
      {canEdit && (
        <>
          <p role="alert" className="field-error">
            {missing ? null : (problem ?? save.error?.message)}
          </p>
          <div className="workspace-actions">
            <button
              className="button primary compact-button"
              aria-disabled={save.isPending}
            >
              {on ? 'Save changes' : 'Save and turn on'}
            </button>
            <button
              type="button"
              className="text-button"
              aria-disabled={save.isPending}
              onClick={() => submit(false)}
            >
              {on ? 'Save and turn off' : 'Save only'}
            </button>
          </div>
          <p role="status">
            {save.isPending
              ? 'Saving…'
              : save.isSuccess &&
                !changed && (
                  <>
                    Saved.{' '}
                    {on && (
                      <Link
                        to="/workspaces/$workspaceId/today"
                        params={{ workspaceId }}
                      >
                        See today’s enquiries
                      </Link>
                    )}
                  </>
                )}
          </p>
        </>
      )}
    </form>
  );
}
