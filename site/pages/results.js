// The games played with a board: final scores, and what each question gave whom. Opened from the start page.
import { api, ask, h, score, toast, tryTo } from '../lib/dom.js';

const day = (at) => new Date(at).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' });
/** Text that starts like a formula would be run by a spreadsheet, so it gets a ' in front. */
const cell = (x) => { const text = typeof x === 'string' && /^[=+\-@\t\r]/.test(x) ? `'${x}` : String(x ?? ''); return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text; };
export const toCsv = ({ list, questions }) => [['Question', ...list.map((x) => x.name)], ...questions.map((q) => [q.name || 'Between questions', ...list.map((x) => q.got[x.id] ?? 0)]), ['Final score', ...list.map((x) => x.score)]].map((row) => row.map(cell).join(',')).join('\r\n');

export const openResults = tryTo(async (id, title, changed) => {
  let { results } = await api(`/api/boards/${id}/results`);
  const body = h('div.results-list');
  const save = (x) => { const url = URL.createObjectURL(new Blob(['\ufeff', toCsv(x)], { type: 'text/csv' })); h('a', { href: url, download: `${title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'Quiz'} ${new Date(x.played).toLocaleDateString('en-CA')}.csv` }).click(); setTimeout(() => URL.revokeObjectURL(url), 10_000); };
  const remove = tryTo(async (x) => { if (!await ask('Delete these results?', { text: 'They can’t be brought back.', yes: 'Delete', danger: true })) return; await api(`/api/results/${x.id}`, { method: 'DELETE' }); results = results.filter((y) => y !== x); draw(); changed(); toast('Deleted'); });
  function draw() {
    body.replaceChildren(...(results.length ? results.map((x, i) => {
      const best = x.list[0]?.score;
      return h('details.result', { open: i === 0 }, h('summary', {}, h('strong', {}, day(x.played)), h('span', {}, x.list.length ? `${x.list.filter((y) => y.score === best).map((y) => y.name).join(' & ')} won with ${score(best)}` : 'Nobody played')),
        h('div.table-scroll', {}, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Question'), x.list.map((y) => h('th', { title: y.members?.join(', ') ?? '' }, y.name)))),
          h('tbody', {}, x.questions.map((q) => h('tr', {}, h('th', {}, q.name || 'Between questions'), x.list.map((y) => { const n = q.got[y.id] ?? 0; return h('td', { class: n > 0 ? 'won' : n < 0 ? 'lost' : '' }, n ? `${n > 0 ? '+' : ''}${score(n)}` : '·'); })))),
          h('tfoot', {}, h('tr', {}, h('th', {}, 'Final score'), x.list.map((y) => h('td', {}, score(y.score))))))),
        h('div.row', {}, h('button.button', { onclick: () => save(x) }, 'Save as a spreadsheet'), h('button.button.quiet', { onclick: () => remove(x) }, 'Delete')));
    }) : [h('p', {}, 'No finished games yet.')]));
  }
  draw();
  const dialog = h('dialog.places.results-dialog', { onclose: () => dialog.remove() }, h('h2', {}, `Results of ${title}`), body, h('div.row.end', {}, h('button.button.primary', { onclick: () => dialog.close() }, 'Done')));
  document.body.append(dialog);
  dialog.showModal();
});
