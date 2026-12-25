import type { Block, FormDefinition } from '@snapform/contracts/form';

// Picker copy is for the form owner; each form's own title faces respondents.
// `chip` names the example on the forms page and `ask` is what it types there.
export const starters = [
  {
    id: 'agency',
    chip: 'A new project',
    ask: 'What a new client wants from their project, their budget, when they’d like to start and who decides',
    title: 'Agency project enquiry',
    description: 'Service, budget, start date and who decides.',
  },
  {
    id: 'coach',
    chip: 'A coaching call',
    ask: 'What someone wants to change before a coaching call, how ready they are and what they can invest',
    title: 'Coaching application',
    description: 'Goals, readiness, format and investment.',
  },
  {
    id: 'consultant',
    chip: 'A discovery call',
    ask: 'A client’s situation, the outcome they want, their timing and their budget before a discovery call',
    title: 'Consultant discovery',
    description: 'Situation, outcome, timing and budget.',
  },
  {
    id: 'startup',
    chip: 'A demo request',
    ask: 'Who is asking for a demo: their team size, what they’d use it for and how soon',
    title: 'Demo request',
    description: 'Team size, use case and timing.',
  },
] as const;
export type StarterId = (typeof starters)[number]['id'];

type Currency = 'INR' | 'USD';
type Question = { label: string; help?: string; optional?: true } & (
  | { type: 'short-text' | 'long-text' | 'email' }
  | { type: 'single-choice'; options: string[] | Record<Currency, string[]> }
);
type Spec = {
  title: string;
  description: string;
  pages: { title: string; questions: Question[] }[];
  // Clients read this as the owner's own words, so it neither turns anyone
  // away nor promises a reply time. Owners add their own rules and messages.
  ending: { title: string; description: string };
};

const decisionRole: Question = {
  type: 'single-choice',
  label: 'What’s your role in the decision?',
  options: ['I decide', 'I recommend', 'I’m gathering options'],
};
const name: Question = { type: 'short-text', label: 'Your name' };
const workEmail: Question = { type: 'email', label: 'Work email' };
const company: Question = { type: 'short-text', label: 'Company' };

