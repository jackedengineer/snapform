import { expect, it } from 'vitest';
import { isAccent } from '@snapform/contracts/form-accent';
import { colourNote, readColour } from './brand-colour';

it('keeps a colour typed the way owners write one', () => {
  expect(readColour('#0f766e')).toEqual({ accent: '#0f766e', problem: '' });
  expect(readColour(' 0F766E ')).toEqual({ accent: '#0f766e', problem: '' });
  expect(readColour('#07e')).toEqual({ accent: '#0077ee', problem: '' });
});
it('treats an empty field as Snapform’s own blue', () => {
  expect(readColour('')).toEqual({ problem: '' });
  expect(readColour('   ')).toEqual({ problem: '' });
});
it('says how to write a colour it cannot read', () => {
  for (const typed of ['teal', '#12', 'rgb(15, 118, 110)', '#0f766e;'])
    expect(readColour(typed)).toEqual({
      problem: 'Enter a hex colour, like #0f766e.',
    });
});
it('refuses a colour too pale to see and offers the nearest shade that works', () => {
  const read = readColour('#FFD400');
  expect(read.accent).toBeUndefined();
  expect(read.problem).toBe('#ffd400 is too pale to show up on a form.');
  expect(isAccent(read.instead)).toBe(true);
});
it('tells the owner which text their buttons will carry', () => {
  expect(colourNote(undefined)).toBe(
    'Your form uses Snapform blue until you choose a colour.',
  );
  expect(colourNote('#0f766e')).toBe('Buttons use white text on this colour.');
  expect(colourNote('#0891b2')).toBe(
    'Buttons use black text on this colour, so they stay readable.',
  );
});
