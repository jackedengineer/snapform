import { describe, expect, it } from 'vitest';
import {
  accentColours,
  contrast,
  darkerShade,
  FORM_CANVAS,
  isAccent,
  readAccent,
} from './form-accent.ts';

const hex = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
// A coarse walk of the whole colour cube: 5,832 colours.
const cube: string[] = [];
for (let r = 0; r <= 255; r += 15)
  for (let g = 0; g <= 255; g += 15)
    for (let b = 0; b <= 255; b += 15) cube.push(hex(r, g, b));

describe('a form’s brand colour', () => {
  it('measures contrast the way WCAG does', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#ffffff', '#000000')).toBeCloseTo(21, 5);
    expect(contrast('#2b4cff', '#ffffff')).toBeCloseTo(5.87, 1);
    expect(contrast('#777777', '#777777')).toBe(1);
  });
  it('reads a colour the way owners write one', () => {
    expect(readAccent('#2b4cff')).toBe('#2b4cff');
    expect(readAccent('2B4CFF')).toBe('#2b4cff');
    expect(readAccent('  #24F ')).toBe('#2244ff');
    for (const typed of [
      '',
      '#',
      'blue',
      '#12345',
      '#1234567',
      '#gggggg',
      'rgb(43, 76, 255)',
      '##2b4cff',
      '#2b4cff; background: url(//evil.example)',
    ])
      expect(readAccent(typed)).toBeNull();
  });
  it('keeps a colour only in one spelling and only if it shows on the form', () => {
    expect(isAccent('#2b4cff')).toBe(true);
    expect(isAccent('#000000')).toBe(true);
    expect(isAccent('#0f766e')).toBe(true);
    // Upper case, short form and anything that is not a colour are not stored.
    for (const value of ['#2B4CFF', '#24f', '2b4cff', 'red', '', null, 7])
      expect(isAccent(value)).toBe(false);
    // Too pale to see as a focus ring or a selected answer on the page.
    for (const pale of ['#ffffff', '#ffd400', '#a3e635', '#f6f7f9', '#93c5fd'])
      expect(isAccent(pale)).toBe(false);
  });
  it('accepts exactly the colours that stand out 3:1 from the form’s page', () => {
    for (const colour of cube)
      expect(isAccent(colour)).toBe(contrast(colour, FORM_CANVAS) >= 3);
  });
  it('offers a darker shade that works for any colour it refuses', () => {
    expect(darkerShade('#2b4cff')).toBe('#2b4cff');
    for (const colour of cube) {
      const shade = darkerShade(colour);
      expect(isAccent(shade)).toBe(true);
      if (isAccent(colour)) expect(shade).toBe(colour);
    }
    // Yellow keeps its hue: red and green stay level, blue stays lowest.
    const [r, g, b] = [1, 3, 5].map((at) =>
      parseInt(darkerShade('#ffd400').slice(at, at + 2), 16),
    );
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
  });
  it('gives every accepted colour readable text, hover and link shades', () => {
    for (const accent of cube.filter(isAccent)) {
      const colours = accentColours(accent);
      expect(colours.accent).toBe(accent);
      expect(['#ffffff', '#000000']).toContain(colours.on);
      // Button text, at rest and under the pointer.
      expect(contrast(colours.on, accent)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(colours.on, colours.hover)).toBeGreaterThanOrEqual(4.5);
      // The colour used for small text links on the page.
      expect(contrast(colours.text, FORM_CANVAS)).toBeGreaterThanOrEqual(4.5);
      for (const value of Object.values(colours))
        expect(value).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
  it('keeps Snapform’s blue as it is drawn today', () => {
    expect(accentColours('#2b4cff')).toMatchObject({
      on: '#ffffff',
      text: '#2b4cff',
    });
  });
});