const specs: Record<StarterId, Spec> = {
  agency: {
    title: 'Start a project',
    description:
      'A few questions about your project, so our first reply is a useful one. It takes about three minutes.',
    pages: [
      {
        title: 'Your project',
        questions: [
          {
            type: 'single-choice',
            label: 'What do you need help with?',
            options: [
              'A new website',
              'A website redesign',
              'Brand identity',
              'Ongoing support',
              'Something else',
            ],
          },
          {
            type: 'single-choice',
            label: 'What’s your budget?',
            help: 'A range is fine. It helps us suggest the right scope.',
            options: {
              INR: [
                'Under ₹50,000',
                '₹50,000 to ₹2,00,000',
                '₹2,00,000 to ₹5,00,000',
                'Over ₹5,00,000',
                'Not sure yet',
              ],
              USD: [
                'Under USD 5,000',
                'USD 5,000 to 15,000',
                'USD 15,000 to 50,000',
                'Over USD 50,000',
                'Not sure yet',
              ],
            },
          },
          {
            type: 'single-choice',
            label: 'When would you like to start?',
            options: [
              'As soon as possible',
              'In 1 to 3 months',
              'In 3 to 6 months',
              'Not sure yet',
            ],
          },
          decisionRole,
          {
            type: 'long-text',
            label: 'What problem are you trying to solve?',
            help: 'In your own words. A few sentences is plenty.',
          },
        ],
      },
      {
        title: 'About you',
        questions: [
          name,
          workEmail,
          company,
          { type: 'short-text', label: 'Website', optional: true },
        ],
      },
    ],
    ending: {
      title: 'Thanks, we’ve got your brief',
      description: 'We’ll read it and get back to you by email.',
    },
  },
  coach: {
    title: 'Coaching application',
    description:
      'A few questions to see whether working together is the right fit right now.',
    pages: [
      {
        title: 'Your goals',
        questions: [
          {
            type: 'long-text',
            label: 'What would you like to change or achieve?',
          },
          {
            type: 'long-text',
            label: 'Where are things today?',
            help: 'For example your role, your business or what you’ve tried.',
          },
        ],
      },
      {
        title: 'Working together',
        questions: [
          {
            type: 'single-choice',
            label: 'How ready are you to commit?',
            options: [
              'Ready to start now',
              'Ready in the next month or two',
              'Just exploring for now',
            ],
          },
          {
            type: 'single-choice',
            label: 'Which format suits you?',
            options: [
              'One-to-one video calls',
              'One-to-one in person',
              'A small group',
              'Not sure yet',
            ],
          },
          {
            type: 'single-choice',
            label: 'What monthly investment feels comfortable?',
            options: {
              INR: [
                'Up to ₹5,000',
                '₹5,000 to ₹15,000',
                'Over ₹15,000',
                'I’d like to talk it through',
              ],
              USD: [
                'Up to USD 250',
                'USD 250 to 750',
                'Over USD 750',
                'I’d like to talk it through',
              ],
            },
          },
        ],
      },
      {
        title: 'About you',
        questions: [name, { type: 'email', label: 'Email' }],
      },
    ],
    ending: {
      title: 'Thanks for applying',
      description: 'We’ll read your answers and get back to you by email.',
    },
  },
  consultant: {
    title: 'Discovery questions',
    description:
      'Tell us about the situation, so our first conversation can focus on what matters to you.',
    pages: [
      {
        title: 'Your situation',
        questions: [
          {
            type: 'long-text',
            label: 'What’s the situation?',
            help: 'A short summary of the business and the challenge.',
          },
          {
            type: 'long-text',
            label: 'What outcome would make this worthwhile?',
          },
          {
            type: 'long-text',
            label: 'What have you tried so far?',
            optional: true,
          },
        ],
      },
      {
        title: 'Timing and budget',
        questions: [
          {
            type: 'single-choice',
            label: 'When do you need results?',
            options: [
              'Within a month',
              'In 1 to 3 months',
              'In 3 to 6 months',
              'Just exploring',
            ],
          },
          {
            type: 'single-choice',
            label: 'What budget is set aside?',
            options: {
              INR: [
                'Under ₹1,00,000',
                '₹1,00,000 to ₹5,00,000',
                'Over ₹5,00,000',
                'No budget set yet',
              ],
              USD: [
                'Under USD 5,000',
                'USD 5,000 to 20,000',
                'Over USD 20,000',
                'No budget set yet',
              ],
            },
          },
          decisionRole,
        ],
      },
      { title: 'About you', questions: [name, workEmail, company] },
    ],
    ending: {
      title: 'Thanks, we’ve got your answers',
      description: 'We’ll read them and get back to you by email.',
    },
  },
  startup: {
    title: 'Request a demo',
    description:
      'Tell us about your team, so we can shape the demo around how you work.',
    pages: [
      {
        title: 'About you',
        questions: [
          name,
          workEmail,
          company,
          { type: 'short-text', label: 'Your role' },
        ],
      },
      {
        title: 'Your team',
        questions: [
          {
            type: 'single-choice',
            label: 'How many people would use it?',
            options: [
              'Just me',
              '2 to 10',
              '11 to 50',
              '51 to 200',
              'More than 200',
            ],
          },
          {
            type: 'long-text',
            label: 'What would you like to use it for?',
          },
          {
            type: 'short-text',
            label: 'What do you use today?',
            help: 'A tool, a spreadsheet or nothing yet are all fine answers.',
            optional: true,
          },
          {
            type: 'single-choice',
            label: 'When do you want to get started?',
            options: [
              'This month',
              'Next quarter',
              'Later this year',
              'Just researching',
            ],
          },
        ],
      },
    ],
    ending: {
      title: 'Thanks for your interest',
      description: 'We’ll read your answers and email you about a demo.',
    },
  },
};

function toBlock(
  { label, help = '', optional, ...rest }: Question,
  currency: Currency,
): Block {
  const common = {
    id: crypto.randomUUID(),
    label,
    description: help,
    required: !optional,
    aiEnabled: false,
  };
  switch (rest.type) {
    case 'short-text':
      return { ...common, type: rest.type, minLength: 0, maxLength: 500 };
    case 'long-text':
      return { ...common, type: rest.type, minLength: 0, maxLength: 10000 };
    case 'email':
      return { ...common, type: rest.type };
    case 'single-choice':
      return {
        ...common,
        type: rest.type,
        options: (Array.isArray(rest.options)
          ? rest.options
          : rest.options[currency]
        ).map((option) => ({
          id: crypto.randomUUID(),
          label: option,
        })),
      };
  }
}

// Budgets start in the owner's likely currency: rupees in India, US dollars
// elsewhere. The time zone says where they are; browser languages often don't.
export function localCurrency(
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone,
): Currency {
  return timeZone === 'Asia/Kolkata' || timeZone === 'Asia/Calcutta'
    ? 'INR'
    : 'USD';
}

export function newStarterDefinition(
  id: StarterId,
  currency = localCurrency(),
): FormDefinition {
  const spec = specs[id];
  const ending = { id: crypto.randomUUID(), ...spec.ending };
  return {
    contractVersion: 1,
    title: spec.title,
    description: spec.description,
    presentation: 'card',
    pages: spec.pages.map((page) => ({
      id: crypto.randomUUID(),
      title: page.title,
      blocks: page.questions.map((question) => toBlock(question, currency)),
    })),
    endings: [ending],
    defaultEndingId: ending.id,
    rules: [],
  };
}
