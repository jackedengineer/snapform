import { useEffect } from 'react';
import { UNDO_SECONDS } from '@snapform/contracts/enquiries';
import type { Act } from './today';
import type { Notice } from './use-today';
// Always in the page, so a screen reader hears the words when they change.
export function TodayNotice({
  notice,
  onDismiss,
  onUndo,
  onOpen,
}: {
  notice: Notice | null;
  onDismiss: (key: number) => void;
  onUndo: (act: Act, animate: boolean) => void;
  onOpen: (id: string, animate: boolean) => void;
}) {
  const key = notice?.key,
    undo = notice?.undo;
  useEffect(() => {
    if (!key || !undo) return;
    const timer = setTimeout(() => onDismiss(key), UNDO_SECONDS * 1000);
    return () => clearTimeout(timer);
    // One timer per notice; the callback only reads the key it was given.
  }, [key]);
  return (
    <div className="today-notice" role="status">
      {notice && (
        <div key={key} className="today-toast">
          <span>{notice.text}</span>
          {undo ? (
            <button
              type="button"
              onClick={(event) => onUndo(undo, event.detail > 0)}
            >
              Undo
            </button>
          ) : (
            <button
              type="button"
              onClick={(event) => {
                onDismiss(notice.key);
                if (notice.open) onOpen(notice.open, event.detail > 0);
              }}
            >
              {notice.open ? 'Show' : 'OK'}
            </button>
          )}
          {undo && <i aria-hidden="true" />}
        </div>
      )}
    </div>
  );
}
