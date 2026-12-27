// What the host and the players both see: the board, the clue being played, and the scores.
import { compareOrder } from '/shared/board.js';
import { h, region, score, themeSwitch, toast } from './dom.js';
import { alarm } from './live.js';
import { thing } from './order.js';
import { getVolume, makeSlide, setVolume } from './slide.js';

export const contestants = (s) => (s.settings.teams ? s.teams.map((t) => ({ ...t, online: s.players.some((p) => p.team === t.id && p.online), members: s.players.filter((p) => p.team === t.id) })) : s.players);
export const nameOf = (s, id) => contestants(s).find((x) => x.id === id)?.name ?? 'Someone';
export const playerName = (s, id) => s.players.find((p) => p.id === id)?.name ?? 'Someone';

/** `onpick(c, r, used)` makes the clues buttons, for the host. */
export function makeBoard(onpick = null) {
  return region('div.board', ({ board, columns, rows }) => {
    const size = Math.max(columns, 1);
    const head = board.map((category, c) => h('div.board-head', { class: `hue-${c}` }, h('span', {}, category.name || `Category ${c + 1}`)));
    const cells = Array.from({ length: rows }, (_, r) => board.map((category, c) => {
      const { value, used, empty } = category.clues[r];
      const label = `${category.name || `Category ${c + 1}`} for ${value}`;
      const face = h('span', {}, String(value));
      if (used || empty) return h(onpick && used ? 'button.tile.gone' : 'div.tile.gone', { title: onpick && used ? 'Played. Click to put it back' : '', 'aria-label': `${label}, ${used ? 'played' : 'empty'}`, onclick: onpick && used ? () => onpick(c, r, true) : null }, face);
      return h(onpick ? 'button.tile' : 'div.tile', { class: `hue-${c}`, 'aria-label': label, onclick: onpick ? () => onpick(c, r, false) : null }, face);
    }));
    const grid = h('div.board-grid', {}, head, cells);
    grid.style.setProperty('--columns', size);
    grid.style.setProperty('--rows', rows);
    return grid;
  });
}
export const boardData = (s) => ({ board: s.board, columns: s.board.length, rows: s.board[0].clues.length });

/** The open clue. It loads behind a cover, and the cover comes off at the same moment for everyone. */
export function makeClue(live) {
  const cover = h('div.cover');
  const holder = h('div.slide-holder');
  const ribbon = region('div.ribbon-place', (r) => r && h('div.ribbon', { class: r.kind }, h('strong', {}, r.text), r.more && h('span', {}, r.more)));
  const head = region('div.clue-head', (d) => [d.value !== null && h('span.clue-value', { class: `hue-${d.c}` }, String(d.value)), h('span.clue-category', {}, d.category || `Category ${d.c + 1}`), d.answer && h('span.clue-side', {}, 'Answer')]);
  const el = h('div.clue', {}, head.el, h('div.slide-frame', {}, holder, cover), ribbon.el);
  const uncover = alarm(live);
  let shown = null;
  const waiting = (clue, big, small) => { cover.replaceChildren(h('span.cover-value', { class: String(big).length > 7 ? 'long' : '' }, String(big)), h('span', {}, small)); cover.className = `cover hue-${clue.c ?? 1}`; cover.hidden = false; };

  function clear() { shown?.slide.destroy(); shown = null; }
  return {
    el, clear,
    update(s) {
      const { clue } = s;
      if (!clue) return clear();
      head.set({ c: clue.c ?? 1, value: clue.value, category: clue.category, answer: clue.side === 'answer' });
      if (clue.stage === 'wager') { clear(); ribbon.set(null); return waiting(clue, clue.category, 'Make your wager'); }
      const id = `${clue.seq} ${clue.side} ${clue.n ?? 0}`;
      if (shown?.id !== id) {
        clear();
        const slide = makeSlide(clue.slide);
        shown = { id, slide };
        holder.replaceChildren(slide.el);
        if (clue.stage === 'loading') {
          waiting(clue, clue.value ?? clue.category, 'Getting ready…');
          shown.images = clue.preload.map((file) => { const img = new Image(); img.src = `/media/${file}`; return img; });
          Promise.all([slide.ready, ...shown.images.map((img) => img.decode().catch(() => {}))]).then(() => live.send({ t: 'ready', seq: clue.seq }));
        }
      }
      shown.slide.update(clue.slide);
      if (clue.stage === 'loading') return;
      // Later clues' covers come off with this same alarm, so an old one can't uncover a new clue
      uncover(clue.showAt, () => { cover.hidden = true; });
      shown.slide.follow(clue.media, live.now);
      const order = clue.order.slice(1, 4).map((p) => `${playerName(s, p.player)} +${((p.ms - clue.order[0].ms) / 1000).toFixed(2)}s`).join('   ');
      if (clue.stage === 'buzzed') {
        const team = s.settings.teams ? ` for ${nameOf(s, clue.buzz.contestant)}` : '';
        ribbon.set({ kind: 'buzzed', text: `${playerName(s, clue.buzz.player)} buzzed${team}`, more: order });
      } else if (clue.result) {
        const { right, points, contestant } = clue.result;
        const over = clue.stage === 'answer' && !right;
        ribbon.set(over ? null : { kind: right ? 'right' : 'wrong', text: `${[contestant, ...(clue.result.along ?? [])].map((id) => nameOf(s, id)).join(' & ')} ${right ? 'got it' : 'missed'}`, more: points ? `${points > 0 ? '+' : '−'}${Math.abs(points)}` : '' });
      } else ribbon.set(clue.stage === 'locked' ? { kind: '', text: 'Time’s up', more: '' } : null);
    },
  };
}

