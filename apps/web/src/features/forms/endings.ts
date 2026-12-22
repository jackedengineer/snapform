import { nextStepLink } from '@snapform/contracts/form';
import type { EndingButton, FormDefinition } from '@snapform/contracts/form';
export function addEnding(definition: FormDefinition): FormDefinition | null {
  if (definition.endings.length >= 10) return null;
  return {
    ...definition,
    endings: [
      ...definition.endings,
      { id: crypto.randomUUID(), title: 'Thank you.', description: '' },
    ],
  };
}
export function canRemoveEnding(definition: FormDefinition, endingId: string) {
  return (
    definition.endings.length > 1 &&
    endingId !== definition.defaultEndingId &&
    definition.endings.some((ending) => ending.id === endingId) &&
    !definition.rules.some(
      ({ action }) => action.type === 'end' && action.endingId === endingId,
    )
  );
}
export function removeEnding(
  definition: FormDefinition,
  endingId: string,
): FormDefinition | null {
  if (!canRemoveEnding(definition, endingId)) return null;
  return {
    ...definition,
    endings: definition.endings.filter((ending) => ending.id !== endingId),
  };
}
/**
 * Turns what an owner typed for a message's button into one the form can
 * keep, or says what is still missing. A link pasted without "https://" is
 * completed; the shared rule decides what counts as a link.
 */
export function readButton(
  label: string,
  link: string,
): { button?: EndingButton; problem: string } {
  const text = label.trim(),
    typed = link.trim();
  if (!text && !typed) return { problem: '' };
  if (!typed) return { problem: 'Add the link the button opens.' };
  if (/^http:/i.test(typed))
    return { problem: 'Use a link that starts with https://.' };
  const url = nextStepLink(typed) ?? nextStepLink('https://' + typed);
  if (!url)
    return { problem: 'Enter a full web address, like https://cal.com/you.' };
  if (!text) return { problem: 'Add a label, like “Book a call”.' };
  if (text.length > 40)
    return { problem: 'Keep the label to 40 characters or fewer.' };
  return { button: { label: text, url }, problem: '' };
}
export function setButton(
  definition: FormDefinition,
  endingId: string,
  button: EndingButton | undefined,
): FormDefinition {
  return {
    ...definition,
    endings: definition.endings.map((ending) => {
      if (ending.id !== endingId) return ending;
      const next = { ...ending };
      if (button) next.button = button;
      else delete next.button;
      return next;
    }),
  };
}
