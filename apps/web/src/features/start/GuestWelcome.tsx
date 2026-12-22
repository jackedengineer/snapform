import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { fetchWorkspaces } from '../workspaces/api';
import { addGuestDraft, forgetGuestDraft } from './add-guest-draft';
import {
  addsWithoutAsking,
  guestDraftKey,
  readGuestDraft,
  type GuestDraft,
} from './guest-draft';
import './start.css';

// Straight after confirming their email, a new owner's waiting form is added
// for them and opened, ready to publish. Anyone with nothing waiting, or
// with a workspace to choose, goes to their workspaces instead.
export function GuestWelcome() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<GuestDraft | null>(null);
  const add = useMutation({
    mutationFn: async (value: GuestDraft) => {
      const workspaces = await fetchWorkspaces();
      return addsWithoutAsking(value, workspaces)
        ? addGuestDraft(value, workspaces)
        : null;
    },
    onSuccess: async (added) => {
      if (!added) return navigate({ to: '/app', replace: true });
      forgetGuestDraft();
      await queryClient.invalidateQueries();
      await navigate({
        to: '/workspaces/$workspaceId/forms/$formId',
        params: added,
        replace: true,
      });
    },
  });
  const { mutate } = add;
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    let value: GuestDraft | null;
    try {
      value = readGuestDraft(localStorage.getItem(guestDraftKey), Date.now());
    } catch {
      value = null;
    }
    if (!value) {
      void navigate({ to: '/app', replace: true });
      return;
    }
    setDraft(value);
    mutate(value);
  }, [mutate, navigate]);
  if (!draft) return null;
  const title = draft.definition.title.trim() || 'Your form';
  return add.isError ? (
    <section className="guest-import" aria-labelledby="guest-welcome-title">
      <div>
        <h2 id="guest-welcome-title">Finish publishing “{title}”</h2>
        <p role="alert" className="request-error">
          We couldn’t add your form. It’s still saved on this device.
        </p>
      </div>
      <div className="guest-import-actions">
        <button
          type="button"
          className="button primary compact-button"
          onClick={() => add.mutate(draft)}
        >
          Try again
        </button>
        <Link className="text-button" to="/app">
          Go to your workspaces
        </Link>
      </div>
    </section>
  ) : (
    <section
      className="guest-import guest-welcome"
      aria-labelledby="guest-welcome-title"
    >
      <div>
        <h2 id="guest-welcome-title">Opening “{title}”</h2>
        <p role="status">
          Your email is confirmed. Your form opens in a moment, ready to
          publish.
        </p>
      </div>
    </section>
  );
}
