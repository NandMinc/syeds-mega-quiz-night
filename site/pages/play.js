// A player's page: pick a name, wait in the lobby, then watch and buzz.
import { api, ask, h, logo, region, toast } from '../lib/dom.js';
import { alarm, connect } from '../lib/live.js';
import { boardData, connection, makeBoard, makeClue, makeResults, makeScores, nameOf, playerName, scoreData, volumeControl } from '../lib/stage.js';

/** Says who this browser is, so a reload or a lost connection keeps your seat. */
function myKey() {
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
  const lost = connection();
  const live = connect(code, 'player', {
    state(next) { if (!next.you) return; s = next; render(); },
    status: lost.status,
    message(m) {
      if (m.t === 'open') live.send({ t: 'join', key: myKey() });
      if (m.t === 'who') askName();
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
    app.replaceChildren(h('main.welcome', {}, logo(), h('form.name-form', { onsubmit(event) { event.preventDefault(); localStorage.setItem('name', name.value); live.send({ t: 'join', key: myKey(), name: name.value }); } },
      h('p', {}, 'You’re joining'), h('h1', {}, about.title), h('label.field', {}, h('span', {}, 'What should we call you?'), name), h('button.button.primary.big', {}, 'Join the game'))));
    name.focus();
  }

  const changeName = async () => { const name = await ask('Your name', { yes: 'Change', input: { value: playerName(s, s.you), maxLength: 20 } }); if (name?.trim()) { localStorage.setItem('name', name); live.send({ t: 'rename', name }); } };
  const top = region('header.bar', (d) => [logo(true), h('span.bar-title', {}, d.title), volumeControl(), h('button.button.dark', { title: 'Change your name', onclick: changeName }, d.name)]);

  const lobby = region('main.lobby.waiting-room', (d) => [
    h('section.invite', {}, h('h1', {}, 'You’re in!'), h('p', {}, 'The host starts the game. Sound can come up, so check your volume.')),
    h('section.panel', {}, h('h2', {}, d.teams.length ? 'Pick a team' : `${d.players.length} ${d.players.length === 1 ? 'player' : 'players'}`),
      d.teams.length
        ? h('div.teams', {}, d.teams.map((t) => { const mine = d.players.some((p) => p.id === d.you && p.team === t.id); return h('button.team', { class: `hue-${t.color} ${mine ? 'chosen' : ''}`, 'aria-pressed': String(mine), 'data-keep': t.id, onclick: () => live.send({ t: 'team', team: t.id }) }, h('span.team-name', {}, t.name), h('span', {}, d.players.filter((p) => p.team === t.id).map((p) => p.name).join(', ') || 'Nobody yet')); }))
        : h('ul.people', {}, d.players.map((p) => h('li.person', { class: `hue-${p.color} ${p.online ? '' : 'away'}` }, p.id === d.you ? `${p.name} (you)` : p.name))))]);

  // The buzzer

  const words = h('strong');
  const small = h('span');
  const buzzer = h('button.buzzer', { type: 'button', onpointerdown(event) { if (event.button === 0) { event.preventDefault(); buzz(event.timeStamp); } }, onkeydown(event) { if (event.key === 'Enter' && !event.repeat) buzz(event.timeStamp); } }, h('span.dome', {}, words, small));
  const wake = alarm(live);
  const roundOf = () => `${s.clue.seq} ${s.clue.out.length} ${s.clue.openAt}`;

  /** `at` is when the finger went down, which is what counts, not when the message gets there. */
  function buzz(at) {
    if (!s?.clue || !['question', 'open'].includes(s.clue.stage) || buzzer.dataset.look === 'off') return;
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
    if (x.stage === 'loading') return look('off', 'Get ready', 'The question is coming');
    if (x.stage === 'answer') return look('off', x.result?.right && x.result.contestant === mine ? 'Nice!' : 'Answer', x.result?.right ? `${nameOf(s, x.result.contestant)} got it` : 'Nobody got it');
    if (x.stage === 'buzzed') return x.buzz.player === s.you ? look('won', 'Your turn!', 'Say your answer') : look('off', playerName(s, x.buzz.player), x.buzz.contestant === mine ? 'Your teammate is answering' : 'is answering');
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
  const clue = makeClue(live);
  const scores = makeScores();
  const results = makeResults();
  const stage = h('div.stage');
  const side = h('aside.side.player-side', {}, buzzer, scores.el);
  const table = h('main.table', {}, stage, side);
  let laid;

  function render() {
    top.set({ title: s.title, name: playerName(s, s.you) });
    if (s.phase === 'lobby') lobby.set({ players: s.players, teams: s.teams, you: s.you });
    else {
      const list = scoreData(s, s.you);
      scores.set(list);
      if (s.phase === 'over') results.set({ list: list.list });
      else board.set(boardData(s));
      const now = s.phase === 'over' ? results.el : s.phase === 'clue' ? clue.el : board.el;
      if (stage.firstChild !== now) stage.replaceChildren(now);
      clue.update(s);
      side.hidden = s.phase === 'over';
      table.classList.toggle('wide', side.hidden);
      buzzerState();
    }
    const layout = s.phase === 'lobby' ? 'lobby' : 'table';
    if (laid !== layout) { laid = layout; app.replaceChildren(top.el, lost.el, layout === 'lobby' ? lobby.el : table); }
  }
}
