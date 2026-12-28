// A player's page: pick a name, wait in the lobby, then watch and buzz.
import { LIMITS } from '/shared/board.js';
import { isUsable, needsClue, needsTarget } from '/shared/cards.js';
import { api, ask, h, logo, pickOne, region, score, toast } from '../lib/dom.js';
import { face, facePicker } from '../lib/face.js';
import { alarm, connect } from '../lib/live.js';
import { boardData, connection, makeBoard, makeClue, makeNews, makeOptions, makeResults, makeScores, makeSent, makeSheets, mayPick, myId, myPick, nameOf, optionData, playerName, scoreData, sentRows, sheetRows, volumeControl } from '../lib/stage.js';
import { makeOrder } from '../lib/order.js';
import { ACCEPT, sendFace, sendPicture } from '../lib/upload.js';

/** The player in a practice game (practice.js) joins by itself, and isn't the person whose browser it is. */
const TEST = new URLSearchParams(location.search).has('test') ? 'test-player-of-a-practice-game' : null;

/** Says who this browser is, so a reload or a lost connection keeps your seat. */
function myKey() {
  if (TEST) return TEST;
  let key = localStorage.getItem('player');
  if (!key) {
    key = [...crypto.getRandomValues(new Uint8Array(20))].map((b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem('player', key);
  }
  return key;
}

export async function play(app, code) {
  document.body.className = 'night';
  const about = await api(`/api/games/${code}`);
  document.title = `${about.title} · Syed’s Mega Quiz Night`;
  const leave = (title, text) => { live.stop(); app.replaceChildren(h('main.message', {}, h('h1', {}, title), h('p', {}, text), h('a.button.primary', { href: '/' }, 'Back to the start'))); };

  let s = null;
  let [pressed, early] = [null, 0]; // the clue and round of buzzing I pressed in, and until when pressing too soon locks me out
  let newFace = null; // chosen while joining, and sent once I'm in
  async function changeFace(blob) {
    if (blob === null) return live.send({ t: 'noFace' });
    try { await sendFace(code, myKey(), blob); } catch (error) { toast(`Your picture didn’t work: ${error.message} Press your name to try again.`, true); }
  }
  const lost = connection();
  const live = connect(code, 'player', {
    state(next) { if (!next.you) return; s = next; render(); if (newFace) { const blob = newFace; newFace = null; changeFace(blob); } },
    status: lost.status,
    message(m) {
      if (m.t === 'open') live.send({ t: 'join', key: myKey() });
      if (m.t === 'who') { if (TEST) live.send({ t: 'join', key: TEST, name: 'Test player' }); else askName(); }
      if (m.t === 'error') { toast(m.message, true); if (!s) askName(); }
      if (m.t === 'early') { early = m.until; pressed = null; buzzerState(); }
      if (m.t === 'kicked') leave('You were removed', 'The host took you out of this game.');
      if (m.t === 'closed') leave('This game has ended', 'Thanks for playing!');
      if (m.t === 'refused') leave('You can’t join', m.message);
    },
  });

  function askName() {
    if (app.querySelector('.name-form')) return;
    const name = h('input', { type: 'text', maxLength: 20, required: true, autocomplete: 'nickname', value: localStorage.getItem('name') ?? '', 'aria-label': 'Your name', placeholder: 'Your name' });
    const picker = facePicker();
    const form = h('form.name-form', { async onsubmit(event) { event.preventDefault(); newFace = await picker.picked() ?? null; localStorage.setItem('name', name.value); live.send({ t: 'join', key: myKey(), name: name.value }); } },
      h('p', {}, 'You’re joining'), h('h1', {}, about.title), h('label.field', {}, h('span', {}, 'What should we call you?'), name), picker.el, h('button.button.primary.big', {}, 'Join the game'));
    picker.listen(form);
    app.replaceChildren(h('main.welcome', {}, logo(), form));
    name.focus();
  }

  function changeMe() {
    const me = s.players.find((p) => p.id === s.you);
    const name = h('input', { type: 'text', maxLength: 20, required: true, value: me.name, 'aria-label': 'Your name' });
    const picker = facePicker({ name: me.name, file: me.face, color: me.color });
    const form = h('form', { async onsubmit(event) {
      event.preventDefault();
      const blob = await picker.picked();
      dialog.close();
      if (name.value.trim() && name.value !== me.name) { if (!TEST) localStorage.setItem('name', name.value); live.send({ t: 'rename', name: name.value }); }
      if (blob !== undefined) changeFace(blob);
    } }, h('h2', {}, 'You'), h('label.field', {}, h('span', {}, 'Name'), name), picker.el,
    h('div.row.end', {}, h('button.button', { type: 'button', onclick: () => dialog.close() }, 'Cancel'), h('button.button.primary', {}, 'Change')));
    picker.listen(form);
    const dialog = h('dialog.ask', { onclose: () => dialog.remove() }, form);
    document.body.append(dialog);
    dialog.showModal();
  }
  const top = region('header.bar', (d) => [logo(true), h('span.bar-title', {}, d.title), volumeControl(), h('button.button.dark.me', { title: 'Change your name or picture', onclick: changeMe }, face(d), d.name)]);

  const lobby = region('main.lobby.waiting-room', (d) => [
    h('section.invite', {}, h('h1', {}, 'You’re in!'), h('p', {}, 'The host starts the game. Sound can come up, so check your volume.')),
    h('section.panel', {}, h('h2', {}, d.teams.length ? 'Pick a team' : `${d.players.length} ${d.players.length === 1 ? 'player' : 'players'}`),
      d.teams.length
        ? h('div.teams', {}, d.teams.map((t) => { const mine = d.players.some((p) => p.id === d.you && p.team === t.id); return h('button.team', { class: `hue-${t.color} ${mine ? 'chosen' : ''}`, 'aria-pressed': String(mine), 'data-keep': t.id, onclick: () => live.send({ t: 'team', team: t.id }) }, h('span.team-name', {}, t.name), h('span.team-members', {}, d.players.some((p) => p.team === t.id) ? d.players.filter((p) => p.team === t.id).map((p) => h('span', {}, face(p), p.name)) : 'Nobody yet')); }))
        : h('ul.people', {}, d.players.map((p) => h('li.person', { class: `hue-${p.color} ${p.online ? '' : 'away'}` }, face(p), p.id === d.you ? `${p.name} (you)` : p.name)))),
    d.choices.length > 0 && h('section.panel', {}, h('h2', {}, 'Choose yours'), h('div.hand', {}, d.choices.map((card) => cardButton(card, { chosen: d.hand.some((x) => x.card === card.id), act: () => live.send({ t: 'choose', card: card.id }) }))))]);

  // Gimmicks

  const cardButton = (card, { chosen, act, note = '', off = false }) => h('button.gimmick', { class: card.kind, 'aria-pressed': chosen === undefined ? null : String(chosen), disabled: off || !act, 'data-keep': card.id, onclick: act }, h('strong', {}, card.name, note && h('small', {}, note)), h('span', {}, card.text));
  async function useCard(card) {
    let target;
    if (needsTarget(card)) {
      const me = s.players.find((p) => p.id === s.you);
      target = await pickOne(card.name, s.players.filter((p) => p.id !== s.you && (!s.settings.teams || p.team !== me.team)).map((p) => ({ value: p.id, name: p.name })), 'On who?');
      if (!target) return;
    } else if (!await ask(`Use ${card.name}?`, { text: card.text, yes: 'Use it' })) return;
    live.send({ t: 'card', card: card.id, ...(target && { target }) });
  }
  const hand = region('section.hand', (d) => [
    ...d.hand.map(({ card, left }) => ({ card: d.cards.find((x) => x.id === card), left })).filter((x) => x.card).map(({ card, left }) => cardButton(card, {
      act: isUsable(card) ? () => useCard(card) : null, off: left === 0 || (needsClue(card) && !d.clueUp), note: !isUsable(card) ? '' : left === null ? 'Any time' : left === 0 ? 'Used' : `${left} left` })),
    ...d.choices.map((card) => cardButton(card, { note: 'Choose', act: async () => { if (await ask(`Choose ${card.name}?`, { text: card.text, yes: 'Choose' })) live.send({ t: 'choose', card: card.id }); } }))]);
  /** Cards to choose from: all of them before the game, and only the kinds they have none of after that. */
  function choices() {
    const all = s.cards.filter((x) => x.deal === 'choose');
    return s.phase === 'lobby' ? all : all.filter((x) => !all.some((y) => y.kind === x.kind && s.hand.some((z) => z.card === y.id)));
  }

  // The final question

  let sending;
  const sendAnswer = (text) => { if (s.clue?.stage === 'writing') live.send({ t: 'write', text }); }; // time may have run out while typing
  const final = region('section.final', (d) => {
    if (d.stage === 'wager' && (d.open === false || (d.fixed && d.wager !== null))) return h('div.panel', {}, h('h2', {}, d.wager === null ? 'No wager' : `You wager ${score(d.wager)}`), h('p', {}, d.open === false ? 'The host decides your wager.' : 'It’s in, and can’t be changed.'));
    if (d.stage === 'wager') {
      const input = h('input', { type: 'number', min: d.least, max: d.most, step: 1, required: true, inputMode: 'numeric', 'aria-label': 'Your wager', value: d.wager ?? '' });
      return h('form.panel', { onsubmit(event) { event.preventDefault(); live.send({ t: 'wager', n: Number(input.value) }); } }, h('h2', {}, d.daily ? 'Daily Double!' : 'Your wager'), h('p', {}, `From ${score(d.least)} to ${score(d.most)}. ${d.fixed ? 'You can’t change it after. ' : ''}${d.safe ? 'A wrong answer costs nothing. ' : ''}${d.daily ? 'You answer this one alone. Right wins your wager, wrong loses it.' : 'The others can’t see it.'}`), input, h('button.button.primary.big', {}, d.wager === null ? 'Wager' : 'Change wager'), d.wager !== null && h('p', {}, `You wagered ${d.wager}.`));
    }
    const text = h('textarea', { rows: 4, maxLength: LIMITS.answer, value: d.locked ? d.answer : drafts.get(d.seq) ?? d.answer, disabled: d.locked, 'aria-label': 'Your answer', placeholder: d.locked ? 'No answer' : 'Write your answer', oninput() { drafts.set(d.seq, this.value); clearTimeout(sending); sending = setTimeout(() => sendAnswer(this.value), 250); }, onchange() { clearTimeout(sending); sendAnswer(this.value); } });
    return h('div.panel', {}, h('h2', {}, 'Your answer'), text, h('p', {}, d.locked ? 'Answers are in.' : 'It’s sent as you type. The others can’t see it.'));
  });
  const drafts = new Map(); // clue → what's typed, so a redraw doesn't lose it
  const sheets = makeSheets();
  const sent = makeSent();

  // Questions where everyone sends in an answer

  const sorter = makeOrder((order) => { if (s.clue?.stage === 'writing') live.send({ t: 'write', order }); else if (s.clue?.stage === 'sending') live.send({ t: 'send', order }); });
  const MOST_PICTURES = 4;
  let draft = { seq: null, text: '', files: [], sending: 0, last: 0 };
  async function addPictures(list) {
    const mine = draft;
    for (const file of [...list].filter((x) => x.type.startsWith('image/')).slice(0, Math.max(0, MOST_PICTURES - mine.files.length - mine.sending))) {
      mine.sending += 1;
      render();
      try { mine.files.push(await sendPicture(code, myKey(), file)); } catch (error) { toast(error.message, true); }
      mine.sending -= 1;
      render();
    }
  }
  const reply = region('section.reply', (d) => {
    const change = d.mine && d.mine.share === undefined;
    if (d.done) return h('div.panel', {}, h('h2', {}, d.done));
    const number = ['near', 'under'].includes(d.kind);
    const pictures = d.kind === 'image' && [
      h('div.sent-pictures', {}, d.files.map((file, i) => h('button', { 'aria-label': `Take picture ${i + 1} off`, title: 'Take it off', onclick() { draft.files = draft.files.filter((x) => x !== file); render(); } }, h('img', { src: `/media/${file}`, alt: '' }), h('span', { 'aria-hidden': 'true' }, '×')))),
      h('label.drop.add-pictures', { class: d.files.length + d.sending >= MOST_PICTURES ? 'off' : '' }, h('input', { type: 'file', accept: ACCEPT.image, multiple: true, disabled: d.files.length + d.sending >= MOST_PICTURES || !d.open, onchange() { addPictures(this.files); this.value = ''; } }),
        h('strong', {}, d.sending ? 'Sending your picture…' : 'Add a picture'), h('span', {}, `Choose, drop or paste. Up to ${MOST_PICTURES}`))];
    return h('form.panel', { onsubmit(event) { event.preventDefault(); live.send({ t: 'send', text: draft.text, files: draft.files }); } },
      h('h2', {}, change ? 'Sent!' : number ? 'Your number' : 'Your answer'), number && h('p', {}, d.kind === 'under' ? 'The closest wins, without going over.' : 'The closest wins.'),
      h('p', {}, !d.open ? 'You can send it when the host says go.' : change ? 'Sending again replaces it, with the new time.' : d.mine ? 'That one is marked. You can try again.' : 'The others can’t see it until it’s marked.'),
      number ? h('input', { type: 'text', inputMode: 'decimal', maxLength: 30, autocomplete: 'off', value: draft.text, 'data-keep': 'reply', 'aria-label': 'Your number', placeholder: 'For example 1200', oninput() { draft.text = this.value; } })
        : h('textarea', { rows: 3, maxLength: LIMITS.answer, value: draft.text, 'data-keep': 'reply', 'aria-label': 'Your answer', placeholder: d.kind === 'image' ? 'Anything to say with it?' : 'Write your answer', oninput() { draft.text = this.value; } }),
      pictures, h('button.button.primary.big', { disabled: !d.open || d.sending > 0, 'data-keep': 'send' }, change ? 'Send again' : 'Send'), d.others > 0 && h('small', {}, `${d.others} sent so far`));
  });
  function showReply(x) {
    if (draft.seq !== x.seq) draft = { seq: x.seq, text: '', files: [], sending: 0, last: 0 };
    const me = s.players.find((p) => p.id === s.you);
    const mine = x.sent.filter((y) => y.contestant === (s.settings.teams ? me.team : me.id)).at(-1);
    // A new answer starts empty once the last one didn't make it
    if (mine?.share !== undefined && draft.last !== mine.n) Object.assign(draft, { text: '', files: [], last: mine.n });
    const done = mine?.share > 0 ? 'You got points!' : x.stage === 'answer' ? 'Answers are in' : x.blocked?.includes(s.settings.teams ? me.team : me.id) ? 'You’re blocked on this one' : '';
    if (x.reply === 'order') {
      const change = mine && mine.share === undefined;
      return sorter.update({ seq: x.seq, items: x.items, mine: mine?.order, open: x.stage === 'sending', off: Boolean(done), done: Boolean(done), live: false, title: done || (change ? 'Sent!' : 'Put these in order'), button: done ? '' : change ? 'Send again' : 'Send my order',
        note: done ? '' : !x.items ? 'The list comes up when the host says go.' : x.stage !== 'sending' ? 'The host isn’t taking answers now.' : change ? 'Sending again replaces it, with the new time.' : mine ? 'That one is marked. You can try again.' : 'Drag them, first to last. The others can’t see it until it’s marked.' });
    }
    reply.set({ seq: x.seq, kind: x.reply, open: x.stage === 'sending', done, mine: mine && { n: mine.n, share: mine.share }, files: [...draft.files], sending: draft.sending, others: x.sentBy.length });
  }
  /** The countdown is over: what's written but not sent goes as it is, so nobody loses it. */
  const endOfTime = alarm(live);
  function flush() {
    const x = s?.clue;
    if (!x) return;
    if (x.stage === 'writing' && !x.mixed && drafts.has(x.seq)) { clearTimeout(sending); sendAnswer(drafts.get(x.seq)); }
    if (x.stage === 'sending' && draft.seq === x.seq && (draft.text.trim() || draft.files.length) && !reply.el.hidden) {
      const mine = x.sent.filter((y) => y.contestant === myId(s) && y.share === undefined).at(-1);
      if (!mine) live.send({ t: 'send', text: draft.text, files: draft.files });
    }
    if (x.reply === 'order') sorter.flush();
  }
  const takesPictures = () => s?.clue?.reply === 'image' && s.clue.stage === 'sending' && !document.querySelector('dialog[open]');
  addEventListener('paste', (event) => { if (takesPictures() && event.clipboardData.files.length) { event.preventDefault(); addPictures(event.clipboardData.files); } });
  addEventListener('dragover', (event) => { if (s?.clue?.reply === 'image') event.preventDefault(); });
  addEventListener('drop', (event) => { if (s?.clue?.reply !== 'image') return; event.preventDefault(); if (takesPictures()) addPictures(event.dataTransfer.files); });

  // The buzzer

  const words = h('strong');
  const small = h('span');
  const buzzer = h('button.buzzer', { type: 'button', onpointerdown(event) { if (event.button === 0) { event.preventDefault(); buzz(event.timeStamp); } }, onkeydown(event) { if (event.key === 'Enter' && !event.repeat) buzz(event.timeStamp); } }, h('span.dome', {}, words, small));
  const wake = alarm(live);
  const roundOf = () => `${s.clue.seq} ${s.clue.out.length} ${s.clue.openAt}`;

  /** `at` is when the finger went down, which is what counts, not when the message gets there. */
  function buzz(at) {
    if (!s?.clue || s.clue.reply || !['question', 'open'].includes(s.clue.stage) || buzzer.dataset.look === 'off') return;
    const moment = live.now(at);
    if (moment < early || moment < s.clue.showAt) return;
    if (s.clue.stage === 'open' && moment >= s.clue.openAt) {
      if (pressed === roundOf()) return;
      pressed = roundOf();
      navigator.vibrate?.(30);
    }
    live.send({ t: 'buzz', at: moment });
    buzzerState();
  }
  function look(kind, big, little = '') {
    buzzer.dataset.look = kind;
    words.textContent = big;
    small.textContent = little;
    buzzer.setAttribute('aria-disabled', String(!['ready', 'wait'].includes(kind)));
  }
  function buzzerState() {
    const x = s?.clue;
    if (!x) return look('off', 'Buzzer', s?.turn ? `${nameOf(s, s.turn)} picks next` : 'Waiting for a question');
    const me = s.players.find((p) => p.id === s.you);
    const mine = s.settings.teams ? me.team : me.id;
    const now = live.now();
    if (x.daily && x.stage !== 'answer' && x.daily.contestant !== mine) return look('off', 'Daily Double', x.daily.contestant === null ? 'Who plays it?' : `${nameOf(s, x.daily.contestant)} plays this one alone`);
    if (!x.asks) return look('off', 'Buzzer', 'Nothing to buzz for yet');
    if (x.talk && x.stage !== 'answer') return look('off', 'Listen', 'This one goes without buzzers');
    if (x.blocked?.includes(mine)) return look('off', 'Blocked', 'You can’t buzz on this one');
    if (x.stage === 'loading') return look('off', 'Get ready', 'The question is coming');
    if (x.stage === 'answer') return look('off', x.talk ? 'Answer' : x.result?.right && x.result.contestant === mine ? 'Nice!' : 'Answer', x.result?.right ? `${nameOf(s, x.result.contestant)} got it` : x.talk ? '' : 'Nobody got it');
    if (x.stage === 'buzzed') return x.buzz.player === s.you ? look('won', 'Your turn!', x.after === 'spot' ? (x.spots?.some((y) => y.player === s.you && y.right === undefined) ? 'Click again to move it' : 'Click the spot on the slide') : 'Say your answer') : look('off', playerName(s, x.buzz.player), x.buzz.contestant === mine ? 'Your teammate is answering' : 'is answering');
    if (x.out.includes(mine)) return look('off', 'Locked', s.settings.teams ? 'Your team has had a go' : 'You’ve had your go');
    if (now < early) { wake(early, buzzerState); return look('early', 'Too soon!', 'Wait a moment'); }
    if (x.stage === 'open') {
      if (pressed === roundOf()) return look('sent', 'Buzzed!', 'Checking who was first');
      if (now >= x.openAt) return look('ready', 'Buzz!', matchMedia('(pointer: fine)').matches ? 'Click or press Space' : 'Tap');
      wake(x.openAt, buzzerState);
    }
    return look('wait', 'Wait…', 'Buzzers aren’t open yet');
  }
  addEventListener('keydown', (event) => {
    if (event.key !== ' ' || event.target.matches('input, textarea, select') || document.querySelector('dialog[open]') || !buzzer.isConnected) return;
    event.preventDefault();
    if (!event.repeat) buzz(event.timeStamp);
  });
  addEventListener('keyup', (event) => { if (event.key === ' ' && event.target === buzzer) event.preventDefault(); });

  const board = makeBoard();
  // The finger that just buzzed is still over the place where the options come up
  let [canPick, pickTimer] = [false, null];
  const pick = (n) => { if (canPick) live.send(s.clue.reply === 'pick' ? { t: 'send', option: n } : { t: 'option', n }); };
  const options = makeOptions(pick);
  const clue = makeClue(live, { onpick: pick, canPick: () => canPick, onspot: (x, y) => live.send({ t: 'spot', x, y }) });
  const scores = makeScores();
  const results = makeResults();
  const stage = h('div.stage');
  const side = h('aside.side.player-side', {}, buzzer, options.el, final.el, reply.el, sorter.el, sent.el, hand.el, sheets.el, scores.el);
  const table = h('main.table', {}, stage, side);
  let laid;
  const news = makeNews();

  function render() {
    news(s);
    top.set({ title: s.title, name: playerName(s, s.you), face: s.players.find((p) => p.id === s.you)?.face, color: s.players.find((p) => p.id === s.you)?.color });
    if (s.phase === 'lobby') lobby.set({ players: s.players, teams: s.teams, you: s.you, choices: choices(), hand: s.hand });
    else {
      const list = scoreData(s, s.you);
      scores.set(list);
      if (s.phase === 'over') results.set({ list: list.list });
      else board.set(boardData(s));
      const now = s.phase === 'over' ? results.el : s.phase === 'clue' ? clue.el : board.el;
      if (stage.firstChild !== now) stage.replaceChildren(now);
      const picking = mayPick(s);
      if (!picking) { clearTimeout(pickTimer); [canPick, pickTimer] = [false, null]; } else pickTimer ??= setTimeout(() => { canPick = true; render(); }, 450);
      clue.update(s);
      const x = s.clue;
      const inFinal = x?.kind === 'final' && !x.asks && x.type !== 'slides' && s.final;
      const all = x?.reply === 'pick';
      options.set(optionData(s, !picking ? (all && x.stage === 'question' ? 'Get ready to pick' : '') : !all ? 'Your turn! Pick one' : myPick(s) === undefined ? 'Pick one' : 'Picked. You can still change it', canPick));
      endOfTime(x?.timer ? x.timer.ends : Infinity, () => { if (x.timer) flush(); });
      options.el.hidden = !x?.options;
      side.classList.toggle('picking', picking);
      const mine = inFinal && s.final.sheets[myId(s)];
      const daily = x?.daily && x.stage === 'wager' && x.daily.contestant === myId(s);
      final.el.hidden = !daily && (!mine || x.stage === 'loading');
      if (daily) final.set({ stage: 'wager', daily: true, least: 1, most: x.daily.most, wager: x.daily.wager });
      if (mine) final.set(x.stage === 'wager' ? { stage: 'wager', least: s.final.least, most: s.final.most, open: s.final.open, fixed: s.final.fixed, safe: s.final.safe, wager: mine.wager } : { seq: x.seq, locked: x.stage !== 'writing', ...(x.stage === 'writing' ? { answer: s.settings.teams ? undefined : '' } : { answer: mine.answer }) });
      const sends = Boolean(x?.reply) && !inFinal && !all;
      const sorts = x?.reply === 'order';
      reply.el.hidden = !sends || sorts || x.stage === 'loading';
      if (!sorts || x.stage === 'loading' || (inFinal && (!mine || x.stage === 'wager' || mine.share !== undefined))) { sorter.update(null); if (inFinal && sorts && x.stage !== 'wager') final.el.hidden = true; }
      else if (inFinal) { final.el.hidden = true; sorter.update({ seq: x.seq, items: x.items, mine: mine.order, live: true, open: true, off: x.stage !== 'writing', title: 'Your order', button: x.stage === 'writing' && !mine.order ? 'This is my order' : '',
        note: x.stage !== 'writing' ? (mine.order ? 'Answers are in.' : 'Time’s up. You didn’t send an order.') : !x.items ? 'The list comes up with the question.' : mine.order ? 'It’s sent each time you move something. The others can’t see it.' : 'Drag them, first to last.' }); }
      sent.el.hidden = !sends;
      if (sends && x.stage !== 'loading') { showReply(x); sent.set(sentRows(s, true)); }
      buzzer.hidden = Boolean(inFinal) || sends || picking || all || Boolean(daily);
      hand.el.hidden = Boolean(inFinal);
      hand.set({ hand: s.hand, cards: s.cards, choices: choices(), clueUp: Boolean(x?.asks) && x.stage !== 'answer' });
      sheets.set(sheetRows(s, false));
      side.hidden = s.phase === 'over';
      table.classList.toggle('wide', side.hidden);
      buzzerState();
    }
    const layout = s.phase === 'lobby' ? 'lobby' : 'table';
    if (laid !== layout) { laid = layout; app.replaceChildren(top.el, lost.el, layout === 'lobby' ? lobby.el : table); }
  }
}
