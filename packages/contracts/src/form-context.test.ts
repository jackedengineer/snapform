import { describe, expect, it } from 'vitest';
import {
  assembleContext,
  businessProfileSchema,
  isGrounded,
  type BusinessProfile,
} from './form-context.ts';

const owner = (text: string) => ({ text, source: 'owner' as const });
const suggested = (text: string) => ({ text, source: 'suggested' as const });

const photographer: BusinessProfile = {
  version: 1,
  fields: {
    offer: owner('Wedding photography for couples in Pune and Mumbai'),
    location: owner('Pune, India'),
    currency: owner('INR'),
    budgets: owner('Under ₹1.5 lakh, ₹1.5–3 lakh, above ₹3 lakh'),
    mustKnow: owner('Wedding date, city, number of events, guest count'),
    tone: owner('Warm and personal. "Tell us about your big day!"'),
    neverAsk: owner('Religion or caste'),
    nextStep: suggested('Book a 20-minute call'),
  },
};

describe('businessProfileSchema', () => {
  it('accepts a card in the owner’s words', () => {
    expect(businessProfileSchema.safeParse(photographer).success).toBe(true);
  });

  it('refuses unknown fields, unknown sources and unsupported currencies', () => {
    const bad = [
      { ...photographer, extra: true },
      { version: 1, fields: { website: owner('example.com') } },
      { version: 1, fields: { offer: { text: 'x', source: 'ai' } } },
      { version: 1, fields: { currency: owner('BTC') } },
      { version: 2, fields: {} },
    ];
    for (const card of bad) {
      expect(businessProfileSchema.safeParse(card).success).toBe(false);
    }
  });

  it('keeps the whole card under 1,200 characters', () => {
    const long = (n: number) => owner('a'.repeat(n));
    const card = {
      version: 1,
      fields: {
        offer: long(240),
        mustKnow: long(300),
        fit: long(240),
        alwaysAsk: long(200),
        neverAsk: long(200),
        tone: long(160),
      },
    };
    expect(businessProfileSchema.safeParse(card).success).toBe(false);
  });
});

describe('assembleContext', () => {
  const request = 'feedback form after delivery of the album';
  const question = (label: string, publishedAt: string) => ({
    label,
    publishedAt,
  });

  it('sends only the lines the owner confirmed, in a fixed order', () => {
    const result = assembleContext({ profile: photographer, request });
    expect(result.business).toBe(
      [
        'What we do: Wedding photography for couples in Pune and Mumbai',
        'Where: Pune, India',
        'Currency: INR',
        'Usual budgets: Under ₹1.5 lakh, ₹1.5–3 lakh, above ₹3 lakh',
        'Must know before quoting: Wedding date, city, number of events, guest count',
        'Tone: Warm and personal. "Tell us about your big day!"',
        'Never ask: Religion or caste',
      ].join('\n'),
    );
    expect(result.used).toEqual([
      'Wedding photography for couples in Pune and Mumbai',
      'Pune, India',
      'INR',
      'Warm and personal. "Tell us about your big day!"',
    ]);
  });

  it('gives the same business block for any request, so it can be cached', () => {
    const a = assembleContext({ profile: photographer, request: 'one' });
    const b = assembleContext({ profile: photographer, request: 'two' });
    expect(a.business).toBe(b.business);
  });

  it('leaves the business out when the owner switches it off', () => {
    const result = assembleContext({
      profile: photographer,
      request,
      useProfile: false,
    });
    expect(result.business).toBe('');
    expect(result.used).toEqual([]);
  });

  it('picks the owner’s most relevant published questions, once each', () => {
    const result = assembleContext({
      request,
      ownQuestions: [
        question('How happy are you with the album?', '2026-11-01'),
        question('When is your wedding?', '2026-12-01'),
        question('How happy are you with the album?', '2026-12-10'),
        question('Which city is the wedding in?', '2026-12-02'),
        question('Anything we could do better after delivery?', '2026-10-01'),
        question('   ', '2026-12-01'),
      ],
    });
    expect(result.examples.slice(0, 2)).toEqual([
      'How happy are you with the album?',
      'Anything we could do better after delivery?',
    ]);
    expect(result.examples).toHaveLength(4);
  });

  it('sends at most eight questions and three recent requests', () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      question(
        `Question number ${i + 1}`,
        `2026-12-${String(i + 1).padStart(2, '0')}`,
      ),
    );
    const result = assembleContext({
      request: 'anything',
      ownQuestions: many,
      recent: ['one', 'two', 'three', 'four'],
    });
    expect(result.examples).toHaveLength(8);
    expect(result.examples[0]).toBe('Question number 20');
    expect(result.recent).toEqual(['two', 'three', 'four']);
  });

  it('cuts overlong history so the total stays under the ceiling', () => {
    const result = assembleContext({
      profile: photographer,
      request,
      ownQuestions: Array.from({ length: 8 }, (_, i) =>
        question(`${'word '.repeat(99)}${i}`, '2026-12-01'),
      ),
      recent: ['x'.repeat(2000), 'y'.repeat(2000), 'z'.repeat(2000)],
    });
    expect(result.examples.join('').length).toBeLessThanOrEqual(1500);
    expect(result.recent.every((line) => line.length <= 300)).toBe(true);
    const total =
      result.business.length +
      result.examples.join('').length +
      result.recent.join('').length;
    expect(total).toBeLessThanOrEqual(4000);
  });

  it('works with nothing remembered at all', () => {
    expect(assembleContext({ request })).toEqual({
      business: '',
      used: [],
      examples: [],
      recent: [],
    });
  });
});

describe('isGrounded', () => {
  const said =
    'I shoot weddings in Pune, mostly for couples, budgets are in rupees';

  it('keeps a suggested fact whose words the owner actually used', () => {
    expect(isGrounded('Wedding photographer in Pune', said)).toBe(true);
    expect(isGrounded('Budgets in rupees', said)).toBe(true);
  });

  it('drops a fact the owner never said', () => {
    expect(isGrounded('Based in Bangalore, 10 years of experience', said)).toBe(
      false,
    );
    expect(isGrounded('', said)).toBe(false);
  });
});
