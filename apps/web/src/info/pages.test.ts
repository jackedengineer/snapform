import { expect, it } from 'vitest';
import { infoResponse } from './pages';
const paths = ['privacy', 'terms', 'refunds', 'support', 'report-abuse'];
const get = (path: string, init?: RequestInit) =>
  infoResponse(
    new Request(`https://snapform.example/${path}`, init),
    '/assets/styles.css',
  );
it('answers only the help and legal pages, and only reads', () => {
  for (const path of paths) {
    expect(get(path)?.status).toBe(200);
    expect(get(`${path}/?from=email`)?.status).toBe(200);
    expect(get(path, { method: 'HEAD' })?.body).toBeNull();
    expect(get(path, { method: 'POST' })).toBeNull();
    expect(get(`${path}/more`)).toBeNull();
  }
  for (const path of ['', 'pricing', 'login', 'call'])
    expect(get(path)).toBeNull();
});
it('sends whole pages that need no script', async () => {
  for (const path of paths) {
    const html = (await get(path)?.text()) ?? '';
    expect(html).toMatch(/^<!doctype html><html lang="en">/);
    expect(html).toMatch(/<title>[^<]+ · Snapform<\/title>/);
    expect(html).toContain('href="/assets/styles.css"');
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain('<main id="main"');
    // The page's policy refuses inline code and styles.
    expect(html).not.toMatch(/<script|<style|\sstyle=|\son[a-z]+=/i);
    for (const other of paths) expect(html).toContain(`href="/${other}"`);
  }
});
