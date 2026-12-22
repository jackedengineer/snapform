import {
  accentColours,
  darkerShade,
  isAccent,
  readAccent,
} from '@snapform/contracts/form-accent';

/** What an owner typed as a brand colour: the colour to keep, or what to fix. */
export function readColour(typed: string): {
  accent?: string;
  problem: string;
  /** The nearest shade that works, when the colour itself is too pale. */
  instead?: string;
} {
  if (!typed.trim()) return { problem: '' };
  const colour = readAccent(typed);
  if (!colour) return { problem: 'Enter a hex colour, like #0f766e.' };
  if (isAccent(colour)) return { accent: colour, problem: '' };
  return {
    problem: `${colour} is too pale to show up on a form.`,
    instead: darkerShade(colour),
  };
}

/** One line on what a form's colour means for its buttons. */
export const colourNote = (accent: string | undefined) =>
  !accent
    ? 'Your form uses Snapform blue until you choose a colour.'
    : accentColours(accent).on === '#ffffff'
      ? 'Buttons use white text on this colour.'
      : 'Buttons use black text on this colour, so they stay readable.';
