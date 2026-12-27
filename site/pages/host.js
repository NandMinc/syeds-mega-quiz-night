// The host's page: the lobby, then the board with the controls beside it.
import { slideWords } from '/shared/board.js';
import { ask, copy, h, logo, region, toast } from '../lib/dom.js';
import { connect } from '../lib/live.js';
import { boardData, connection, contestants, makeBoard, makeClue, makeResults, makeScores, nameOf, playerName, scoreData, volumeControl } from '../lib/stage.js';

export async function host(app, code) {
  let s = null;
  const lost = connection();
  const live = connect(code, 'host', {
    state(next) { s = next; render(); },
    status: lost.status,
    message(m) {
      if (m.t === 'error') toast(m.message, true);
      if (m.t === 'refused' || m.t === 'closed') app.replaceChildren(h('main.message', {}, h('h1', {}, m.t === 'closed' ? 'This game has ended' : 'You can’t host this'), h('p', {}, m.message ?? ''), h('a.button.primary', { href: '/' }, 'Your boards')));
    },
  });
  const send = (t, more = {}) => live.send({ t, ...more });
  const address = `${location.host}/${code}`;

  const top = region('header.bar', (d) => [logo(true), h('span.bar-title', {}, d.title),
    d.phase !== 'lobby' && h('button.code-chip', { title: 'Copy the link', onclick: () => copy(`${location.origin}/${code}`, 'Link copied') }, h('span', {}, 'Code'), code),
    volumeControl(),
    ['board', 'clue'].includes(d.phase) && h('button.button.dark', { onclick: async () => { if (await ask('Finish the game?', { text: 'Everyone sees the final scores. You can come back to the board after.', yes: 'Finish' })) send('finish'); } }, 'Finish')]);

  // Lobby

  const toggle = (name, label, about, d) => h('label.switch', {}, h('input', { type: 'checkbox', 'data-keep': name, checked: d.settings[name], onchange() { send('settings', { changes: { [name]: this.checked } }); } }), h('span.knob', { 'aria-hidden': 'true' }), h('span', {}, h('strong', {}, label), h('small', {}, about)));
  const rules = (d) => [
    toggle('autoOpen', 'Open buzzers right away', 'Off: you open them, for example after reading aloud', d),
    toggle('penalty', 'Wrong answers lose points', 'Off: a wrong answer costs nothing', d)];
  const person = (d) => (p) => h('li.person', { class: `hue-${d.settings.teams ? d.teams.find((t) => t.id === p.team)?.color : p.color} ${p.online ? '' : 'away'}` }, h('span', {}, p.name),
    d.settings.teams && h('select', { 'aria-label': `${p.name}’s team`, onchange() { send('moveTo', { player: p.id, team: this.value }); } }, d.teams.map((t) => h('option', { value: t.id, selected: t.id === p.team }, t.name))),
    h('button.x', { title: `Remove ${p.name}`, 'aria-label': `Remove ${p.name}`, onclick: async () => { if (await ask(`Remove ${p.name}?`, { yes: 'Remove', danger: true })) send('kick', { player: p.id }); } }, '×'));
  const lobby = region('main.lobby', (d) => [
    h('section.invite', {}, h('p', {}, 'Go to ', h('strong', {}, location.host), ' and enter'), h('div.big-code', {}, [...code].map((x) => h('span', {}, x))),
      h('div.row', {}, h('button.button.primary', { onclick: () => copy(`https://${address}`.replace('https:', location.protocol), 'Link copied') }, 'Copy link'))),
    h('section.panel', {}, h('div.section-head', {}, h('h2', {}, d.players.length ? `${d.players.length} ${d.players.length === 1 ? 'player' : 'players'}` : 'Waiting for players'),
      d.settings.teams && h('div.row', {}, h('button.button.dark', { onclick: () => send('shuffle') }, 'Shuffle'), h('button.button.dark', { disabled: d.teams.length >= 8, onclick: () => send('addTeam') }, 'Add team'))),
    d.settings.teams
      ? h('div.teams', {}, d.teams.map((t) => h('div.team', { class: `hue-${t.color}` }, h('div.team-head', {}, h('button.team-name', { title: 'Rename', onclick: async () => { const name = await ask('Team name', { yes: 'Rename', input: { value: t.name, maxLength: 20 } }); if (name?.trim()) send('renameTeam', { team: t.id, name }); } }, t.name), d.teams.length > 2 && h('button.x', { 'aria-label': `Remove ${t.name}`, onclick: () => send('removeTeam', { team: t.id }) }, '×')), h('ul.people', {}, d.players.filter((p) => p.team === t.id).map(person(d))))))
      : d.players.length ? h('ul.people', {}, d.players.map(person(d))) : h('p.hint', {}, 'Names show up here as people join.')),
    h('section.panel', {}, h('h2', {}, 'Rules'), toggle('teams', 'Teams', 'Teammates share a score, and any of them can buzz', d), rules(d)),
    h('button.button.primary.huge', { onclick: async () => { if (d.players.length || await ask('Start without players?', { text: 'They can still join later with the code.', yes: 'Start' })) send('start'); } }, 'Start the game')]);

  // Game

  const board = makeBoard(async (c, r, used) => {
    if (!used) return send('pick', { c, r });
    if (await ask('Put this one back?', { text: 'It can be picked again. Scores stay as they are.', yes: 'Put it back' })) send('restore', { c, r });
  });
  const clue = makeClue(live);
  const results = makeResults();
  const scores = makeScores({
    async onscore(x) {
      const value = await ask(`${x.name}’s score`, { yes: 'Change', input: { type: 'number', step: 100, value: x.score } });
      if (value !== null && value.trim() !== '' && Number.isInteger(Number(value))) send('score', { id: x.id, score: Number(value) });
    },
    onturn: (x) => send('turn', { id: x.id }),
  });

  const KEYS = { ' ': 'Space', ArrowRight: '→', ArrowLeft: '←' };
  const button = (label, key, kind, act) => h('button.control', { class: kind, 'data-key': key.toLowerCase(), 'data-keep': label, onclick: act }, h('span', {}, label), h('kbd', {}, KEYS[key] ?? key));
  const inWords = (slides) => slides.map(slideWords).filter(Boolean).join('\n') || 'Nothing written';
  const controls = region('section.controls', (d) => {
    if (d.phase === 'board') {
      return [h('h2', {}, d.left ? (d.turn ? `${d.turn} picks` : 'Pick a question') : 'That was the last one'), h('p', {}, d.left ? `${d.left} left on the board. Click one to show it to everyone.` : 'Finish the game to show the final scores.'),
        !d.left && button('Finish the game', 'F', 'go', () => send('finish'))];
    }
    if (d.phase !== 'clue') return null;
    const { stage } = d;
    return [
      h('div.crib', {}, h('small', {}, 'Answer'), h('p', {}, inWords(d.answers))),
      d.notes && h('div.crib.crib-notes', {}, h('small', {}, 'Your notes'), h('p', {}, d.notes)),
      (d.next || d.back) && ['question', 'open', 'answer'].includes(stage) && h('div.steps', {}, d.count > 1 && h('small', {}, `Slide ${d.n + 1} of ${d.count}`),
        d.next && button(d.next === 'part' ? 'Show the next part' : 'Next slide', 'ArrowRight', '', () => send('next')),
        d.back && button('Go back', 'ArrowLeft', '', () => send('back'))),
      stage === 'loading' && h('p.waiting', {}, 'Loading on everyone’s devices…'),
      stage === 'question' && !d.allOut && button('Open buzzers', ' ', 'go', () => send('open')),
      stage === 'question' && d.allOut && h('p.waiting', {}, 'Everyone has had a go.'),
      stage === 'open' && h('p.waiting.live', {}, 'Buzzers are open'),
      stage === 'buzzed' && [h('p.answering', {}, h('strong', {}, d.buzzer), ' is answering'), h('div.pair', {}, button('Right', 'Y', 'right', () => send('judge', { right: true })), button('Wrong', 'N', 'wrong', () => send('judge', { right: false })))],
      ['question', 'open', 'buzzed'].includes(stage) && button('Show the answer', 'A', '', () => send('reveal')),
      stage === 'open' && button('Close buzzers', 'L', '', () => send('lock')),
      stage === 'answer' && button('Back to the board', ' ', 'go', () => send('close')),
      d.media && h('div.media-controls', {}, h('small', {}, 'Playback, for everyone'), h('div.row', {},
        h('button.button.dark', { onclick: () => send('media', { action: d.playing ? 'pause' : 'play' }) }, d.playing ? 'Pause' : 'Play'),
        h('button.button.dark', { onclick: () => send('media', { action: 'skip', pos: -5 }) }, 'Back 5 s'), h('button.button.dark', { onclick: () => send('media', { action: 'restart' }) }, 'Restart'))),
      stage !== 'answer' && h('button.link', { onclick: () => send('close', { played: false }) }, 'Picked by mistake? Put it back')];
  });
  const more = region('details.more', (d) => [h('summary', {}, 'Rules and players'), rules(d), h('ul.people', {}, d.players.map(person(d)))]);
  const over = region('section.controls', () => [h('h2', {}, 'Game over'), h('button.control.go', { onclick: () => { location.href = '/'; } }, 'Back to your boards'), h('button.control', { onclick: () => send('resume') }, 'Return to the board')]);

  const stage = h('div.stage');
  const side = h('aside.side');
  const table = h('main.table', {}, stage, side);
  const put = (parent, ...children) => { if (parent.childNodes.length !== children.length || children.some((x, i) => parent.childNodes[i] !== x)) parent.replaceChildren(...children); };
  let laid;

  function render() {
    top.set({ title: s.title, phase: s.phase });
    const people = { settings: s.settings, teams: s.teams, players: s.players };
    if (s.phase === 'lobby') lobby.set(people);
    else {
      more.set(people);
      const list = scoreData(s);
      scores.set(list);
      if (s.phase === 'over') { results.set({ list: list.list }); clue.clear(); over.set({}); put(stage, results.el); put(side, over.el); } else {
        const x = s.clue;
        controls.set({
          phase: s.phase, stage: x?.stage, answers: x?.answers, notes: x?.notes, next: x?.next, n: x?.n, count: x?.count, back: Boolean(x?.n || x?.step), buzzer: x?.buzz && playerName(s, x.buzz.player), media: Boolean(x?.media), playing: x?.media?.playing,
          allOut: Boolean(x) && s.players.length > 0 && contestants(s).every((y) => x.out.includes(y.id)), turn: s.turn && nameOf(s, s.turn),
          left: s.board.flatMap((c) => c.clues).filter((y) => !y.used && !y.empty).length,
        });
        board.set(boardData(s));
        put(stage, s.phase === 'clue' ? clue.el : board.el);
        clue.update(s);
        put(side, controls.el, scores.el, more.el);
      }
    }
    const layout = s.phase === 'lobby' ? 'lobby' : 'table';
    if (laid !== layout) { laid = layout; app.replaceChildren(top.el, lost.el, layout === 'lobby' ? lobby.el : table); }
    document.body.className = 'night';
  }
  addEventListener('keydown', (event) => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open]') || event.target.matches('input, textarea, select')) return;
    const control = controls.el.isConnected && [...controls.el.querySelectorAll('[data-key]')].find((b) => b.dataset.key === event.key.toLowerCase());
    if (!control) return;
    event.preventDefault();
    control.click();
  });
}
