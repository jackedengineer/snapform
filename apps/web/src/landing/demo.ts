import { $, $$, calm } from './dom';

/* Three clients, three decisions. Everything here is invented and stays on
   the page: nothing a visitor types is sent or stored. */
type Sign = 'fits' | 'check' | 'asks' | 'missing';
type Icon = 'ask' | 'call' | 'small' | 'no' | 'own';
type Outcome = 'Sent' | 'Later' | 'Done';
type Way = readonly [icon: Icon, label: string, reply: string];
interface Person {
  name: string;
  at: string;
  /** Their words. The parts Claude noticed carry the sign they led to. */
  words: readonly (string | readonly [Sign, string])[];
  found: readonly (readonly [Sign, string])[];
  ways: readonly [Way, Way];
}

const people: readonly Person[] = [
  {
    name: 'Farah Qureshi',
    at: '10:12 pm',
    words: [
      ['fits', 'A logo and menus'],
      ' for our new café. We open on 12 March. ',
      ['asks', 'Do you handle printing too?'],
    ],
    found: [
      ['fits', 'Work you do'],
      ['asks', 'Asks about printing'],
      ['missing', 'Didn’t say how many menus'],
    ],
    ways: [
      [
        'ask',
        'Ask what’s missing',
        'Hi Farah, congratulations on the new café. Logos and menus are work we do, so this suits us. We’ll check the timing for 12 March, and whether we can handle the printing too. How many menus do you need?',
      ],
      [
        'call',
        'Suggest a call',
        'Hi Farah, congratulations on the new café. The logo and menus will need to work together, so a short call would help. We’ll check the timing for 12 March, and the printing too. What time suits you?',
      ],
    ],
  },
  {
    name: 'Daniel Ortiz',
    at: '1:35 am',
    words: [
      ['fits', 'An online shop'],
      ' for our ceramics, about 40 products. We have ',
      ['fits', 'about ₹2 lakh'],
      '. ',
      ['check', 'Can you start on Monday?'],
    ],
    found: [
      ['fits', 'Work you do, in your budget'],
      ['check', 'You need three weeks’ notice'],
      ['missing', 'Didn’t mention photos'],
    ],
    ways: [
      [
        'call',
        'Suggest a call',
        'Hi Daniel, we build online shops, and we’d like to hear more about yours. We usually need three weeks’ notice, so Monday may be too soon. Could we have a short call to see what’s possible? What time suits you?',
      ],
      [
        'ask',
        'Ask what’s missing',
        'Hi Daniel, we build online shops, and we’d like to hear more about yours. We usually need three weeks’ notice, so Monday may be too soon. We’ll check what’s possible and come back to you. Do you already have photos of the 40 products?',
      ],
    ],
  },
  {
    name: 'Priya Raman',
    at: '6:20 am',
    words: [
      ['fits', 'A full rebrand'],
      ': logo, website and packaging. We have ',
      ['check', 'around ₹20,000 for everything'],
      '.',
    ],
    found: [
      ['fits', 'Work you do'],
      ['check', 'Well below your usual budget'],
    ],
    ways: [
      [
        'small',
        'Offer a smaller start',
        'Hi Priya, ₹20,000 wouldn’t cover a full rebrand with us, and we’d rather tell you that now. We could start with one part, such as the logo, and work out a price for that. What do you need most right now?',
      ],
      [
        'no',
        'Say no kindly',
        'Hi Priya, thank you for telling us about the rebrand. ₹20,000 wouldn’t cover a full one with us, so we’re not the right studio for it. We hope you find someone who suits you.',
      ],
    ],
  },
];

const signs: Record<Sign, string> = {
  fits: 'm3.5 8.5 3 3 6-7',
  check: 'M8 3.5V9M8 12v.1',
  asks: 'M5.7 6c.3-3 4.9-2.8 4.6.1C10.1 7.7 8 7.7 8 9.4M8 12.3v.1',
  missing: 'M4.5 8h7',
};
const icons: Record<Icon, string> = {
  ask: '<path d="M4 5.5h16v11H11l-4.5 3.5v-3.5H4z"/><path d="M10 9.2c.2-2.2 4.2-2 4 .2-.1 1.3-2 1.3-2 2.7M12 14.2v.1"/>',
  call: '<path d="M7 4.5 9.8 4l1.5 4-2 1.5c1 2.2 2.5 3.8 4.8 5l1.7-2 3.9 1.7-.6 3c-.2 1-1 1.7-2 1.6C10.5 18.3 5.5 13 5.2 6.6 5.2 5.5 6 4.7 7 4.5z"/>',
  small:
    '<path d="M4 19.5h16M9.5 19.5v-9H14v9M14 19.5v-14h4.5v14"/><path d="M5.5 14.5h4v5h-4z" fill="currentColor"/>',
  no: '<circle cx="12" cy="12" r="8"/><path d="M8.5 13.5c1.8 2 5.2 2 7 0M9 9.5v.1M15 9.5v.1"/>',
  own: '<path d="M5 19l1-4L15.5 5.5l3 3L9 18z"/>',
};
const line = (d: string) =>
  `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`;
