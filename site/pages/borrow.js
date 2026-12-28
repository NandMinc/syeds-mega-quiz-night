// Ways to fill a board without typing: questions from another board, or a list. Opened from the editor.
import { isPlayable, roundName, slidesOf, slideWords } from '/shared/board.js';
import { api, h, paint, pickOne, toast, tryTo } from '../lib/dom.js';
import { categoryLook } from '../lib/stage.js';
import { isFree, placeCategory, placeList, readList } from '../lib/paste.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const free = (round) => round.categories.flatMap((c) => c.clues).filter(isFree).length;
function told(asked, placed, done) {
  if (placed) done();
  if (placed < asked) toast(placed ? `${placed} added. There was no room for ${plural(asked - placed, 'more question')}.` : 'There’s no room for them. Add a row or a category first.', true);
  else toast(`${plural(placed, 'question')} added`);
}

/** Questions from any of your boards. `now` is this board, which may have changes that aren't saved yet. */
export const fromBoard = tryTo(async ({ id, now, round, done }) => {
  const { boards } = await api('/api/boards');
  const from = await pickOne('Copy from which board?', boards.filter((b) => b.written).map((b) => ({ value: b.id, name: b.title, about: `${b.id === id ? 'This board. ' : ''}${plural(b.written, 'question')}` })), boards.some((b) => b.written) ? 'Your other boards stay as they are.' : 'None of your boards has a question yet.');
  if (!from) return;
  const board = from === id ? now : (await api(`/api/boards/${from}`)).board;
  const picked = new Set();
  const add = h('button.button.primary', { onclick() { const list = [...picked].map((clue) => ({ category: '', value: null, clue })); dialog.close(); told(list.length, placeList(round, list), done); } });
  const count = () => { add.textContent = picked.size ? `Add ${plural(picked.size, 'question')}` : 'Add the ticked ones'; add.disabled = !picked.size; };
  const whole = (category) => { const lost = placeCategory(round, category); if (lost === null) return toast('This board has as many categories as fit. Remove one first.', true); dialog.close(); done(); toast(lost ? `Category added, without ${plural(lost, 'question')}: this board has fewer rows` : 'Category added'); };
  const column = (category, c) => h('div.borrow-column', paint(category.color ?? c), h('strong', {}, categoryLook(category, `Category ${c + 1}`)), h('button.button', { type: 'button', disabled: !category.clues.some(isPlayable), onclick: () => whole(category) }, 'Take all of it'),
    category.clues.filter(isPlayable).map((clue) => h('label.tick', {}, h('input', { type: 'checkbox', onchange() { if (this.checked) picked.add(clue); else picked.delete(clue); count(); } }), h('span', {}, h('b', {}, String(clue.value)), ` ${slidesOf(clue, 'question').map(slideWords).find(Boolean) || 'A slide'}`))));
  const dialog = h('dialog.places.borrow', { onclose: () => dialog.remove() }, h('h2', {}, board.title), h('p', {}, `Take whole categories, or tick single questions. Those go in this board’s ${plural(free(round), 'empty square')}, and take over the points there.`),
    h('div.borrow-boards', {}, board.rounds.map((r, n) => [board.rounds.length > 1 && h('h3', {}, roundName(board, n)), h('div.borrow-grid', {}, r.categories.map(column))])),
    h('div.row.end', {}, h('button.button', { onclick: () => dialog.close() }, 'Cancel'), add));
  count();
  document.body.append(dialog);
  dialog.showModal();
});

/** Questions from a spreadsheet, or typed one a line. */
export function fromList({ round, done }) {
  let list = [];
  const found = h('p.hint', { role: 'status' });
  const sample = h('ul.paste-sample');
  const add = h('button.button.primary', { type: 'button', disabled: true, onclick() { dialog.close(); told(list.length, placeList(round, list), done); } }, 'Add them');
  const read = (text) => {
    list = readList(text);
    add.disabled = !list.length;
    const bare = list.filter((x) => !x.answer).length;
    found.textContent = !text.trim() ? '' : list.length ? `${plural(list.length, 'question')} found${bare ? `, ${bare} without an answer` : ''}. ${plural(free(round), 'square')} empty now.` : 'No questions found yet.';
    sample.replaceChildren(...list.slice(0, 5).map((x) => h('li', {}, x.category && h('strong', {}, `${x.category}${x.value === null ? '' : ` for ${x.value}`}: `), x.question, ' → ', x.answer || 'no answer')), ...(list.length > 5 ? [h('li', {}, `and ${list.length - 5} more`)] : []));
  };
  const dialog = h('dialog.places.paste', { onclose: () => dialog.remove() }, h('h2', {}, 'Paste a list of questions'),
    h('p', {}, 'Copy the cells from a spreadsheet, or type one question a line with a | between the parts. Only empty squares are filled.'),
    h('ul.paste-ways', {}, h('li', {}, h('code', {}, 'Question | Answer')), h('li', {}, h('code', {}, 'Category | Question | Answer')), h('li', {}, h('code', {}, 'Category | Points | Question | Answer'))),
    h('textarea', { rows: 9, 'aria-label': 'Your list', placeholder: 'Space | 200 | Which planet has the most moons? | Saturn', oninput() { read(this.value); }, onkeydown(e) { if (e.key === 'Tab' && !e.shiftKey && !this.value) return; if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); this.setRangeText('\t', this.selectionStart, this.selectionEnd, 'end'); read(this.value); } } }),
    found, sample, h('div.row.end', {}, h('button.button', { type: 'button', onclick: () => dialog.close() }, 'Cancel'), add));
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector('textarea').focus();
}
