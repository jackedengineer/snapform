import { useId, useRef, useState } from 'react';
import { Link, useBlocker } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CALL_LENGTHS, CALL_NOTICE } from '@snapform/contracts/calls';
import type { CallHoursInput, CallSettings } from '@snapform/contracts/calls';
import { useAccountUser } from '../auth/AccountLayout';
import { WorkspaceNav } from '../today/WorkspaceNav';
import { fetchCallSettings, saveCallHours } from './api';
import {
  clockTimes,
  deviceZone,
  firstHours,
  problemWith,
  zones,
} from './hours';
import './calls.css';
const names = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];
export function CallHours({ workspaceId }: { workspaceId: string }) {
  const user = useAccountUser(),
    key = ['call-hours', user.id, workspaceId];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => fetchCallSettings(workspaceId, signal),
    // A refresh must not replace what is being changed.
    refetchOnWindowFocus: false,
  });
  return (
    <div className="workspace-home">
      <WorkspaceNav workspaceId={workspaceId} />
      <div style={{ maxWidth: '44rem' }}>
        <h1>Calls</h1>
        <p className="intro-copy" style={{ marginBottom: 24 }}>
          Say when you can talk. Then tick “Let them pick a time” on a reply,
          and the client books a time that suits you both.
        </p>
        {query.data ? (
          <HoursForm
            workspaceId={workspaceId}
            settings={query.data}
            cacheKey={key}
          />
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
          <p role="status">Loading your call hours…</p>
        )}
      </div>
    </div>
  );
}
const inputOf = ({ hours }: CallSettings): CallHoursInput => {
  if (!hours) return firstHours(deviceZone());
  const { timeZone, days, minutes, noticeHours, place } = hours;
  return { timeZone, days, minutes, noticeHours, place };
};
function HoursForm({
  workspaceId,
  settings,
  cacheKey,
}: {
  workspaceId: string;
  settings: CallSettings;
  cacheKey: string[];
}) {
  const id = useId(),
    user = useAccountUser(),
    cache = useQueryClient(),
    placeField = useRef<HTMLInputElement>(null);
  const { canEdit, hours: saved } = settings;
  const [start, setStart] = useState(() => inputOf(settings)),
    [hours, setHours] = useState(start),
    [problem, setProblem] = useState<string | null>(null);
  const changed = JSON.stringify(hours) !== JSON.stringify(start),
    missing = !!problem && !hours.place.trim();
  useBlocker({
    shouldBlockFn: () =>
      changed && !window.confirm('Leave without saving your changes?'),
    enableBeforeUnload: () => changed,
  });
  const save = useMutation({
    mutationFn: () => saveCallHours(workspaceId, hours),
    onSuccess: (next) => {
      cache.setQueryData(cacheKey, next);
      setStart(inputOf(next));
      setHours(inputOf(next));
      void cache.invalidateQueries({
        queryKey: ['today', user.id, workspaceId],
      });
    },
  });
  function edit(change: Partial<CallHoursInput>) {
    setProblem(null);
    setHours((now) => ({ ...now, ...change }));
  }
  const setDay = (index: number, day: CallHoursInput['days'][number]) =>
    edit({ days: hours.days.with(index, day) });
  return (
    <form
      className="workspace-create"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (save.isPending) return;
        const wrong = problemWith(hours);
        setProblem(wrong);
        save.reset();
        if (!wrong) save.mutate();
        else if (!hours.place.trim()) placeField.current?.focus();
      }}
    >
      {!canEdit && (
        <p style={{ marginTop: 0 }}>
          Only the workspace’s owner can change this page.
        </p>
      )}
      <fieldset disabled={!canEdit}>
        <div className="field">
          <label htmlFor={`${id}-zone`}>Your time zone</label>
          <select
            id={`${id}-zone`}
            value={hours.timeZone}
            onChange={(event) => edit({ timeZone: event.target.value })}
          >
            {zones(hours.timeZone).map(({ value, name }) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <fieldset className="field call-week">
          <legend>When can you talk?</legend>
          {hours.days.map((day, index) => {
            const name = names[index];
            return (
              <div key={name}>
                <label>
                  <input
                    type="checkbox"
                    checked={!!day}
                    onChange={() =>
                      setDay(index, day ? null : { from: 540, to: 1020 })
                    }
                  />
                  {name}
                </label>
                {day ? (
                  <>
                    <select
                      aria-label={`${name} from`}
                      value={day.from}
                      onChange={(event) => {
                        const from = Number(event.target.value);
                        setDay(index, {
                          from,
                          to:
                            day.to > from ? day.to : Math.min(from + 60, 1440),
                        });
                      }}
                    >
                      {clockTimes(0, 1410, day.from).map(({ value, label }) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                    <span>to</span>
                    <select
                      aria-label={`${name} until`}
                      value={day.to}
                      onChange={(event) =>
                        setDay(index, {
                          from: day.from,
                          to: Number(event.target.value),
                        })
                      }
                    >
                      {clockTimes(day.from + 15, 1440, day.to).map(
                        ({ value, label }) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ),
                      )}
                    </select>
                  </>
                ) : (
                  <span>No calls</span>
                )}
              </div>
            );
          })}
        </fieldset>
        <div className="call-pair">
          <div className="field">
            <label htmlFor={`${id}-minutes`}>How long is a call?</label>
            <select
              id={`${id}-minutes`}
              value={hours.minutes}
              onChange={(event) =>
                edit({
                  minutes: CALL_LENGTHS[event.target.selectedIndex],
                })
              }
            >
              {CALL_LENGTHS.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {minutes} minutes
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor={`${id}-notice`}>
              How much warning do you need?
            </label>
            <select
              id={`${id}-notice`}
              value={hours.noticeHours}
              onChange={(event) =>
                edit({
                  noticeHours: CALL_NOTICE[event.target.selectedIndex],
                })
              }
            >
              {CALL_NOTICE.map((notice) => (
                <option key={notice} value={notice}>
                  At least {notice} {notice === 1 ? 'hour' : 'hours'}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="field">
          <label htmlFor={`${id}-place`}>Where does the call happen?</label>
          <input
            id={`${id}-place`}
            ref={placeField}
            dir="auto"
            maxLength={300}
            value={hours.place}
            aria-invalid={missing}
            aria-describedby={`${id}-place-help`}
            onChange={(event) => edit({ place: event.target.value })}
          />
          {missing && (
            <p role="alert" className="field-error">
              {problem}
            </p>
          )}
          <p className="field-help" id={`${id}-place-help`}>
            A video link, or “I’ll phone you”. Clients see it once they book.
          </p>
        </div>
      </fieldset>
      <p className="panel-description">
        Snapform can’t see your calendar yet, so clients can pick any time in
        these hours that another client hasn’t taken. You get an email with a
        calendar file for every booking. Everyone who replies to enquiries here
        shares these hours.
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
              {saved ? 'Save changes' : 'Save call hours'}
            </button>
            <p role="status">
              {save.isPending
                ? 'Saving…'
                : save.isSuccess &&
                  !changed && (
                    <>
                      Saved.{' '}
                      <Link
                        to="/workspaces/$workspaceId/today"
                        params={{ workspaceId }}
                      >
                        See today’s enquiries
                      </Link>
                    </>
                  )}
            </p>
          </div>
        </>
      )}
    </form>
  );
}