const tick = line(signs.fits);
const outcomes: Record<Outcome, string> = {
  Sent: 'Replied',
  Later: 'Tomorrow',
  Done: 'Done',
};
const notes: Record<Outcome, (name: string) => string> = {
  Sent: (name) => `Reply sent to ${name}, in this example.`,
  Later: (name) => `${name} comes back tomorrow at 9:00.`,
  Done: (name) => `${name} is marked as done.`,
};
const firstName = (i: number) => people[i].name.split(' ')[0];
const initials = (i: number) =>
  people[i].name
    .split(' ')
    .map((word) => word[0])
    .join('');

/** How long all three took, while that is still a number worth showing. */
function timeTaken(ms: number) {
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (seconds < 90) return `${seconds} second${seconds === 1 ? '' : 's'}`;
  if (seconds < 600) return `${Math.round(seconds / 60)} minutes`;
  return null;
}

function wayButton([icon, label]: readonly [Icon, string], n: number) {
  const note = ['Vicky’s pick', 'Or this'][n];
  return `<button type="button" data-way="${n}"><svg viewBox="0 0 24 24" aria-hidden="true">${icons[icon]}</svg><span><b>${label}</b>${note ? `<small>${note}</small>` : ''}</span></button>`;
}
const ownWay = wayButton(['own', 'Your version'], 2);

// What a visitor types is only ever set as the text box's value, never as HTML.
function personHtml(person: Person, hasOwn: boolean) {
  const words = person.words
    .map((part) =>
      typeof part === 'string'
        ? part
        : `<mark class="${part[0]}">${part[1]}</mark>`,
    )
    .join('');
  const found = person.found
    .map(
      ([sign, text]) =>
        `<li class="${sign}"><i>${line(signs[sign])}</i>${text}</li>`,
    )
    .join('');
  const ways = person.ways.map(([icon, label], n) =>
    wayButton([icon, label], n),
  );
  return `<article>
  <div class="words">
    <h3 tabindex="-1">${person.name}</h3>
    <p class="fine">Answered your form at ${person.at}</p>
    <blockquote>${words}</blockquote>
    <ul>${found}</ul>
  </div>
  <div class="do">
    <h4 id="ask-you">What would you do?</h4>
    <div class="ways" role="group" aria-labelledby="ask-you">${ways.join('')}${hasOwn ? ownWay : ''}</div>
    <label for="reply">Your reply <span>Change any word</span></label>
    <textarea id="reply" rows="6" spellcheck="false" autocomplete="off"></textarea>
    <div class="act">
      <button class="btn" type="button" data-do="Sent">Send reply</button>
      <button class="btn quiet" type="button" data-do="Later">Later</button>
      <button class="btn quiet" type="button" data-do="Done">Done</button>
    </div>
  </div>
</article>`;
}
function endHtml(ms: number) {
  const took = timeTaken(ms);
  return `<div class="all">
  <h3 tabindex="-1">${took ? `3 clients.<br>${took}.` : 'That’s everyone.'}</h3>
  <div>
    <a class="btn" href="/start">Build your form ${line('M3 8h10M9 4l4 4-4 4')}</a>
    <button class="btn quiet" type="button" data-again>Try again</button>
  </div>
</div>`;
}

const OUT = 'cubic-bezier(.23,1,.32,1)';
/** The real page gives ten seconds to undo, so the example does too. */
const UNDO = 10_000;

