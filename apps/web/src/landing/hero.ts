import { $, $$, calm } from './dom';

/* One night on a slider. Four skies are stacked and only their opacity
   changes. The light follows the handle. All times are minutes after 9:40 pm. */
const NIGHT = 625;
const START = 21 * 60 + 40;
const arrivals = [32, 235, 520];
const names = ['Farah', 'Daniel', 'Priya'];
/** How long each person takes to answer. */
const READ = 5;

/* The night plays once by itself, slowing down when someone writes:
   milliseconds into the show, minutes into the night. */
const beats = [
  [0, 8],
  [300, 32],
  [1100, 36],
  [1500, 60],
  [2150, 235],
  [2900, 239],
  [3250, 262],
  [4000, 520],
  [4700, 524],
  [5050, 545],
  [6000, 625],
] as const;
const END = 6000;

function minuteAt(ms: number) {
  const i = beats.findIndex(([t]) => t >= ms);
  if (i < 0) return NIGHT;
  if (i === 0) return beats[0][1];
  const [t0, m0] = beats[i - 1];
  const [t1, m1] = beats[i];
  return m0 + ((m1 - m0) * (ms - t0)) / (t1 - t0);
}
function ramp(x: number, from: number, to: number) {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
}
function clock(minute: number) {
  const t = (START + Math.round(minute)) % 1440;
  const h = Math.floor(t / 60);
  return `${h % 12 || 12}:${String(t % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

export function startHero() {
  const hero = $('#hero');
  const hour = $<HTMLInputElement>('#hour');
  const light = $('#light');
  const track = $('.track');
  const time = $('#time');
  const mood = $('#mood');
  const play = $('#play');
  const [early, dawn, day] = ['.early', '.dawn', '.day'].map((s) => $(s, hero));
  const cards = $$('#arrivals li');
  let width = 0;

  function show(minute: number) {
    const p = minute / NIGHT;
    early.style.opacity = String(ramp(p, 0.4, 0.7));
    dawn.style.opacity = String(ramp(p, 0.64, 0.86));
    // Between blue and day there is a moment when neither white nor black text
    // reads well, so the sky steps over it.
    const bright = ramp(p, 0.82, 1);
    const lit = bright > 0.25;
    day.style.opacity = String(
      lit ? Math.max(bright, 0.4) : Math.min(bright, 0.03),
    );
    light.style.opacity = String(lit ? 1 : 0.36 - 0.26 * ramp(p, 0.4, 0.72));
    light.style.transform = `translate3d(${22 + p * (width - 44)}px, 0, 0) scale(${0.55 + p * 0.75})`;
    hero.classList.toggle('lit', lit);
    cards.forEach((card, i) => {
      card.classList.toggle('here', minute >= arrivals[i]);
      card.classList.toggle('ready', minute >= arrivals[i] + READ);
    });
    const ready = arrivals.filter((a) => minute >= a + READ).length;
    const steps = `${ready} next ${ready === 1 ? 'step is' : 'steps are'} ready.`;
    const asking = arrivals.findIndex((a) => minute >= a && minute < a + READ);
    let text = 'You’re done for the day.';
    if (asking >= 0) text = `${names[asking]} is filling in your form.`;
    else if (lit) text = `Good morning. ${steps}`;
    else if (ready) text = `You’re asleep. ${steps}`;
    time.textContent = clock(minute);
    if (mood.textContent !== text) mood.textContent = text;
    hour.setAttribute('aria-valuetext', `${clock(minute)}. ${text}`);
  }
  function measure() {
    width = track.clientWidth;
    const top =
      track.getBoundingClientRect().top - hero.getBoundingClientRect().top;
    light.style.top = `${top + 28}px`;
    show(Number(hour.value));
  }

  let frame = 0;
  let from = 0;
  let spent = 0;
  let eased = 0;
  function run(now: number) {
    spent = now - from;
    eased += (minuteAt(spent) - eased) * 0.13;
    const done = spent > END && NIGHT - eased < 1;
    const minute = done ? NIGHT : eased;
    hour.value = String(minute);
    show(minute);
    if (done) {
      frame = 0;
      spent = 0;
      play.textContent = 'Play the night again';
    } else frame = requestAnimationFrame(run);
  }
  function pause() {
    cancelAnimationFrame(frame);
    frame = 0;
  }
  function start() {
    if (!spent) eased = 0;
    from = performance.now() - spent;
    play.textContent = 'Pause';
    frame = requestAnimationFrame(run);
  }
  play.addEventListener('click', () => {
    if (frame) {
      pause();
      play.textContent = 'Play';
    } else start();
  });
  hour.addEventListener('input', () => {
    pause();
    spent = 0;
    play.textContent = 'Play the night again';
    show(Number(hour.value));
  });
  addEventListener('resize', measure);
  measure();
  if (calm.matches) return;

  play.hidden = false;
  hero.classList.add('jump');
  hour.value = '0';
  show(0);
  void hero.offsetWidth; // Apply the first moment of the night without fading.
  hero.classList.remove('jump');
  void document.fonts.ready.then(() =>
    setTimeout(() => {
      if (hour.value === '0' && !frame) start();
    }, 250),
  );
}
