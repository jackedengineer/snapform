import { $, $$, calm } from './dom';

/* The dashboard stays in view while you scroll past it, and a camera moves to
   one part at a time. Only the window's transform changes. */
const targets = [null, '.w-say', '.w-card', '.w-kept', null];

export function startBoard() {
  const board = $('#board');
  const panel = $('.panel', board);
  const view = $('.view', board);
  const win = $('#win');
  const says = $$('[data-say]', board);
  const stops = $$('[data-stop]', board);
  let at = -1;

  // Where a part sits inside the window, whatever the camera is doing.
  function place(part: HTMLElement) {
    let x = 0;
    let y = 0;
    let el: Element | null = part;
    while (el instanceof HTMLElement && el !== win) {
      x += el.offsetLeft;
      y += el.offsetTop;
      el = el.offsetParent;
    }
    return { x, y, w: part.offsetWidth, h: part.offsetHeight };
  }
  function aim() {
    const target = targets[at];
    const W = view.clientWidth;
    const H = view.clientHeight;
    const small = innerWidth <= 760;
    const edge = small ? 16 : 40;
    const part = target
      ? place($(target, win))
      : { x: 0, y: 0, w: win.offsetWidth, h: win.offsetHeight };
    // The whole page is taller than the view at a readable size, so it is
    // shown from the top, as it opens.
    const fromTop = !target;
    const most = small ? 1.1 : target ? 1.5 : 1;
    const wide = (W - edge * 2) / part.w;
    const tall = (H - (target ? 56 : 28)) / part.h;
    const scale = Math.min(wide, fromTop ? wide : tall, most);
    const x = W / 2 - (part.x + part.w / 2) * scale;
    const y = fromTop ? 20 : H / 2 - (part.y + part.h / 2) * scale;
    win.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  }
  function show(next: number) {
    if (next === at) return;
    at = next;
    win.dataset.at = String(at);
    says.forEach((el, i) => {
      el.classList.toggle('shown', i === at);
      el.classList.toggle('past', i < at);
    });
    stops.forEach((stop, i) => {
      if (i === at) stop.setAttribute('aria-current', 'step');
      else stop.removeAttribute('aria-current');
    });
    aim();
  }

  // On a very short screen the panel does not stay in view, so only the
  // buttons move it.
  const travel = () => board.offsetHeight - panel.offsetHeight;
  const pinned = () => travel() >= 100;
  function follow() {
    if (!pinned()) {
      if (at < 0) show(0);
      return;
    }
    const top = parseFloat(getComputedStyle(panel).top);
    const passed = (top - board.getBoundingClientRect().top) / travel();
    const stop = Math.floor(passed * targets.length);
    show(Math.min(targets.length - 1, Math.max(0, stop)));
  }
  stops.forEach((stop, i) =>
    stop.addEventListener('click', () => {
      if (!pinned()) {
        show(i);
        return;
      }
      const start = scrollY + board.getBoundingClientRect().top;
      scrollTo({
        top: start + (travel() * (i + 0.5)) / targets.length,
        behavior: calm.matches ? 'instant' : 'smooth',
      });
    }),
  );
  let due = false;
  addEventListener(
    'scroll',
    () => {
      if (due) return;
      due = true;
      requestAnimationFrame(() => {
        due = false;
        follow();
      });
    },
    { passive: true },
  );
  addEventListener('resize', () => {
    follow();
    aim();
  });
  void document.fonts.ready.then(() => {
    follow();
    aim();
    // The first position is set without moving.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => board.classList.add('moves')),
    );
  });
}