/** `onscore(contestant)` and `onturn(contestant)` are for the host. */
export function makeScores({ onscore = null, onturn = null } = {}) {
  return region('ul.scores', ({ list, turn, buzz, out, mine, teams }) => list.map((x) => h('li.score', { class: [`hue-${x.color}`, x.online ? '' : 'away', buzz === x.id ? 'buzzing' : '', out.includes(x.id) ? 'out' : '', mine === x.id ? 'mine' : ''].join(' ') },
    h('div.score-who', {},
      h('span.score-name', {}, x.name),
      h('span.score-note', {}, [x.badges, turn === x.id && 'Picks next', out.includes(x.id) && 'Can’t buzz', !x.online && 'Away', teams && x.members.map((m) => m.name).join(', ')].filter(Boolean).join(' · '))),
    onscore ? h('button.score-points', { title: 'Change score', 'aria-label': `Change ${x.name}’s score, now ${x.score}`, onclick: () => onscore(x) }, score(x.score)) : h('span.score-points', {}, score(x.score)),
    onturn && turn !== x.id && h('button.score-turn', { title: `${x.name} picks next`, 'aria-label': `${x.name} picks next`, onclick: () => onturn(x) }, 'Next pick'))));
}
export function scoreData(s, you = null) {
  const me = s.players.find((p) => p.id === you);
  return {
    list: contestants(s).map((x) => ({ id: x.id, name: x.name, color: x.color, online: x.online, score: s.scores[x.id] ?? 0, badges: (x.badges ?? []).join(', '), members: x.members?.map((m) => ({ name: m.name })) })).sort((a, b) => b.score - a.score),
    turn: s.turn, buzz: s.clue?.buzz?.contestant ?? null, out: [...(s.clue?.out ?? []), ...(s.clue?.blocked ?? [])], mine: me ? (s.settings.teams ? me.team : me.id) : null, teams: s.settings.teams,
  };
}

/** Someone's order, small, with what's in the right place marked if this page may know it. */
export const orderList = (sorted) => sorted && h('div.sorted', {}, h('ol', {}, sorted.list.map((x) => h('li', { class: x.hit === undefined ? '' : x.hit ? 'hit' : 'miss' }, thing(x)))), sorted.hits !== undefined && h('small', {}, sorted.off ? `${sorted.hits} of ${sorted.list.length} in the right place, ${sorted.off} places off in all` : 'All in the right place'));
export function sortedBy({ clue }, order) {
  if (!order || !clue?.items) return null;
  return { list: order.map((id, i) => { const { name, file } = clue.items.find((x) => x.id === id); return { name, file, hit: clue.right && clue.right[i] === id }; }), ...(clue.right && compareOrder(order, clue.right)) };
}
const SHARES = { 1: 'Right', 0.5: 'Half right', 0: 'Nothing lost', '-0.5': 'Half wrong', '-1': 'Wrong' };
/** The final round's answers, as the host marks them. `onmark(id, share)` gives the host the buttons. */
export const makeSheets = (onmark = null) => region('ul.sheets', ({ rows }) => rows.map((x) => h('li.sheet', { class: `hue-${x.color}` },
  h('div', {}, h('strong', {}, x.name), x.sorted ? orderList(x.sorted) : h('p', {}, x.answer || 'No answer'), h('small', {}, x.wager === null ? 'No wager' : `Wagered ${score(x.wager)}`, x.share !== undefined && `. ${SHARES[x.share]}: ${x.points > 0 ? '+' : ''}${score(x.points)}`)),
  onmark && h('div.row', {}, [[1, 'Right'], [0.5, 'Half'], [0, 'Nothing'], [-0.5, 'Lose half'], [-1, 'Wrong']].map(([share, name]) => h('button.button.dark', { 'aria-pressed': String(x.share === share), onclick: () => onmark(x.id, share) }, name))))));
