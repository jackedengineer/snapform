import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Draft } from './brief';
type Drafts = Readonly<Record<string, Draft>>;
const blank = (): Draft => ({ id: crypto.randomUUID(), body: '' });
// Unsent words live in the signed-in session's memory: they survive moving
// between people and pages, and sign-out clears them with everything else.
export function useReplyDrafts(userId: string, workspaceId: string) {
  const cache = useQueryClient(),
    key = ['reply-drafts', userId, workspaceId];
  const [drafts, setDrafts] = useState<Drafts>(
    () => cache.getQueryData<Drafts>(key) ?? {},
  );
  const latest = useRef(drafts);
  function change(id: string, next: Draft | null) {
    const all: Record<string, Draft> = { ...latest.current };
    if (next) all[id] = next;
    else delete all[id];
    latest.current = all;
    cache.setQueryDefaults(key, { gcTime: Infinity });
    cache.setQueryData(key, latest.current);
    setDrafts(latest.current);
  }
  const unsent = Object.values(drafts).some(({ own }) => own?.trim());
  useEffect(() => {
    if (!unsent) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsent]);
  return {
    draft: (id: string): Draft | undefined => drafts[id],
    // Every reply has its identity before it is sent, so a repeat is harmless.
    keep(id: string, body: string, offerCall: boolean): Draft {
      const draft = {
        ...(latest.current[id] ?? { ...blank(), body, own: body }),
        offerCall,
      };
      change(id, draft);
      return draft;
    },
    write: (id: string, body: string, offerCall: boolean) =>
      change(id, {
        ...(latest.current[id] ?? blank()),
        body,
        own: body,
        offerCall,
      }),
    // A ready reply goes in the box without losing the words already there.
    choose: (id: string, body: string, offerCall: boolean) =>
      change(id, { ...(latest.current[id] ?? blank()), body, offerCall }),
    // A withdrawn reply keeps its words and needs a new identity to be sent.
    reopen: (id: string, body: string, offerCall = false) =>
      change(id, { ...blank(), body, own: body, offerCall }),
    // Only the reply that went: an undo may already have reopened the words.
    forget(id: string, sent?: string) {
      if (!sent || latest.current[id]?.id === sent) change(id, null);
    },
  };
}
