// Two questions of a board trading places in the editor. The points stay with the squares, so every row keeps its value.
import { isEmptySlide, slidesOf } from '/shared/board.js';

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const commas = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ',');

/** Where a title says what it's worth: "History for 200", "200 points", "$200: Rivers". Null for other numbers in it. */
function findValue(line, value) {
  if (line.includes('?')) return null;
  const n = value >= 1000 ? `(?:${value}|${escape(commas(value))})` : String(value);
  const unit = '(?:\\s*(?:points?|pts?|p))?';
  const found = new RegExp(`(?<![\\d.,])${n}(?=${unit}[\\s.!)\\]*]*$)`, 'i').exec(line) ?? new RegExp(`(?<=^[\\s$€£(\\[]*)${n}(?=\\s*(?:points?\\b|pts?\\b|[:|)\\]]|[–—-]\\s))`, 'i').exec(line);
  return found && { at: found.index, old: found[0] };
}

/** The lines that can be a slide's title, each as { text, put(text, spot) }. */
function titles(slide) {
  if (slide.layout !== 'free') {
    const lines = slide.text.split('\n');
    const n = lines.findIndex((x) => x.trim());
    return n < 0 ? [] : [{ text: lines[n], put(next) { lines[n] = next; slide.text = lines.join('\n'); } }];
  }
  const lineOf = (o) => o.paras.find((p) => p.runs.some((r) => r.t.trim()));
  const boxes = slide.objs.filter((o) => o.type === 'box' && lineOf(o)).sort((a, b) => a.y - b.y);
  // At the top, where a title and its points can be two boxes
  return boxes.filter((o, i) => i === 0 || o.y + o.h / 2 < 180).map((o) => {
    const { runs } = lineOf(o);
    return {
      text: runs.map((r) => r.t).join(''),
      /** The number can be cut in pieces that look different. The new one goes where the old one began. */
      put(_, { at, old }, now) {
        let from = 0;
        let written = false;
        for (const run of runs) {
          const [a, b] = [Math.max(0, at - from), Math.min(run.t.length, at + old.length - from)];
          from += run.t.length;
          if (b <= a) continue;
          run.t = run.t.slice(0, a) + (written ? '' : now) + run.t.slice(b);
          written = true;
        }
      },
    };
  });
}
/** Whether there's more on the slide than its title. */
const hasMore = (slide) => (slide.layout === 'free' ? slide.objs.length > 1 || Boolean(slide.bgMedia) : Boolean(slide.media) || slide.text.trim().includes('\n'));

/** Changes the old value in the titles of a question's slides. Returns the new titles. */
function retitle(clue, old, value, category) {
  const changed = [];
  const known = new Set();
  const name = category.trim().toLowerCase();
  for (const side of ['question', 'answer']) {
    const slides = slidesOf(clue, side).filter((x) => !isEmptySlide(x));
    for (const slide of slides) {
      for (const title of titles(slide)) {
        const spot = findValue(title.text, old);
        const named = Boolean(name) && title.text.toLowerCase().includes(name);
        // A number alone can be the question or the answer itself. In an answer it's only a title if the question has the same one
        if (!spot || !(named || (side === 'question' ? slides.length > 1 || hasMore(slide) : known.has(title.text.trim())))) continue;
        known.add(title.text.trim());
        const now = spot.old.includes(',') ? commas(value) : String(value);
        const next = title.text.slice(0, spot.at) + now + title.text.slice(spot.at + spot.old.length);
        title.put(next, spot, now);
        if (!changed.includes(next.trim())) changed.push(next.trim());
      }
    }
  }
  return changed;
}

/** Swaps the questions in squares `a` and `b`, each { c, r }. Returns the titles that changed. */
export function swapClues(categories, a, b) {
  const [one, two] = [categories[a.c], categories[b.c]];
  const [first, second] = [one.clues[a.r], two.clues[b.r]];
  const [from, to] = [first.value, second.value];
  one.clues[a.r] = second;
  two.clues[b.r] = first;
  [first.value, second.value] = [to, from];
  return from === to ? [] : [...retitle(first, from, to, one.name), ...retitle(second, to, from, two.name)];
}

