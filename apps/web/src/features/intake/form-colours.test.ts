import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  contrast,
  FORM_CANVAS,
  isAccent,
} from '@snapform/contracts/form-accent';
import { formColourNames, formColours, paintFormColours } from './form-colours';

it('turns a form’s colour into the properties its frame sets', () => {
  expect(formColours('#0f766e')).toEqual({
    '--form-accent': '#0f766e',
    '--form-on-accent': '#ffffff',
    '--form-accent-text': '#0f766e',
    '--action-hover': '#0d655f',
  });
  // A lighter accent carries black text, and a darker shade for small links.
  const cyan = formColours('#0891b2');
  expect(cyan?.['--form-on-accent']).toBe('#000000');
  expect(cyan?.['--form-accent-text']).not.toBe('#0891b2');
  expect(
    contrast(cyan?.['--form-accent-text'] ?? '#ffffff', FORM_CANVAS),
  ).toBeGreaterThanOrEqual(4.5);
  expect(Object.keys(cyan ?? {})).toEqual([...formColourNames]);
});
it('leaves Snapform’s blue alone when a form has no colour of its own', () => {
  expect(formColours(undefined)).toBeNull();
});
it('never draws a colour the contract would refuse', () => {
  // A stale page or a tampered response falls back to Snapform's blue.
  for (const colour of ['#ffd400', '#FFFFFF', 'red', 'url(//evil.example)', ''])
    expect(formColours(colour)).toBeNull();
});
it('paints a frame and cleans it again', () => {
  const set = new Map<string, string>();
  const style = {
    setProperty: (name: string, value: string) => void set.set(name, value),
    removeProperty: (name: string) => (set.delete(name), ''),
  };
  paintFormColours(style, '#0f766e');
  expect(Object.fromEntries(set)).toEqual(formColours('#0f766e'));
  paintFormColours(style, undefined);
  expect(set.size).toBe(0);
});
it('judges colours against the page the form is really drawn on', () => {
  const tokens = readFileSync(
    new URL('../../../../../design/tokens.css', import.meta.url),
    'utf8',
  );
  const token = (name: string) =>
    new RegExp(`--${name}: (#[0-9A-Fa-f]{6})`).exec(tokens)?.[1].toLowerCase();
  expect(token('surface-canvas')).toBe(FORM_CANVAS);
  // The default passes the same rule an owner's colour must.
  expect(isAccent(token('brand-cobalt'))).toBe(true);
});
