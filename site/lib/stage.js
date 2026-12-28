// What the host and the players both see: the board, the clue being played, and the scores.
import { compareOrder } from '/shared/board.js';
import { h, paint, region, score, themeSwitch, toast } from './dom.js';
import { face } from './face.js';
import { alarm } from './live.js';
import { thing } from './order.js';
import { getVolume, makeSlide, setVolume } from './slide.js';

export const contestants = (s) => (s.settings.teams ? s.teams.map((t) => ({ ...t, online: s.players.some((p) => p.team === t.id && p.online), members: s.players.filter((p) => p.team === t.id) })) : s.players);
export const nameOf = (s, id) => contestants(s).find((x) => x.id === id)?.name ?? 'Someone';
export const playerName = (s, id) => s.players.find((p) => p.id === id)?.name ?? 'Someone';

/** A category's picture and name. Without either, `fallback` stands in. */
export const categoryLook = ({ name, file }, fallback) => [file && h('img.category-picture', { src: `/media/${file}`, alt: name ? '' : fallback, draggable: false }), (name || !file) && h('span', {}, name || fallback)];

/** `onpick(c, r, used)` makes the clues buttons, for the host. */
export function makeBoard(onpick = null) {
  return region('div.board', ({ board, columns, rows }) => {
    const size = Math.max(columns, 1);
    const head = board.map((category, c) => h('div.board-head', paint(category.color ?? c), categoryLook(category, `Category ${c + 1}`)));
    const cells = Array.from({ length: rows }, (_, r) => board.map((category, c) => {
      const { value, used, empty } = category.clues[r];
      const label = `${category.name || `Category ${c + 1}`} for ${value}`;
      const face = h('span', {}, String(value));
      if (used || empty) return h(onpick && used ? 'button.tile.gone' : 'div.tile.gone', { title: onpick && used ? 'Played. Click to put it back' : '', 'aria-label': `${label}, ${used ? 'played' : 'empty'}`, onclick: onpick && used ? () => onpick(c, r, true) : null }, face);
      return h(onpick ? 'button.tile' : 'div.tile', { ...paint(category.color ?? c), 'aria-label': label, onclick: onpick ? () => onpick(c, r, false) : null }, face);
    }));
    const grid = h('div.board-grid', { class: board.some((x) => x.file) ? 'pictured' : '' }, head, cells);
    grid.style.setProperty('--columns', size);
    grid.style.setProperty('--rows', rows);
    return grid;
  });
}
export const boardData = (s) => ({ board: s.board, columns: s.board.length, rows: s.board[0].clues.length });

/** What the question that's up is worth to someone. In the final that can be their own wager, which only they and the host know. */
export const stakeOf = (s, id) => s.clue?.value ?? s.final?.sheets[id]?.wager ?? 0;
export const myId = (s) => { const me = s.players.find((p) => p.id === s.you); return me ? (s.settings.teams ? me.team : me.id) : null; };
/** Whether this page's player buzzed first and now picks an option ('choice') or a spot ('spot'). */
export const myTurn = (s, after) => Boolean(s.you) && s.clue?.stage === 'buzzed' && s.clue.after === after && s.clue.buzz.player === s.you;
/** Whether they can press an option now: after buzzing, or with everyone else. */
export const mayPick = (s) => myTurn(s, 'choice') || (Boolean(s.you) && s.clue?.reply === 'pick' && s.clue.stage === 'sending' && myId(s) !== null && !s.clue.blocked?.includes(myId(s)));
/** The one they, or their team, have picked with everyone else. */
export const myPick = (s) => (s.clue?.reply === 'pick' ? s.clue.sent.findLast((x) => x.contestant === myId(s))?.option : undefined);
const optionName = (x) => x.name || `Option ${x.id + 1}`;
const optionLook = (clue, x, mine) => (x.right ? 'right' : clue.pick === x.id || mine === x.id ? 'picked' : clue.tried?.includes(x.id) ? 'tried' : '');
/** The options beside the slide. `onpick(id)` is for players, who can press them when it's their turn. */
export const makeOptions = (onpick = null) => region('section.options', (d) => d.options && [d.title && h('h2', {}, d.title), h('ol', { class: d.options.every((x) => x.file) ? 'pictures' : '' }, d.options.map((x) => h('li', {}, h(onpick ? 'button.option' : 'div.option', { class: [x.look, x.file ? 'pictured' : ''].join(' '), disabled: onpick ? !d.mine || x.look === 'tried' : null, 'data-keep': `option ${x.id}`, onclick: onpick && (() => onpick(x.id)) },
  x.file && h('img', { src: `/media/${x.file}`, alt: x.name ? '' : optionName(x), draggable: false }), x.name && h('span', {}, x.name), x.note && h('small', {}, x.note)))))]);
