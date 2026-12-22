import { describe, expect, it } from 'vitest';
import { blockSchema, formDefinitionSchema, nextStepLink } from './form.ts';

const id = () => crypto.randomUUID();
const base = () => ({
  id: id(),
  label: 'Your answer',
  description: '',
  required: false,
  aiEnabled: false,
});
const text = () => ({
  ...base(),
  type: 'short-text',
  minLength: 0,
  maxLength: 500,
});
const option = (label: string) => ({ id: id(), label });
const endingId = id();
const definition = () => ({
  contractVersion: 1,
  title: 'Project enquiry',
  description: '',
  presentation: 'page',
  rules: [],
  endings: [{ id: endingId, title: 'Thank you', description: '' }],
  defaultEndingId: endingId,
  pages: [{ id: id(), title: 'About you', blocks: [text()] }],
});

describe('bounded form definitions', () => {
  it('preserves incomplete labels and titles in a structurally safe draft', () => {
    expect(blockSchema.safeParse({ ...text(), label: '' }).success).toBe(true);
    expect(
      formDefinitionSchema.safeParse({ ...definition(), title: '' }).success,
    ).toBe(true);
  });
  it('accepts all nine answer types and content without executable markup', () => {
    const blocks = [
      text(),
      { ...base(), type: 'long-text', minLength: 0, maxLength: 10000 },
      { ...base(), type: 'email' },
      {
        ...base(),
        type: 'number',
        unit: { kind: 'currency', code: 'INR' },
        min: 0,
        max: 100000,
      },
      {
        ...base(),
        type: 'single-choice',
        options: [option('Yes'), option('No')],
      },
      {
        ...base(),
        type: 'multiple-choice',
        options: [option('Design'), option('Development')],
        minSelections: 0,
        maxSelections: 2,
      },
      { ...base(), type: 'date', min: '2024-02-29', max: '2028-02-29' },
      { ...base(), type: 'acknowledgment' },
      { ...base(), type: 'file', maxFiles: 3 },
      { id: id(), type: 'heading', text: 'A little context' },
      { id: id(), type: 'help', text: '<script>literal text</script>' },
    ];
    for (const block of blocks)
      expect(blockSchema.safeParse(block).success).toBe(true);
    expect(formDefinitionSchema.parse(definition()).contractVersion).toBe(1);
  });
  it('rejects invalid scalar constraints and unknown properties', () => {
    for (const block of [
      { ...text(), maxLength: 501 },
      { ...text(), regex: '.*' },
      { ...text(), label: 'A\0B' },
      { ...text(), label: '\ud800' },
      { ...base(), type: 'email', required: 'yes' },
      { ...base(), type: 'number', unit: { kind: 'none' }, max: Infinity },
      { ...base(), type: 'number', unit: { kind: 'currency', code: 'rupees' } },
      { ...base(), type: 'date', min: '2025-02-29' },
      { ...base(), type: 'file', maxFiles: 4 },
      { ...base(), type: 'file', maxFiles: 1, aiEnabled: true },
      { ...base(), type: 'number', unit: { kind: 'currency', code: 'ZZZ' } },
      { ...base(), type: 'javascript' },
    ])
      expect(blockSchema.safeParse(block).success).toBe(false);
  });
  it('bounds choices and keeps IDs independent from editable labels', () => {
    const options = [option('Same'), option('Same')];
    expect(
      blockSchema.safeParse({ ...base(), type: 'single-choice', options })
        .success,
    ).toBe(true);
    for (const block of [
      {
        ...base(),
        type: 'single-choice',
        options: Array.from({ length: 21 }, () => option('x')),
      },
      { ...base(), type: 'single-choice', options: [options[0], options[0]] },
    ])
      expect(blockSchema.safeParse(block).success).toBe(false);
  });
  it('allows an empty draft but limits pages, fields and shared identities', () => {
    const valid = definition();
    expect(
      formDefinitionSchema.safeParse({
        ...valid,
        pages: [{ ...valid.pages[0], blocks: [] }],
      }).success,
    ).toBe(true);
    for (const value of [
      { ...valid, contractVersion: 2 },
      { ...valid, pages: [] },
      {
        ...valid,
        pages: Array.from({ length: 11 }, () => ({
          id: id(),
          title: 'Page',
          blocks: [],
        })),
      },
      {
        ...valid,
        pages: [
          { id: id(), title: 'Page', blocks: Array.from({ length: 51 }, text) },
        ],
      },
      { ...valid, pages: [valid.pages[0], valid.pages[0]] },
      {
        ...valid,
        pages: [
          {
            ...valid.pages[0],
            blocks: [valid.pages[0].blocks[0], valid.pages[0].blocks[0]],
          },
        ],
      },
      { ...valid, ownerId: 'forged' },
    ])
      expect(formDefinitionSchema.safeParse(value).success).toBe(false);
  });
  it('bounds actual UTF-8 JSON bytes, including multibyte content', () => {
    const valid = definition();
    const blocks = Array.from({ length: 30 }, () => ({
      id: id(),
      type: 'help',
      text: '🙂'.repeat(3000),
    }));
    expect(
      formDefinitionSchema.safeParse({
        ...valid,
        pages: [{ id: id(), title: 'Page', blocks }],
      }).success,
    ).toBe(false);
  });
  it('rejects an option identity reused in another field or page', () => {
    const valid = definition();
    const shared = option('Choice');
    const blocks = [0, 1].map(() => ({
      ...base(),
      type: 'single-choice',
      options: [shared],
    }));
    expect(
      formDefinitionSchema.safeParse({
        ...valid,
        pages: [{ id: id(), title: 'Page', blocks }],
      }).success,
    ).toBe(false);
  });
  it('bounds non-answer content independently of the answer-field limit', () => {
    const value = definition();
    const blocks = Array.from({ length: 101 }, () => ({
      id: id(),
      type: 'heading',
      text: 'Context',
    }));
    expect(
      formDefinitionSchema.safeParse({
        ...value,
        pages: [{ id: id(), title: 'Page', blocks }],
      }).success,
    ).toBe(false);
  });
});

