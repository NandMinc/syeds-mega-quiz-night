// The editor's part for gimmicks: items and classes that change how a game plays (shared/cards.js).
import { CARD_LIMITS, DEALS, EFFECTS, KINDS, PRESETS } from '/shared/cards.js';
import { h, pickOne, toast } from '../lib/dom.js';

const uid = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Fills `el` for a board, and calls `changed()` after each change. */
export function drawKit(el, board, changed) {
  const cards = board.cards ?? [];
  const redraw = () => { drawKit(el, board, changed); changed(); };
  const select = (label, value, options, act) => h('label.field', {}, h('span', {}, label), h('select', { onchange() { act(this.value); redraw(); } }, Object.entries(options).map(([v, name]) => h('option', { value: v, selected: v === value }, name))));

  async function add() {
    if (cards.length >= CARD_LIMITS.cards) return toast(`The most is ${CARD_LIMITS.cards} gimmicks.`, true);
    const n = await pickOne('Start from', PRESETS.map((x, i) => ({ value: String(i), name: x.name, about: x.text })), 'You can change everything about it.');
    if (n === null) return;
    board.cards = [...cards, { ...structuredClone(PRESETS[n]), id: uid() }];
    redraw();
    el.querySelector('.kit-card:last-child input')?.focus();
  }
  function remove(card) {
    board.cards = cards.filter((x) => x !== card);
    if (!board.cards.length) delete board.cards;
    redraw();
  }
  function effect(card, x) {
    const type = EFFECTS[x.type];
    const number = type.unit && h('input', { type: 'number', min: type.least, max: type.most, step: type.step, value: x.n, 'aria-label': `${type.name}: how much`, onchange() { x.n = Math.min(type.most, Math.max(type.least, Number(this.value) || 0)); this.value = x.n; changed(); } });
    return h('li', {},
      h('select', { 'aria-label': 'Effect', onchange() { const to = EFFECTS[this.value]; card.does[card.does.indexOf(x)] = { type: this.value, ...(to.unit ? { n: to.n } : {}) }; redraw(); } }, Object.entries(EFFECTS).map(([k, { name }]) => h('option', { value: k, selected: k === x.type }, name))),
      type.unit === '×' && h('span', {}, 'by'), number, type.unit === 'points' && h('span', {}, 'points'),
      type.always && h('label.tick', {}, h('input', { type: 'checkbox', checked: x.always === true, onchange() { if (this.checked) x.always = true; else delete x.always; changed(); } }), 'Works all game, by itself'),
      h('button.x', { 'aria-label': 'Remove this effect', onclick() { card.does.splice(card.does.indexOf(x), 1); redraw(); } }, '×'));
  }
  const one = (card) => h('article.kit-card', { class: card.kind },
    h('div.row', {}, h('input', { type: 'text', value: card.name, maxLength: CARD_LIMITS.name, placeholder: 'Name', 'aria-label': 'Name', oninput() { card.name = this.value; changed(); } }), h('button.button.quiet', { onclick: () => remove(card) }, 'Remove')),
    h('textarea', { value: card.text, rows: 2, maxLength: CARD_LIMITS.text, placeholder: 'What it does, as players read it', 'aria-label': 'What it does', oninput() { card.text = this.value; changed(); } }),
    h('div.kit-how', {}, select('Kind', card.kind, KINDS, (v) => { card.kind = v; }), select('Who gets it', card.deal, DEALS, (v) => { card.deal = v; }),
      h('label.field', {}, h('span', {}, 'Uses (0 for no limit)'), h('input', { type: 'number', min: 0, max: CARD_LIMITS.uses, value: card.uses, onchange() { card.uses = Math.min(CARD_LIMITS.uses, Math.max(0, Math.round(Number(this.value) || 0))); this.value = card.uses; changed(); } }))),
    h('ul', {}, card.does.map((x) => effect(card, x))),
    card.does.length < CARD_LIMITS.does && h('button.button', { onclick() { card.does.push({ type: 'win', n: 2 }); redraw(); } }, 'Add an effect'),
    !card.does.length && h('p.hint', {}, 'Without an effect, using it only tells everyone. You do the rest: points by hand, letting someone answer, dice.'));

  el.replaceChildren(h('div.section-head', {}, h('p', {}, 'Items and classes for this game. Players see theirs beside the buzzer.'), h('button.button.primary', { onclick: add }, 'Add a gimmick')),
    cards.length ? h('div.kit', {}, cards.map(one)) : h('div.empty', {}, h('h3', {}, 'No gimmicks yet'), h('p', {}, 'Give everyone an item to bring a friend along, make up characters with perks, or write your own.')));
}
