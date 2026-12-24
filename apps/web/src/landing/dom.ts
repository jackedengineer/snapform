type Scope = Pick<ParentNode, 'querySelector' | 'querySelectorAll'>;

/** For markup this page always contains; a missing part should fail loudly. */
export function $<T extends Element = HTMLElement>(
  selector: string,
  within: Scope = document,
): T {
  const found = within.querySelector<T>(selector);
  if (!found) throw new Error(`Missing from the page: ${selector}`);
  return found;
}
export const $$ = <T extends Element = HTMLElement>(
  selector: string,
  within: Scope = document,
) => [...within.querySelectorAll<T>(selector)];

export const calm = matchMedia('(prefers-reduced-motion: reduce)');
