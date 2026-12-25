import { expect, it } from 'vitest';
import { initialsOf, readSky, skyAt } from './sky';
it('follows the owner’s day when no sky is chosen', () => {
  expect([4, 5, 9, 10, 16, 17, 19, 20, 23].map(skyAt)).toEqual([
    'night',
    'morning',
    'morning',
    'day',
    'day',
    'evening',
    'evening',
    'night',
    'night',
  ]);
});
it('treats anything it didn’t save as no choice', () => {
  expect(readSky('evening')).toBe('evening');
  expect(readSky(null)).toBe('auto');
  expect(readSky('url(https://example.invalid)')).toBe('auto');
});
it('makes initials from whatever name there is', () => {
  expect(initialsOf('Ananya Rao')).toBe('AR');
  expect(initialsOf('  élodie de la tour ')).toBe('ÉD');
  expect(initialsOf('Cher')).toBe('C');
  expect(initialsOf('')).toBe('');
});
