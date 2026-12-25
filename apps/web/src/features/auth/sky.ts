const skies = ['auto', 'morning', 'day', 'evening', 'night'] as const;
export type Sky = (typeof skies)[number];
/** The sky behind Today when the owner hasn't picked one. */
export const skyAt = (hour: number) =>
  hour < 5 || hour > 19
    ? 'night'
    : hour < 10
      ? 'morning'
      : hour < 17
        ? 'day'
        : 'evening';
export const readSky = (saved: string | null): Sky =>
  skies.find((sky) => sky === saved) ?? 'auto';
export const initialsOf = (name: string) =>
  name
    .trim()
    .split(/\s+/, 2)
    .map((word) => [...word][0]?.toUpperCase() ?? '')
    .join('');

// The choice lives on this device. Storage can refuse, so memory comes first.
let chosen: Sky | undefined;
const watchers = new Set<() => void>();
export const skyChoice = {
  watch(changed: () => void) {
    watchers.add(changed);
    return () => void watchers.delete(changed);
  },
  now(): Sky {
    try {
      chosen ??= readSky(localStorage.getItem('sky'));
    } catch {
      chosen = 'auto';
    }
    return chosen;
  },
  /** Moves on to the next sky in the list. */
  turn() {
    chosen = skies[(skies.indexOf(skyChoice.now()) + 1) % skies.length]!;
    try {
      localStorage.setItem('sky', chosen);
    } catch {
      // It still holds until the page is closed.
    }
    for (const changed of watchers) changed();
  },
};