export function optionData(s, title = '', canPick = true) {
  const { clue } = s;
  if (!clue?.options) return { options: null };
  const mine = myPick(s);
  // Once the answer is out, how many picked each
  const count = (x) => (clue.reply === 'pick' && (s.host || clue.stage === 'answer') && clue.sent.length ? clue.sent.filter((y) => y.option === x.id).length : null);
  return { title, mine: mayPick(s) && canPick, options: clue.options.map((x) => { const look = optionLook(clue, x, mine); const n = count(x); return { ...x, look, note: [{ right: 'Right', picked: 'Picked', tried: 'Wrong' }[look], n !== null && String(n)].filter(Boolean).join(' · ') }; }) };
}

/**
 * The open clue. It loads behind a cover, and the cover comes off at the same moment for everyone.
 * `onpick(id)` and `onspot(x, y)` are for players: pressing an option's picture on the slide, or a place on it. `onplay(action)` is
 * for the host: pressing the slide plays or pauses what's on it, for everyone.
 */
export function makeClue(live, { onpick = null, canPick = () => true, onspot = null, onplay = null } = {}) {
  const cover = h('div.cover');
  const holder = h('div.slide-holder');
  // Over the slide: options that are pictures on it, and the spots people clicked
  const pad = region('div.pad', (d) => [
    d.pictures.map((x) => h(d.mine && x.look !== 'tried' ? 'button.pad-option' : 'div.pad-option', { class: x.look, title: x.name, 'aria-label': x.name, style: `left:${x.x / 12.8}%;top:${x.y / 7.2}%;width:${x.w / 12.8}%;height:${x.h / 7.2}%;rotate:${x.r}deg`, onclick: d.mine && x.look !== 'tried' ? () => onpick(x.id) : null })),
    d.spots.map((x) => h('div.spot', { class: `hue-${x.color} ${x.look} ${x.y < 0.16 ? 'below' : ''} ${x.x < 0.12 ? 'from-left' : x.x > 0.88 ? 'from-right' : ''}`, style: `left:${x.x * 100}%;top:${x.y * 100}%` }, h('span', {}, x.name)))]);
  pad.el.addEventListener('click', (event) => {
    if (!pad.el.classList.contains('live')) return;
    const box = pad.el.getBoundingClientRect();
    onspot(Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)), Math.min(1, Math.max(0, (event.clientY - box.top) / box.height)));
  });
  const sheet = h('div.slide-sheet', {}, holder, pad.el);
  const view = h('div.slide-view', {}, sheet);
  const start = onplay && h('button.play-over', { type: 'button', hidden: true, 'aria-label': 'Play, for everyone', title: 'Play, for everyone' });
  let action = null; // what pressing the slide does for the host: 'next', 'play', 'pause' or nothing
  if (onplay) {
    sheet.append(start);
    sheet.addEventListener('click', (event) => {
      if (!action || event.target.closest('.unblock, .needs-tap')) return;
      onplay(action === 'pause' && [...holder.querySelectorAll('video, audio')].some((x) => x.ended) ? 'restart' : action);
    });
  }
  function drawPlay({ clue }) {
    if (!onplay) return;
    action = clue.stage === 'loading' ? null : clue.next === 'play' && !['buzzed'].includes(clue.stage) ? 'next' : clue.media ? (clue.media.playing ? 'pause' : 'play') : null;
    sheet.classList.toggle('playable', Boolean(action));
    start.hidden = !action || action === 'pause';
    if (start.hidden) return;
    const media = holder.querySelector('.slide-media:has(.av)')?.getBoundingClientRect();
    const box = sheet.getBoundingClientRect();
    if (media?.width && box.width) Object.assign(start.style, { left: `${((media.left + media.width / 2 - box.left) / box.width) * 100}%`, top: `${((media.top + media.height / 2 - box.top) / box.height) * 100}%` });
  }
  const clock = h('span.clock', { hidden: true, role: 'timer' });
  let ticking = null;
  function drawClock(timer) {
    clearInterval(ticking);
    clock.hidden = !timer;
    if (!timer) return;
    const tick = () => { const left = Math.max(0, Math.min(timer.total, timer.ends - live.now())); clock.textContent = left > 60_000 ? `${Math.floor(Math.ceil(left / 1000) / 60)}:${String(Math.ceil(left / 1000) % 60).padStart(2, '0')}` : String(Math.ceil(left / 1000)); clock.classList.toggle('last', left <= 5000); clock.style.setProperty('--left', left / timer.total); };
    tick();
    ticking = setInterval(tick, 200);
  }
  const zoom = h('button.button.dark.zoom', { hidden: true, type: 'button', onclick: () => setZoom(!view.classList.contains('zoomed')) }, 'Zoom in');
  function setZoom(on) {
    if (on === view.classList.contains('zoomed')) return;
    view.classList.toggle('zoomed', on);
    zoom.textContent = on ? 'Zoom out' : 'Zoom in';
    if (on) view.scrollTo((view.scrollWidth - view.clientWidth) / 2, (view.scrollHeight - view.clientHeight) / 2);
  }
  function drawPad(s) {
    const { clue } = s;
    const up = clue.stage !== 'loading' && clue.side === 'question';
    const pictures = up && clue.options && clue.slide.layout === 'free' ? clue.options.flatMap((x) => { const o = x.file && clue.slide.objs.find((y) => y.type === 'image' && y.media?.file === x.file); return o ? [{ id: x.id, name: optionName(x), look: optionLook(clue, x, myPick(s)), x: o.x, y: o.y, w: o.w, h: o.h, r: o.r ?? 0 }] : []; }) : [];
    const spots = up ? (clue.spots ?? []).filter((x) => x.n === (clue.n ?? 0)).map((x) => ({ x: x.x, y: x.y, name: playerName(s, x.player), color: contestants(s).find((y) => y.id === x.contestant)?.color ?? 0, look: x.right === undefined ? 'now' : x.right ? 'right' : 'tried' })) : [];
    pad.set({ mine: Boolean(onpick) && mayPick(s) && canPick(), pictures, spots });
    pad.el.classList.toggle('live', up && Boolean(onspot) && myTurn(s, 'spot'));
    zoom.hidden = !onspot || !up || clue.after !== 'spot';
    if (zoom.hidden) setZoom(false);
  }
  const ribbon = region('div.ribbon-place', (r) => r && h('div.ribbon', { class: r.kind }, r.who && face(r.who), h('strong', {}, r.text), r.more && h('span', {}, r.more)));
  const head = region('div.clue-head', (d) => [d.value !== null && h('span.clue-value', paint(d.hue), d.own ? `Your wager: ${d.value}` : String(d.value)), h('span.clue-category', {}, categoryLook({ name: d.category, file: d.file }, `Category ${d.c + 1}`)), d.answer && h('span.clue-side', {}, 'Answer')]);
  const el = h('div.clue', {}, h('div.clue-top', {}, head.el, clock), h('div.slide-frame', {}, view, cover), zoom, ribbon.el);
  const uncover = alarm(live);
  let shown = null;
  const waiting = (clue, big, small) => { cover.replaceChildren(h('span.cover-value', { class: String(big).length > 7 ? 'long' : '' }, String(big)), h('span', {}, small)); const look = paint(clue.hue ?? 1); cover.className = `cover ${look.class}`; cover.style.cssText = look.style ?? ''; cover.hidden = false; };

  function clear() { shown?.slide.destroy(); shown = null; clearInterval(ticking); clock.hidden = true; }
  return {
    el, clear,
    update(s) {
      const { clue } = s;
      if (!clue) return clear();
      const own = clue.kind === 'final' && clue.type === 'question' && clue.value === null && !s.host ? s.final?.sheets[myId(s)]?.wager : null;
      head.set({ c: clue.c ?? 1, hue: clue.hue ?? 1, value: clue.value ?? own ?? null, own: Boolean(own), category: clue.category, file: clue.categoryFile, answer: clue.side === 'answer' });
      if (clue.stage === 'wager') { clear(); ribbon.set(null); zoom.hidden = true; pad.set({ pictures: [], spots: [] }); drawClock(clue.timer); const { daily } = clue; return daily ? waiting(clue, 'Daily Double', daily.contestant === null ? 'Who plays it?' : daily.wager === null ? `${nameOf(s, daily.contestant)} makes a wager` : `${nameOf(s, daily.contestant)} wagers ${daily.wager}`) : waiting(clue, clue.category, 'Make your wager'); }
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
      drawPad(s);
      drawClock(clue.timer);
      drawPlay(s);
      if (clue.stage === 'loading') return;
      // Later clues' covers come off with this same alarm, so an old one can't uncover a new clue
      uncover(clue.showAt, () => { cover.hidden = true; });
      shown.slide.follow(clue.media, live.now);
      const order = clue.order.slice(1, 4).map((p) => `${playerName(s, p.player)} +${((p.ms - clue.order[0].ms) / 1000).toFixed(2)}s`).join('   ');
      if (clue.stage === 'buzzed') {
        const team = s.settings.teams ? ` for ${nameOf(s, clue.buzz.contestant)}` : '';
        const { name, face: file, color } = s.players.find((p) => p.id === clue.buzz.player) ?? {};
        ribbon.set({ kind: 'buzzed', who: name && { name, face: file, color }, text: clue.daily && clue.pick === undefined ? `Daily Double: ${nameOf(s, clue.buzz.contestant)} answers` : clue.pick !== undefined && clue.options ? `${playerName(s, clue.buzz.player)} picked ${optionName(clue.options[clue.pick])}` : `${playerName(s, clue.buzz.player)} buzzed${team}`, more: order });
      } else if (clue.timeUp && clue.stage === 'question') ribbon.set({ kind: '', text: 'Time’s up', more: '' });
      else if (clue.target !== undefined && clue.stage === 'answer') ribbon.set({ kind: 'right', text: `The number was ${score(clue.target)}`, more: '' });
      else if (clue.result) {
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
    !teams && face(x),
    h('div.score-who', {},
      h('span.score-name', {}, x.name),
      h('span.score-note', {}, [x.badges, turn === x.id && 'Picks next', out.includes(x.id) && 'Can’t buzz', !x.online && 'Away', teams && x.members.map((m) => m.name).join(', ')].filter(Boolean).join(' · ')),
      teams && x.members.some((m) => m.face) && h('span.faces', {}, x.members.map(face))),
    onscore ? h('button.score-points', { title: 'Change score', 'aria-label': `Change ${x.name}’s score, now ${x.score}`, onclick: () => onscore(x) }, score(x.score)) : h('span.score-points', {}, score(x.score)),
    onturn && turn !== x.id && h('button.score-turn', { title: `${x.name} picks next`, 'aria-label': `${x.name} picks next`, onclick: () => onturn(x) }, 'Next pick'))));
}
export function scoreData(s, you = null) {
  const me = s.players.find((p) => p.id === you);
  return {
    list: contestants(s).map((x) => ({ id: x.id, name: x.name, color: x.color, online: x.online, face: x.face, score: s.scores[x.id] ?? 0, badges: (x.badges ?? []).join(', '), members: x.members?.map((m) => ({ name: m.name, face: m.face, color: m.color })) })).sort((a, b) => b.score - a.score),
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
/** The host's buttons for a mark: the names given, and whatever else the final's maker thought of. */
const marks = (names, pays = []) => [...new Map([...names, ...pays.filter((x) => !names.some(([y]) => x === y)).map((x) => [x, `${Math.round(x * 100)}%`.replace('-', '−')])])].sort((a, b) => b[0] - a[0]);
const signed = (n) => `${n > 0 ? '+' : ''}${score(n)}`;
/** The final round's answers, as the host marks them. `onmark(id, share)` gives the host the buttons. */
export const makeSheets = (onmark = null) => region('ul.sheets', ({ rows, wagered, pays }) => rows.map((x) => h('li.sheet', { class: `hue-${x.color}` },
  h('div', {}, h('strong', {}, x.name), x.sorted ? orderList(x.sorted) : h('p', {}, x.answer || 'No answer'), h('small', {}, [wagered && (x.wager === null ? 'No wager' : `Wagered ${score(x.wager)}`), x.share !== undefined && `${SHARES[x.share] ?? 'Marked'}: ${signed(x.points)}`].filter(Boolean).join('. '))),
  onmark && h('div.row', {}, marks([[1, 'Right'], [0.5, 'Half'], [0, 'Nothing'], [-0.5, 'Lose half'], [-1, 'Wrong']], pays).map(([share, name]) => h('button.button.dark', { 'aria-pressed': String(x.share === share), onclick: () => onmark(x.id, share) }, name))))));
export const sheetRows = (s, all) => ({ wagered: s.clue?.value === null || !s.clue, pays: s.clue?.pays, rows: s.final ? contestants(s).filter((x) => s.final.sheets[x.id] && (all || s.final.sheets[x.id].share !== undefined)).map((x) => ({ id: x.id, name: x.name, color: x.color, ...s.final.sheets[x.id], sorted: sortedBy(s, s.final.sheets[x.id].order) })) : [] });
/** A picture, as big as the screen allows, on this screen only. */
export function showPicture(file, name) {
  const dialog = h('dialog.picture-big', { onclose: () => dialog.remove(), onclick: () => dialog.close() }, h('img', { src: `/media/${file}`, alt: `Sent by ${name}` }), h('button.button', {}, 'Close'));
  document.body.append(dialog);
  dialog.showModal();
}
const after = (ms) => { const s = ms / 1000; return s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)} min ${Math.floor(s % 60)} s`; };
/** What everyone sent in, first in first. `onmark(n, share)` gives the host the buttons. */
export const makeSent = (onmark = null) => region('ol.sheets.sent', ({ rows, pays }) => rows.map((x) => h('li.sheet', { class: `hue-${x.color}` },
  h('div', {}, h('div.sent-head', {}, h('strong', {}, x.name), h('small', {}, after(x.ms))), x.text && h('p', {}, x.text), orderList(x.sorted),
    x.files.length > 0 && h('div.sent-pictures', {}, x.files.map((file) => h('button', { 'aria-label': `See ${x.name}’s picture bigger`, onclick: () => showPicture(file, x.name) }, h('img', { src: `/media/${file}`, alt: '' })))),
    !onmark && x.share !== undefined && h('small', {}, x.points ? `${x.points > 0 ? '+' : '−'}${score(Math.abs(x.points))}` : 'No points')),
  onmark && h('div.sent-marks', {}, marks([[1, 'Full'], [0.5, 'Half'], [0, 'None'], [-1, 'Wrong']], pays).map(([share, name]) => h('button.button.dark', { 'aria-pressed': String(x.share === share), 'data-keep': `${x.n} ${share}`, onclick: () => onmark(x.n, share) }, h('span', {}, name), h('small', {}, `${share > 0 ? '+' : share < 0 ? '−' : ''}${score(Math.round(x.stake * Math.abs(share)))}`)))))));
/** `mine`: leave out a player's own answer while they can still change it, as they have it in front of them. */
export const sentRows = (s, mine = false) => ({ pays: s.clue?.pays, rows: (s.clue?.sent ?? []).filter((x) => !mine || x.share !== undefined || s.clue.stage === 'answer').map((x) => { const who = contestants(s).find((y) => y.id === x.contestant); return { ...x, ...(x.option !== undefined && { text: optionName(s.clue.options[x.option]) }), stake: stakeOf(s, x.contestant), sorted: sortedBy(s, x.order), name: `${who?.name ?? 'Someone'}${s.settings.teams ? ` (${playerName(s, x.player)})` : ''}`, color: who?.color ?? 0 }; }) });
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
    h('ol.podium', {}, list.map((x) => h('li', { class: `hue-${x.color}` }, h('span.place', {}, String(list.filter((y) => y.score > x.score).length + 1)), x.members ? x.members.some((m) => m.face) && h('span.faces', {}, x.members.map(face)) : face(x), h('span.podium-name', {}, x.name), h('strong', {}, score(x.score))))),
  ];
});

export function volumeControl() {
  return h('div.row', {}, themeSwitch(), h('label.volume', {}, h('span', {}, 'Volume'), h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: getVolume(), oninput() { setVolume(Number(this.value)); } })));
}
export const connection = () => {
  const el = h('div.connection', { hidden: true, role: 'status' }, 'Connection lost. Getting you back in…');
  return { el, status: (s) => { el.hidden = s === 'on'; } };
};
