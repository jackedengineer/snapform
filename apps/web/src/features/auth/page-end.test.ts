import { expect, it } from 'vitest';
import { markPageEnd } from './page-end';

function frame(bottom: number, already = false) {
  const set = new Map<string, string>(already ? [['--end', '64px']] : []);
  const shell = {
    style: {
      setProperty: (name: string, value: string) => set.set(name, value),
      removeProperty: (name: string) => set.delete(name),
    },
  };
  const main = { getBoundingClientRect: () => ({ bottom }) };
  return { shell, main, long: () => set.get('--end') === '64px' };
}

it('leaves no space under a page that fits the window', () => {
  const page = frame(753);
  markPageEnd(page.shell, page.main, { innerHeight: 812, scrollY: 0 });
  expect(page.long()).toBe(false);
});

it('gives a page taller than the window its space at the end', () => {
  const page = frame(753);
  markPageEnd(page.shell, page.main, { innerHeight: 700, scrollY: 0 });
  expect(page.long()).toBe(true);
});

it('takes the space back once the window is tall enough again', () => {
  const page = frame(753, true);
  markPageEnd(page.shell, page.main, { innerHeight: 812, scrollY: 0 });
  expect(page.long()).toBe(false);
});

it('measures from the top of the page, however far it is scrolled', () => {
  const page = frame(53);
  markPageEnd(page.shell, page.main, { innerHeight: 700, scrollY: 700 });
  expect(page.long()).toBe(true);
});

it('does not count part of a pixel as scrolling', () => {
  const page = frame(812.4);
  markPageEnd(page.shell, page.main, { innerHeight: 812, scrollY: 0 });
  expect(page.long()).toBe(false);
});
