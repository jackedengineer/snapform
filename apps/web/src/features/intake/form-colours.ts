import { accentColours, isAccent } from '@snapform/contracts/form-accent';

/** The custom properties a form's own colour sets on its frame. */
export const formColourNames = [
  '--form-accent',
  '--form-on-accent',
  '--form-accent-text',
  '--action-hover',
] as const;

/**
 * A branded form's colours. Null leaves Snapform's blue in place: for a form
 * with no colour of its own, and for any value the contract would refuse.
 */
export function formColours(accent: unknown) {
  if (!isAccent(accent)) return null;
  const { on, hover, text } = accentColours(accent);
  return {
    '--form-accent': accent,
    '--form-on-accent': on,
    '--form-accent-text': text,
    '--action-hover': hover,
  } satisfies Record<(typeof formColourNames)[number], string>;
}

/**
 * Colours are set through the style object, never a style attribute: the
 * page's content policy refuses inline styles, and a served page stays valid.
 */
export function paintFormColours(
  style: Pick<CSSStyleDeclaration, 'setProperty' | 'removeProperty'>,
  accent: unknown,
) {
  const colours = formColours(accent);
  for (const name of formColourNames)
    if (colours) style.setProperty(name, colours[name]);
    else style.removeProperty(name);
}