export const sheetRows = (s, all) => ({ rows: s.final ? contestants(s).filter((x) => s.final.sheets[x.id] && (all || s.final.sheets[x.id].share !== undefined)).map((x) => ({ id: x.id, name: x.name, color: x.color, ...s.final.sheets[x.id], sorted: sortedBy(s, s.final.sheets[x.id].order) })) : [] });
/** A picture, as big as the screen allows, on this screen only. */
export function showPicture(file, name) {
  const dialog = h('dialog.picture-big', { onclose: () => dialog.remove(), onclick: () => dialog.close() }, h('img', { src: `/media/${file}`, alt: `Sent by ${name}` }), h('button.button', {}, 'Close'));
  document.body.append(dialog);
  dialog.showModal();
}
const after = (ms) => { const s = ms / 1000; return s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)} min ${Math.floor(s % 60)} s`; };
/** What everyone sent in, first in first. `onmark(n, share)` gives the host the buttons. */
export const makeSent = (onmark = null) => region('ol.sheets.sent', ({ rows, value }) => rows.map((x) => h('li.sheet', { class: `hue-${x.color}` },
  h('div', {}, h('div.sent-head', {}, h('strong', {}, x.name), h('small', {}, after(x.ms))), x.text && h('p', {}, x.text), orderList(x.sorted),
    x.files.length > 0 && h('div.sent-pictures', {}, x.files.map((file) => h('button', { 'aria-label': `See ${x.name}’s picture bigger`, onclick: () => showPicture(file, x.name) }, h('img', { src: `/media/${file}`, alt: '' })))),
    !onmark && x.share !== undefined && h('small', {}, x.points ? `${x.points > 0 ? '+' : '−'}${score(Math.abs(x.points))}` : 'No points')),
  onmark && h('div.sent-marks', {}, [[1, 'Full'], [0.5, 'Half'], [0, 'None'], [-1, 'Wrong']].map(([share, name]) => h('button.button.dark', { 'aria-pressed': String(x.share === share), 'data-keep': `${x.n} ${share}`, onclick: () => onmark(x.n, share) }, h('span', {}, name), h('small', {}, `${share > 0 ? '+' : share < 0 ? '−' : ''}${score(Math.round(value * Math.abs(share)))}`)))))));
/** `mine`: leave out a player's own answer while they can still change it, as they have it in front of them. */
export const sentRows = (s, mine = false) => ({ value: s.clue?.value, rows: (s.clue?.sent ?? []).filter((x) => !mine || x.share !== undefined || s.clue.stage === 'answer').map((x) => { const who = contestants(s).find((y) => y.id === x.contestant); return { ...x, sorted: sortedBy(s, x.order), name: `${who?.name ?? 'Someone'}${s.settings.teams ? ` (${playerName(s, x.player)})` : ''}`, color: who?.color ?? 0 }; }) });
/** Shows what just happened (dice, gimmicks), but not what happened before the page opened. */
export function makeNews() {
  let seen = null;
  return (s) => {
    const n = s.news?.n ?? 0;
    if (seen !== null && n > seen) toast(s.news.text, s.news.kind);
    seen = n;
  };
}

export const makeResults = () => region('div.results', ({ list }) => {
  const best = list[0]?.score;
  const winners = list.filter((x) => x.score === best);
  return [
    h('p.results-lead', {}, winners.length > 1 ? 'It’s a tie!' : 'Winner'),
    h('h1', {}, winners.map((x) => x.name).join(' & ') || 'Nobody played'),
    h('ol.podium', {}, list.map((x) => h('li', { class: `hue-${x.color}` }, h('span.place', {}, String(list.filter((y) => y.score > x.score).length + 1)), h('span', {}, x.name), h('strong', {}, score(x.score))))),
  ];
});

export function volumeControl() {
  return h('div.row', {}, themeSwitch(), h('label.volume', {}, h('span', {}, 'Volume'), h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: getVolume(), oninput() { setVolume(Number(this.value)); } })));
}
export const connection = () => {
  const el = h('div.connection', { hidden: true, role: 'status' }, 'Connection lost. Getting you back in…');
  return { el, status: (s) => { el.hidden = s === 'on'; } };
};
