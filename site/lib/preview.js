// The board's maker sees a question the way players do, one click at a time, before any game.
import { NUMBERS } from '/shared/board.js';
import { itemsOf, slidesOf } from '/shared/board.js';
import { atStep, stepsOf } from '/shared/free.js';
import { h, paint } from './dom.js';
import { makeOrder } from './order.js';
import { makeSlide } from './slide.js';
import { categoryLook, makeOptions } from './stage.js';

/** `ask(way)` gives { clue, name, hue, value } to show: 0 for the one that's open, 1 or -1 for the next or last one written, or null. */
export function openPreview(ask, { side = 'question', n = 0 } = {}) {
  let [now, i, step, view] = [ask(0), 0, 0, null];
  const screen = h('div.slide-frame');
  const head = h('div.clue-head');
  const aside = h('aside.side.player-side');
  const tip = h('p', { role: 'status' });
  const pages = () => ['question', 'answer'].flatMap((which) => slidesOf(now.clue, which).map((slide) => ({ which, slide })));
  const steps = () => stepsOf(pages()[i].slide).filter((x) => x > step);
  const visible = () => atStep(pages()[i].slide, step);
  const back = h('button.button.dark', { onclick: () => move(-1) }, 'Back');
  const next = h('button.button.primary', { onclick: () => move(1) });
  const jump = (way) => { const to = ask(way); if (to) { [now, i, step] = [to, 0, 0]; put(); } };

  function beside() {
    const { clue } = now;
    const { which } = pages()[i];
    const kind = clue.reply ?? '';
    const buzzer = (big, small) => h('button.buzzer', { type: 'button', tabIndex: -1, 'data-look': which === 'answer' ? 'off' : 'ready' }, h('span.dome', {}, h('strong', {}, big), h('span', {}, small)));
    const panel = (title, text, field) => h('div.panel', {}, h('h2', {}, title), h('p', {}, text), field);
    if (which === 'answer' && !['choice', 'pick'].includes(kind)) return [buzzer('Answer', '')];
    if (kind === 'choice' || kind === 'pick') {
      const list = makeOptions();
      list.set({ title: kind === 'pick' ? 'Pick one' : 'Your turn! Pick one', options: itemsOf(clue).map((x, id) => ({ id, name: x.name, file: x.file, look: which === 'answer' && x.right ? 'right' : '', note: which === 'answer' && x.right ? 'Right' : '' })) });
      return [kind === 'choice' && which === 'question' && buzzer('Buzz!', 'Then they pick'), list.el].filter(Boolean);
    }
    if (kind === 'order') {
      const sorter = makeOrder(() => {});
      const items = itemsOf(clue).map((x, id) => ({ id, ...x }));
      sorter.update({ seq: 1, items: [...items.slice(1), ...items.slice(0, 1)], open: false, off: false, title: 'Put these in order', note: 'In a game they’re shuffled each time.', button: 'Send my order' });
      return [sorter.el];
    }
    if (NUMBERS.includes(kind)) return [panel('Your number', kind === 'under' ? 'The closest wins, without going over.' : 'The closest wins.', h('input', { type: 'text', placeholder: 'For example 1200', 'aria-label': 'Your number' }))];
    if (['text', 'image', 'write'].includes(kind)) return [panel('Your answer', kind === 'image' ? 'Players can add pictures here too.' : 'The others can’t see it until it’s marked.', h('textarea', { rows: 3, 'aria-label': 'Your answer' }))];
    return [kind === 'talk' ? buzzer('Listen', 'This one goes without buzzers') : buzzer('Buzz!', kind === 'spot' ? 'Then they click a spot' : 'Then they say it')];
  }
  function say() {
    const all = pages();
    const { which } = all[i];
    const of = all.filter((x) => x.which === which);
    const last = i === all.length - 1 && !steps().length;
    head.replaceChildren(now.value !== null && h('span.clue-value', paint(now.hue), String(now.value)), h('span.clue-category', {}, categoryLook({ name: now.file && !now.named ? '' : now.name, file: now.file }, now.name)), h('span.clue-side', {}, `${which === 'question' ? 'Question' : 'Answer'}${of.length > 1 ? `, slide ${of.indexOf(all[i]) + 1} of ${of.length}` : ''}`));
    next.textContent = steps().length ? 'Next part' : last ? (ask(1, true) ? 'Next question' : 'Close') : all[i + 1].which === which ? 'Next slide' : 'Show the answer';
    back.disabled = !i && !step;
    tip.textContent = `${now.clue.double ? 'This is a Daily Double: one player wagers first and answers alone. ' : ''}${now.clue.time ? `There’s a countdown of ${now.clue.time} seconds. ` : ''}Click the slide, or press Space, to go on.`;
  }
  function put() {
    view?.destroy();
    view = makeSlide(visible(), { controls: true });
    screen.replaceChildren(view.el);
    aside.replaceChildren(...beside());
    say();
  }
  function move(way) {
    if (way < 0) { if (step) step = 0; else if (i) [i, step] = [i - 1, 0]; else return; return put(); }
    if (steps().length) { [step] = steps(); view.update(visible()); return say(); }
    if (i < pages().length - 1) { [i, step] = [i + 1, 0]; return put(); }
    if (ask(1, true)) jump(1); else page.close();
  }
  screen.addEventListener('click', (e) => { if (!e.target.closest('.av')) move(1); });
  const page = h('dialog.look.night', { 'aria-label': 'What players see', onclose() { view?.destroy(); page.remove(); }, onkeydown(e) {
    if (e.target.matches('input, textarea')) return;
    if ([' ', 'ArrowRight'].includes(e.key) && !e.target.matches('.look-bar button') ) { e.preventDefault(); move(1); } else if (e.key === 'ArrowRight') { e.preventDefault(); move(1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); move(-1); }
  } }, h('header.look-bar', {}, h('strong', {}, 'What players see'), h('div.row', {}, back, next, h('button.button.dark', { onclick: () => page.close() }, 'Close'))),
  h('div.table', {}, h('div.stage', {}, h('div.clue', {}, head, screen, tip)), aside));
  document.body.append(page);
  page.showModal();
  i = Math.max(0, pages().findIndex((x) => x.which === side)) + n;
  put();
  next.focus();
}