describe('a next step on a completion message', () => {
  const withButton = (button: unknown) => ({
    ...definition(),
    endings: [{ id: endingId, title: 'Thank you', description: '', button }],
  });
  const accepts = (button: unknown) =>
    formDefinitionSchema.safeParse(withButton(button)).success;

  it('keeps a labelled https link and still reads messages saved without one', () => {
    const button = { label: 'Book a call', url: 'https://cal.com/priya/intro' };
    const parsed = formDefinitionSchema.parse(withButton(button));
    expect(parsed.endings[0].button).toEqual(button);
    const earlier = formDefinitionSchema.parse(definition());
    expect('button' in earlier.endings[0]).toBe(false);
  });

  it('gives a link its one canonical form', () => {
    expect(nextStepLink('https://cal.com/priya')).toBe('https://cal.com/priya');
    expect(nextStepLink('https://Cal.COM')).toBe('https://cal.com/');
    expect(nextStepLink('https://cal.com:8443/a?b=c&d=e#time')).toBe(
      'https://cal.com:8443/a?b=c&d=e#time',
    );
    expect(nextStepLink('https://bücher.example/bestellen')).toBe(
      'https://xn--bcher-kva.example/bestellen',
    );
  });

  it.each([
    ['plain http', 'http://cal.com/priya'],
    ['a script', 'javascript:alert(1)'],
    ['a script dressed as https', 'javascript://https://cal.com/%0aalert(1)'],
    ['inline data', 'data:text/html,<script>alert(1)</script>'],
    ['a file', 'file:///etc/passwd'],
    ['no scheme', 'cal.com/priya'],
    ['a scheme-relative link', '//cal.com/priya'],
    ['a name before the host', 'https://cal.com@evil.example/'],
    ['a name and password', 'https://user:pass@cal.com/'],
    ['a backslash host trick', 'https:\\\\evil.example\\@cal.com'],
    ['an IPv4 address', 'https://203.0.113.7/pay'],
    ['an IPv6 address', 'https://[2001:db8::1]/pay'],
    ['a numeric host', 'https://2130706433/'],
    ['a single-label host', 'https://intranet/pay'],
    ['a space inside', 'https://cal.com/pri ya'],
    ['a line break inside', 'https://cal.com/\npriya'],
    ['a tab inside', 'https://cal.com/\tpriya'],
    ['leading whitespace', ' https://cal.com/priya'],
    ['nothing', ''],
    ['more than 2,048 characters', 'https://cal.com/' + 'a'.repeat(2040)],
  ])('refuses %s as a link', (_name, value) => {
    expect(nextStepLink(value)).toBeNull();
    expect(accepts({ label: 'Book a call', url: value })).toBe(false);
  });

  it('refuses anything but text as a link', () => {
    for (const value of [null, undefined, 7, {}, ['https://cal.com/']])
      expect(nextStepLink(value)).toBeNull();
  });

  it('stores only the canonical link, so what is checked is what is opened', () => {
    expect(accepts({ label: 'Book a call', url: 'https://Cal.COM' })).toBe(
      false,
    );
    expect(accepts({ label: 'Book a call', url: 'https://cal.com/' })).toBe(
      true,
    );
  });

  it('needs a short one-line label', () => {
    const url = 'https://cal.com/priya';
    expect(accepts({ label: 'B', url })).toBe(true);
    expect(accepts({ label: 'x'.repeat(40), url })).toBe(true);
    for (const label of [
      '',
      '   ',
      ' Book a call',
      'Book a call ',
      'x'.repeat(41),
      'Book\na call',
      'Book\u0000',
    ])
      expect(accepts({ label, url })).toBe(false);
  });

  it('refuses a half-made or padded button', () => {
    const url = 'https://cal.com/priya';
    expect(accepts({ label: 'Book a call' })).toBe(false);
    expect(accepts({ url })).toBe(false);
    expect(accepts({ label: 'Book a call', url, target: '_top' })).toBe(false);
    expect(accepts(null)).toBe(false);
    expect(accepts('https://cal.com/priya')).toBe(false);
  });
});
describe('a brand colour on a form', () => {
  it('is optional and stored as one readable colour', () => {
    expect(formDefinitionSchema.safeParse(definition()).success).toBe(true);
    expect(
      formDefinitionSchema.safeParse({ ...definition(), accent: '#0f766e' })
        .success,
    ).toBe(true);
  });
  it('refuses colours that are unreadable, misspelt or not colours', () => {
    for (const accent of [
      '#ffd400',
      '#FFFFFF',
      '#0F766E',
      '#0f7',
      'teal',
      'var(--x)',
      '',
      null,
      { colour: '#0f766e' },
    ])
      expect(
        formDefinitionSchema.safeParse({ ...definition(), accent }).success,
      ).toBe(false);
  });
});
