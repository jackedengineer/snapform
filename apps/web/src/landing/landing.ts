import { $$ } from './dom';
import { startHero } from './hero';
import { startFilm } from './film';
import { startBoard } from './board';
import { startDemo } from './demo';

// Shows the parts that only work with a script (see base.css).
document.documentElement.classList.add('js');
startHero();
startFilm();
startBoard();
startDemo();

/* The setup drawings move once, when they come into view. */
const seen = new IntersectionObserver(
  (entries) => {
    for (const { isIntersecting, target } of entries)
      if (isIntersecting) {
        target.classList.add('seen');
        seen.unobserve(target);
      }
  },
  { threshold: 0.3 },
);
$$('[data-look]').forEach((el) => seen.observe(el));