export function startDemo() {
  const desk = $('#desk');
  const queue = $('#queue');
  const stage = $('#stage');
  const toast = $('#toast');
  const reply = () => $<HTMLTextAreaElement>('#reply', stage);
  let waiting: number[] = [];
  let sent: (Outcome | undefined)[] = [];
  let drafts: { reply: string; own: string }[] = [];
  let began = 0;
  let hush = 0;
  let busy = false;

  function reset() {
    waiting = people.map((_, i) => i);
    sent = [];
    drafts = people.map((person) => ({ reply: person.ways[0][2], own: '' }));
    began = 0;
  }
  // The clock starts with the visitor's first touch, so the time is theirs.
  for (const type of ['pointerdown', 'keydown'])
    desk.addEventListener(type, () => {
      began ||= Date.now();
    });

  const option = (n: number) =>
    n < 2 ? people[waiting[0]].ways[n][2] : drafts[waiting[0]].own;
  function mark() {
    const text = reply().value;
    $$('[data-way]', stage).forEach((way) =>
      way.setAttribute(
        'aria-pressed',
        String(option(Number(way.dataset.way)) === text),
      ),
    );
  }
  function draw() {
    queue.innerHTML = people
      .map((_, i) => {
        const outcome = sent[i];
        const now = waiting[0] === i;
        const state = outcome
          ? 'class="over" disabled'
          : now
            ? 'class="now" aria-current="true"'
            : '';
        return `<li><button type="button" data-open="${i}" ${state}><i class="face" aria-hidden="true">${outcome ? tick : initials(i)}</i><b>${firstName(i)}</b>${outcome ? `<span>${outcomes[outcome]}</span>` : ''}</button></li>`;
      })
      .join('');
    if (!waiting.length) {
      stage.innerHTML = endHtml(Date.now() - began);
      return;
    }
    const draft = drafts[waiting[0]];
    stage.innerHTML = personHtml(people[waiting[0]], draft.own !== '');
    reply().value = draft.reply;
    mark();
  }

  function say(text: string, undo?: () => void) {
    clearTimeout(hush);
    const note = document.createElement('span');
    note.textContent = text;
    const parts: Node[] = [note];
    if (undo) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Undo';
      button.addEventListener('click', undo);
      parts.push(button, document.createElement('i'));
    }
    toast.replaceChildren(...parts);
    toast.classList.add('up');
    hush = window.setTimeout(() => toast.classList.remove('up'), UNDO);
  }
  /** Slides one person away and the next one in from the other side. */
  function change(move: () => void, side = -1, delay = 0) {
    if (busy) return;
    function next() {
      move();
      draw();
      // On a phone the reply is a screen below the name: go back up to the
      // new person, or the next reply is to someone not yet read about.
      const name = $('h3', stage);
      if (name.getBoundingClientRect().top < 0)
        stage.scrollIntoView({ block: 'start' });
      name.focus({ preventScroll: true });
      busy = false;
    }
    const leaving = stage.firstElementChild;
    if (calm.matches || !leaving) {
      next();
      return;
    }
    busy = true;
    leaving.animate(
      [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: `translateX(${side * 48}px)` },
      ],
      { duration: 200, delay, easing: OUT, fill: 'forwards' },
    ).onfinish = () => {
      next();
      stage.firstElementChild?.animate(
        [
          { opacity: 0, transform: `translateX(${side * -48}px)` },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 420, easing: OUT },
      );
    };
  }

  function choose(n: number) {
    reply().value = option(n);
    mark();
    if (!calm.matches)
      reply().animate(
        [
          { opacity: 0.2, transform: 'translateY(6px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 260, easing: OUT },
      );
  }
  function finish(outcome: Outcome, button: HTMLElement) {
    const i = waiting[0];
    if (outcome === 'Sent' && !reply().value.trim()) {
      say('Write a reply first.');
      reply().focus();
      return;
    }
    drafts[i].reply = reply().value;
    if (outcome === 'Sent') {
      button.classList.add('went');
      button.innerHTML = `${tick}Sent`;
    }
    change(
      () => {
        waiting = waiting.slice(1);
        sent[i] = outcome;
      },
      -1,
      outcome === 'Sent' ? 340 : 0,
    );
    say(notes[outcome](firstName(i)), () => {
      if (busy) return;
      toast.classList.remove('up');
      change(() => {
        sent[i] = undefined;
        waiting = [i, ...waiting.filter((other) => other !== i)];
      }, 1);
    });
  }

  stage.addEventListener('input', () => {
    const text = reply().value;
    const draft = drafts[waiting[0]];
    // Trying another step never loses what someone typed.
    if (!people[waiting[0]].ways.some((way) => way[2] === text))
      draft.own = text;
    if (draft.own && $$('[data-way]', stage).length < 3)
      $('.ways', stage).insertAdjacentHTML('beforeend', ownWay);
    mark();
  });
  stage.addEventListener('click', ({ target }) => {
    const button =
      target instanceof Element && target.closest<HTMLElement>('button');
    if (!button || busy) return;
    if (button.dataset.way) choose(Number(button.dataset.way));
    else if (button.dataset.do) finish(button.dataset.do as Outcome, button);
    else {
      toast.classList.remove('up');
      change(reset);
    }
  });
  queue.addEventListener('click', ({ target }) => {
    const button =
      target instanceof Element && target.closest<HTMLElement>('[data-open]');
    if (!button || busy) return;
    const i = Number(button.dataset.open);
    if (i === waiting[0]) return;
    drafts[waiting[0]].reply = reply().value;
    change(
      () => {
        const others = waiting.filter((other) => other !== i);
        waiting = [i, ...others.sort((a, b) => a - b)];
      },
      i > waiting[0] ? -1 : 1,
    );
  });
  reset();
  draw();
}
