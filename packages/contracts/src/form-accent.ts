/** The page a client's form sits on (`--surface-canvas`). */
export const FORM_CANVAS = '#f6f7f9';

const channels = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];
const linear = (value: number) => {
  const share = value / 255;
  return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex: string) => {
  const [red, green, blue] = channels(hex);
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
};
/** The WCAG contrast ratio between two `#rrggbb` colours, from 1 to 21. */
export function contrast(first: string, second: string) {
  const [one, other] = [luminance(first), luminance(second)];
  return (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05);
}
const mix = (hex: string, toward: string, share: number) => {
  const from = channels(hex);
  return (
    '#' +
    channels(toward)
      .map((to, at) =>
        Math.round(from[at]! + (to - from[at]!) * share)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
};

/** Reads a colour as owners write one: `2B4CFF`, `#2b4cff` or `#24f`. */
export function readAccent(typed: string): string | null {
  const hex = typed.trim().replace(/^#/, '').toLowerCase();
  if (/^[0-9a-f]{3}$/.test(hex)) return '#' + hex.replace(/./g, '$&$&');
  return /^[0-9a-f]{6}$/.test(hex) ? '#' + hex : null;
}

/**
 * A colour a form may carry: six lower-case hex digits that stand out at
 * least 3:1 from the form's page, so a focus ring or a selected answer drawn
 * in it can be seen.
 */
export const isAccent = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^#[0-9a-f]{6}$/.test(value) &&
  contrast(value, FORM_CANVAS) >= 3;

const darkened = (hex: string, ratio: number) => {
  let shade = hex;
  // Black passes any ratio asked for here, so the walk always ends.
  for (let step = 1; contrast(shade, FORM_CANVAS) < ratio; step++)
    shade = mix(hex, '#000000', step / 64);
  return shade;
};
/** The colour itself if a form may carry it, else its nearest darker shade. */
export const darkerShade = (hex: string) => darkened(hex, 3);

/** Every colour a form draws from its accent, each readable where it is used. */
export function accentColours(accent: string) {
  const on =
    contrast(accent, '#ffffff') >= contrast(accent, '#000000')
      ? '#ffffff'
      : '#000000';
  return {
    accent,
    /** Text and icons on the accent: at least 4.5:1, whichever is clearer. */
    on,
    /** The accent under the pointer: a step away from its text. */
    hover: mix(accent, on === '#ffffff' ? '#000000' : '#ffffff', 0.14),
    /** The accent as small text on the page: darkened until it reads. */
    text: darkened(accent, 4.5),
  };
}
