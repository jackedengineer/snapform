import { useEffect, useState } from 'react';
import { invitationTokenFromFragment } from '@snapform/contracts/invitation-token';
/** The secret in this page's fragment: undefined until read, null when wrong. */
export function useLinkToken() {
  const [token, setToken] = useState<string | null>();
  useEffect(() => {
    const read = () =>
      setToken(invitationTokenFromFragment(window.location.hash));
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  return token;
}
