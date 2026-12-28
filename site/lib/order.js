// Questions answered by putting things in order: the list players drag about. deck.js finds those things on slides.
import { h } from './dom.js';

/** Lets rows of a list be dragged: anywhere with a mouse, by the grip with a finger, so the page still scrolls. */
export function sortable(list, done) {
  list.addEventListener('pointerdown', (event) => {
    const row = event.target.closest('li');
    const grip = event.target.closest('.grip');
    if (!row || list.classList.contains('off') || event.button !== 0 || (!grip && (event.pointerType !== 'mouse' || event.target.closest('button, input, label')))) return;
    event.preventDefault();
    list.setPointerCapture(event.pointerId);
    row.classList.add('moving');
    const middle = (el) => { const box = el.getBoundingClientRect(); return box.top + box.height / 2; };
    const move = ({ clientY: y }) => {
      while (row.previousElementSibling && y < middle(row.previousElementSibling)) row.previousElementSibling.before(row);
      while (row.nextElementSibling && y > middle(row.nextElementSibling)) row.nextElementSibling.after(row);
      if (y < 70) scrollBy(0, -14); else if (y > innerHeight - 70) scrollBy(0, 14);
    };
    const stop = () => {
      list.removeEventListener('pointermove', move);
      for (const x of ['pointerup', 'pointercancel']) list.removeEventListener(x, stop);
      row.classList.remove('moving');
      done();
    };
    list.addEventListener('pointermove', move);
    for (const x of ['pointerup', 'pointercancel']) list.addEventListener(x, stop);
  });
}
export const thing = (x) => [x.file && h('img', { src: `/media/${x.file}`, alt: x.name ? '' : 'Picture', draggable: false }), x.name && h('span', {}, x.name)];

/**
 * The player's list. It stays the same element while others send theirs, so nothing jumps while it's being dragged.
 * `send(order)` gets the things' ids from first to last.
 */
export function makeOrder(send) {
  const [title, note] = [h('h2'), h('p')];
  const list = h('ol.order');
  const button = h('button.button.primary.big');
  const el = h('section.reply', { hidden: true }, h('form.panel', { onsubmit(event) { event.preventDefault(); touched = false; send(order()); } }, title, note, list, button));
  let [seq, live, off, touched] = [null, false, false, false]; // `touched`: moved something since it was last sent
  const order = () => [...list.children].map((x) => Number(x.dataset.id));
  const moved = () => { touched = true; ends(); if (live) send(order()); };
  function ends() { [...list.children].forEach((x, i, all) => { x.querySelector('.up').disabled = off || i === 0; x.querySelector('.down').disabled = off || i === all.length - 1; x.querySelector('.grip').disabled = off; }); }
  const step = (row, way) => { if (way < 0) row.previousElementSibling?.before(row); else row.nextElementSibling?.after(row); moved(); const same = row.querySelector(way < 0 ? '.up' : '.down'); (same.disabled ? row.querySelector(way < 0 ? '.down' : '.up') : same).focus(); };
  sortable(list, moved);
  return {
    el,
    /** Time is up: what they've moved but not sent goes as it is. */
    flush() { if (touched && !el.hidden && !off) { touched = false; send(order()); } },
    /** null hides it. `live`: every move is sent by itself. `done`: only the title is left, as their order is in the list below. */
    update(d) {
      el.hidden = !d;
      if (!d) return;
      if (seq !== d.seq) { seq = d.seq; touched = false; list.replaceChildren(); }
      if (d.items && !list.children.length) {
        const sorted = d.mine ? d.mine.map((id) => d.items.find((x) => x.id === id)) : d.items;
        list.append(...sorted.map((x) => {
          const name = x.name || 'this picture';
          const row = h('li', { 'data-id': x.id, class: x.file ? 'pictured' : '' }, h('button.grip', { type: 'button', tabIndex: -1, 'aria-label': `Drag ${name}` }, '⠿'), h('div.thing', {}, thing(x)),
            h('div.nudge', {}, h('button.up', { type: 'button', 'aria-label': `Move ${name} up`, onclick: () => step(row, -1) }, '↑'), h('button.down', { type: 'button', 'aria-label': `Move ${name} down`, onclick: () => step(row, 1) }, '↓')));
          return row;
        }));
      }
      [live, off] = [d.live, d.off];
      list.classList.toggle('off', off);
      list.hidden = note.hidden = Boolean(d.done);
      ends();
      title.textContent = d.title;
      note.textContent = d.note;
      button.textContent = d.button || 'Send';
      button.hidden = !d.button || !list.children.length;
      button.disabled = off || !d.open;
    },
  };
}
