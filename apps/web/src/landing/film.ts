import { $, $$, calm } from './dom';

/* One enquiry in sixteen seconds. Every part is one animation as long as the
   whole film, so play, pause and jump only move a single clock. */
const END = 16400;
const starts = [0, 2500, 5900, 9500, 11900];
/** A finished moment of each scene, shown when motion is reduced. */
const poses = [2200, 5300, 9000, 11500, 15600];
const OUT = 'cubic-bezier(.23,1,.32,1)';
const MOVE = 'cubic-bezier(.77,0,.175,1)';
const POP = 'cubic-bezier(.34,1.36,.64,1)';
/** Milliseconds, opacity, transform, and the easing to the next stop. */
type Stop = [ms: number, opacity: number, transform?: string, easing?: string];

export function startFilm() {
  const film = $('#film');
  const marks = $$('[data-scene]', film);
  const hold = $('#hold');
  const one = (selector: string) => $(selector, film);
  const all = (selector: string) => $$(selector, film);
  let parts: Animation[] = [];

  // Twenty-one days, of which the client leaves four.
  one('.days').innerHTML =
    '<i class="got"><b></b></i>'.repeat(4) + '<i></i>'.repeat(17);
  // Each word of the reply arrives by itself.
  const message = one('.msg');
  const words = (message.textContent ?? '').trim().split(/\s+/);
  message.replaceChildren(
    ...words.flatMap((word) => {
      const span = document.createElement('span');
      span.textContent = word;
      return [span, ' '];
    }),
  );

  function cue(el: HTMLElement, ...stops: Stop[]) {
    const frames = stops.map(
      ([ms, opacity, transform = 'none', easing = 'linear']) => ({
        offset: ms / END,
        opacity,
        transform,
        easing,
      }),
    );
    const first = frames[0];
    const last = frames[frames.length - 1];
    if (first.offset > 0)
      frames.unshift({ ...first, offset: 0, easing: 'linear' });
    if (last.offset < 1) frames.push({ ...last, offset: 1 });
    const part = el.animate(frames, {
      duration: END,
      iterations: Infinity,
      fill: 'both',
    });
    part.pause();
    parts.push(part);
  }
  function enter(
    el: HTMLElement,
    at: number,
    gone: number,
    from: string,
    to: string,
    easing = OUT,
  ) {
    cue(
      el,
      [at, 0, from, easing],
      [at + 460, 1],
      [gone, 1, 'none', OUT],
      [gone + 220, 0, to],
    );
  }

  function build() {
    const time = parts[0]?.currentTime ?? 0;
    const moving = parts[0]?.playState === 'running';
    parts.forEach((part) => part.cancel());
    parts = [];
    /** The move that puts the middle of one element on the middle of another. */
    function gap(from: HTMLElement, to: HTMLElement) {
      const a = from.getBoundingClientRect();
      const b = to.getBoundingClientRect();
      const x = b.left + b.width / 2 - a.left - a.width / 2;
      const y = b.top + b.height / 2 - a.top - a.height / 2;
      return `translate(${x}px, ${y}px)`;
    }

    // The background is the first part, so there is always a clock to read.
    cue(
      one('.blue'),
      [starts[2] - 300, 0, 'none', 'ease'],
      [starts[2] + 700, 1],
      [END - 260, 1, 'none', 'ease'],
      [END, 0],
    );
    all('.cap').forEach((el, i) =>
      enter(
        el,
        starts[i] + (i ? 120 : 0),
        (starts[i + 1] ?? END - 40) - 200,
        'translateY(60%)',
        'translateY(-40%)',
      ),
    );
    all('.fill').forEach((el, i) =>
      cue(
        el,
        [starts[i], 1, 'scaleX(0)'],
        [starts[i + 1] ?? END, 1, 'scaleX(1)'],
      ),
    );

    // 1. A message, and your link.
    enter(
      one('.hi'),
      260,
      2150,
      'translateY(30px) scale(.92)',
      'translateY(-24px)',
      POP,
    );
    const link = one('.link');
    const form = one('.form-card');
    cue(
      link,
      [1150, 0, 'translateY(30px) scale(.92)', POP],
      [1560, 1],
      [1960, 1, 'none', OUT],
      [2060, 1, 'scale(.95)', OUT],
      [2200, 1, 'scale(1.03)', OUT],
      [2420, 0, `${gap(link, form)} scale(1.25)`],
    );

    // 2. The link opens into the form. Each answer drops out of it.
    cue(
      form,
      [2180, 0, `${gap(form, link)} scale(.55)`, OUT],
      [2760, 1],
      [5760, 1, 'none', OUT],
      [6060, 0, 'scale(.9)'],
    );
    const asks = [2620, 3640, 4640, 5640];
    const away = 'translateY(-34px) scale(.94)';
    all('.q').forEach((question, i) => {
      const at = asks[i];
      const next = asks[i + 1];
      const picked = $('.pick', question);
      const last = i === 2;
      cue(
        question,
        [at, i ? 0 : 1, i ? 'translateX(44px)' : 'none', OUT],
        [at + 300, 1],
        [next - (last ? 0 : 60), 1, 'none', OUT],
        [
          next + (last ? 1 : 130),
          last ? 1 : 0,
          last ? 'none' : 'translateX(-44px)',
        ],
      );
      cue($('.on', picked), [at + 480, 0, 'none', OUT], [at + 600, 1]);
      cue(
        all('.steps-bar i')[i],
        [at + 480, 1, 'scaleX(0)', OUT],
        [at + 860, 1, 'scaleX(1)'],
      );

      // 3. The same answers become the headings of the graphs.
      const chip = all('.chip')[i];
      const rest = gap(chip, all('.park span')[i]);
      const go = starts[2] + 40 + i * 70;
      cue(
        chip,
        [at + 600, 0, `${gap(chip, picked)} scale(.9)`, OUT],
        [at + 660, 1, `${gap(chip, picked)} scale(1)`, MOVE],
        [at + 1040, 1, rest],
        [go, 1, rest, MOVE],
        [go + 560, 1],
        [9260, 1, 'none', OUT],
        [9500, 0, away],
      );
      cue(
        all('.graph')[i],
        [go + 240, 0, 'translateY(46px)', OUT],
        [go + 760, 1],
        [9260, 1, 'none', OUT],
        [9500, 0, away],
      );
      cue(
        all('.verdict')[i],
        [7350 + i * 360, 0, 'scale(.7)', POP],
        [7700 + i * 360, 1],
      );
    });
    cue(one('.match'), [6950, 0, 'none', OUT], [7200, 1]);
    cue(one('.band'), [6900, 1, 'scaleX(0)', OUT], [7450, 1, 'scaleX(1)']);
    cue(one('.pin'), [7250, 0, 'translateY(-54px)', POP], [7680, 1]);
    all('.days i').forEach((day, i) =>
      cue(day, [6880 + i * 26, 0, 'scale(.5)', OUT], [7160 + i * 26, 1]),
    );
    all('.days b').forEach((day, i) =>
      cue(day, [7640 + i * 80, 0, 'none', OUT], [7800 + i * 80, 1]),
    );

    // 4. Five steps, one light. It runs along them and stops.
    const won = 2;
    const run = [0, 1, 2, 3, 4, 3];
    const grown = innerWidth > 760 ? 'scale(1.1)' : 'scale(1.03)';
    all('.tile').forEach((tile, i) => {
      const at = 9340 + i * 50;
      const arrive: Stop[] = [
        [at, 0, 'translateY(40px)', OUT],
        [at + 420, 1],
      ];
      if (i === won)
        cue(
          tile,
          ...arrive,
          [10960, 1, 'none', POP],
          [11300, 1, grown],
          [11740, 1, grown, MOVE],
          [12200, 0, `${gap(tile, one('.step-chip'))} scale(.4)`],
        );
      else
        cue(
          tile,
          ...arrive,
          [11050, 1, 'none', OUT],
          [11300, 0.32, 'scale(.94)'],
          [11740, 0.32, 'scale(.94)', OUT],
          [11900, 0, 'scale(.9)'],
        );
      const lights = run.flatMap((n, k): Stop[] => {
        const hit = 10080 + k * 130;
        return n === i
          ? [
              [hit, 0, 'none', OUT],
              [hit + 50, 1, 'none', OUT],
              [hit + 230, 0],
            ]
          : [];
      });
      if (i === won) lights.push([10860, 0, 'none', OUT], [10980, 1]);
      cue($('.on', tile), ...lights);
    });

    // 5. The message writes itself. You press Send.
    cue(
      one('.reply'),
      [11860, 0, 'translateY(60px) scale(.96)', OUT],
      [12400, 1],
      [END - 260, 1, 'none', OUT],
      [END - 20, 0, 'translateY(-18px)'],
    );
    all('.msg span').forEach((word, i) =>
      cue(
        word,
        [12350 + i * 24, 0, 'translateY(6px)', OUT],
        [12560 + i * 24, 1],
      ),
    );
    cue(
      one('.hand'),
      [13450, 0, 'translate(120px, 90px)', OUT],
      [13650, 1, 'translate(90px, 68px)', MOVE],
      [14150, 1],
      [14250, 1, 'scale(.86)', OUT],
      [14420, 1],
      [14700, 1, 'none', OUT],
      [15000, 0, 'translate(30px, 40px)'],
    );
    cue(
      one('.send'),
      [14170, 1, 'none', OUT],
      [14250, 1, 'scale(.95)', OUT],
      [14420, 1],
    );
    cue(one('.sent'), [14260, 0, 'none', OUT], [14400, 1]);
    cue(one('.undo'), [14480, 0, 'translateX(-14px)', OUT], [14820, 1]);

    parts.forEach((part) => {
      part.currentTime = time;
      if (moving) part.play();
    });
    film.classList.add('built');
  }

  let wanted = !calm.matches;
  let inView = false;
  let showing = -1;
  function sync() {
    const go = wanted && inView && !document.hidden;
    parts.forEach((part) => (go ? part.play() : part.pause()));
    hold.setAttribute('aria-label', wanted ? 'Pause' : 'Play');
    film.classList.toggle('held', !wanted);
  }
  function seek(ms: number) {
    parts.forEach((part) => {
      part.currentTime = ms;
    });
  }
  function tell() {
    const now = Number(parts[0].currentTime ?? 0) % END;
    const scene = starts.filter((start) => now >= start).length - 1;
    if (scene === showing) return;
    showing = scene;
    marks.forEach((mark, i) => {
      if (i === scene) mark.setAttribute('aria-current', 'step');
      else mark.removeAttribute('aria-current');
    });
  }
  hold.addEventListener('click', () => {
    wanted = !wanted;
    sync();
  });
  marks.forEach((mark, i) =>
    mark.addEventListener('click', () => {
      seek(calm.matches ? poses[i] : starts[i]);
      if (!calm.matches) {
        wanted = true;
        sync();
      }
      tell();
    }),
  );

  void document.fonts.ready.then(() => {
    build();
    hold.hidden = calm.matches;
    if (calm.matches) seek(poses[2]);
    tell();
    let width = innerWidth;
    addEventListener('resize', () => {
      if (innerWidth === width) return;
      width = innerWidth;
      build();
      sync();
    });
    document.addEventListener('visibilitychange', sync);
    new IntersectionObserver(
      ([entry]) => {
        inView = entry.isIntersecting;
        sync();
      },
      { threshold: 0.35 },
    ).observe(film);
    setInterval(() => {
      if (inView) tell();
    }, 200);
  });
}
