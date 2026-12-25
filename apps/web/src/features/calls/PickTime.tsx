import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { byDay, zones } from './hours';
/** Days, then that day's times. Real radio buttons, so arrow keys work. */
export function PickTime({
  times,
  zone,
  onZone,
  busy,
  problem,
  onPick,
}: {
  times: readonly string[];
  zone: string;
  onZone: (zone: string) => void;
  busy: boolean;
  problem: ReactNode;
  onPick: (startsAt: string) => void;
}) {
  const id = useId(),
    [picked, setPicked] = useState<string | null>(null),
    [dayKey, setDay] = useState<string | null>(null);
  const days = byDay(times, zone),
    // A time that has just gone, or a day that moved with the zone, lets go.
    chosen = days.flatMap((day) => day.times).find(({ at }) => at === picked),
    day =
      days.find(({ key }) => key === dayKey) ??
      days.find((item) => chosen && item.times.includes(chosen)) ??
      days[0];
  return (
    <form
      className="call-pick"
      onSubmit={(event) => {
        event.preventDefault();
        if (chosen) onPick(chosen.at);
      }}
    >
      <div className="call-zone">
        <label htmlFor={`${id}-zone`}>Times are shown in</label>
        <select
          id={`${id}-zone`}
          value={zone}
          onChange={(event) => {
            onZone(event.target.value);
            setDay(null);
          }}
        >
          {zones(zone).map(({ value, name }) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <fieldset className="call-days">
        <legend>Day</legend>
        {days.map(({ key, label }) => (
          <label key={key}>
            <input
              type="radio"
              name={`${id}-day`}
              checked={key === day.key}
              onChange={() => {
                setDay(key);
                setPicked(null);
              }}
            />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className="call-times" key={day.key}>
        <legend>Time on {day.label}</legend>
        {day.times.map(({ at, label }) => (
          <label key={at}>
            <input
              type="radio"
              name={`${id}-time`}
              checked={at === picked}
              onChange={() => setPicked(at)}
            />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      {problem}
      <div className="call-book">
        <button className="button primary" disabled={!chosen} aria-busy={busy}>
          {busy
            ? 'Booking…'
            : chosen
              ? `Book ${day.label}, ${chosen.label}`
              : 'Choose a time'}
        </button>
      </div>
    </form>
  );
}