const HOLD = 350; // ms a finger rests on a square before it comes along. Shorter, and the page wouldn't scroll
const SLACK = 7;

/** Lets the squares of a grid (`cell`, with data-at) be dragged onto each other. `done(from, to)` gets their `data-at`. */
export function swappable(grid, cell, done) {
  let stop = null;
  // Only once a square has come along: before that, a finger scrolls the page
  let carrying = false;
  grid.addEventListener('touchmove', (event) => { if (carrying) event.preventDefault(); }, { passive: false });
  grid.addEventListener('contextmenu', (event) => { if (carrying || stop?.touch) event.preventDefault(); });
  grid.addEventListener('pointerdown', (event) => {
    const el = event.target.closest(cell);
    if (!el || event.button !== 0 || !event.isPrimary) return;
    stop?.();
    const touch = event.pointerType === 'touch';
    const { clientX: x0, clientY: y0, pointerId } = event;
    let [x, y, ghost, onto, frame, timer] = [x0, y0, null, null, 0, 0];
    const leaving = new AbortController();
    const listen = (type, work) => addEventListener(type, work, { signal: leaving.signal, capture: true });

    function lift() {
      const box = el.getBoundingClientRect();
      ghost = el.cloneNode(true);
      ghost.classList.add('ghost');
      ghost.setAttribute('aria-hidden', 'true');
      Object.assign(ghost.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
      document.body.append(ghost);
      el.classList.add('lifted');
      carrying = true;
      follow();
    }
    /** Every screen refresh, so it goes on scrolling while held at an edge. */
    function follow() {
      ghost.style.translate = `${x - x0}px ${y - y0}px`;
      if (y < 70) scrollBy(0, -12); else if (y > innerHeight - 70) scrollBy(0, 12);
      const wide = grid.parentElement.getBoundingClientRect();
      if (x < wide.left + 40) grid.parentElement.scrollBy(-12, 0); else if (x > wide.right - 40) grid.parentElement.scrollBy(12, 0);
      const under = document.elementFromPoint(x, y)?.closest(cell);
      const next = under && under !== el && grid.contains(under) ? under : null;
      if (next !== onto) { onto?.classList.remove('onto'); next?.classList.add('onto'); onto = next; }
      frame = requestAnimationFrame(follow);
    }
    stop = () => {
      stop = null;
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      leaving.abort();
      ghost?.remove();
      el.classList.remove('lifted');
      onto?.classList.remove('onto');
      carrying = false;
    };
    stop.touch = touch;
    if (touch) timer = setTimeout(lift, HOLD);
    listen('pointermove', (ev) => {
      if (ev.pointerId !== pointerId) return;
      [x, y] = [ev.clientX, ev.clientY];
      if (ghost || Math.hypot(x - x0, y - y0) < SLACK) return;
      if (touch) stop(); else lift();
    });
    listen('pointerup', (ev) => {
      if (ev.pointerId !== pointerId) return;
      if (ghost) {
        [x, y] = [ev.clientX, ev.clientY];
        cancelAnimationFrame(frame);
        follow();
        // The click that comes after this isn't one to open a question
        const swallow = (click) => { click.preventDefault(); click.stopPropagation(); };
        addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => removeEventListener('click', swallow, { capture: true }), 50);
      }
      const to = el.isConnected && onto?.isConnected ? onto : null;
      stop();
      if (to) done(el.dataset.at, to.dataset.at);
    });
    listen('pointercancel', (ev) => { if (ev.pointerId === pointerId) stop(); });
    listen('keydown', (ev) => { if (ghost && ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); stop(); } });
    listen('blur', (ev) => { if (ev.target === window) stop(); });
  });
}
