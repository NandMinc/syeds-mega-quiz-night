// The host's page: the lobby, then the board with the controls beside it.
import { isEmptySlide, LIMITS, LISTS, NUMBERS, readNumber, REPLIES, WAGERS } from '/shared/board.js';
import { DEALS } from '/shared/cards.js';
import { atStep } from '/shared/free.js';
import { makeSheet } from '../lib/free.js';
import { makeSlide } from '../lib/slide.js';
import { ask, copy, h, logo, pickOne, region, score, toast } from '../lib/dom.js';
import { face } from '../lib/face.js';
import { connect } from '../lib/live.js';
import { boardData, connection, contestants, makeBoard, makeClue, makeNews, makeOptions, makeResults, makeScores, makeSent, makeSheets, nameOf, optionData, orderList, playerName, scoreData, sentRows, sheetRows, sortedBy, stakeOf, volumeControl } from '../lib/stage.js';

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
    ['board', 'clue'].includes(d.phase) && h('button.button.dark', { onclick: async () => { if (await ask('Finish the game?', { text: `Everyone sees the final scores${s.trial ? '' : ', and they’re kept with your board'}. You can come back to the board after.`, yes: 'Finish' })) send('finish'); } }, 'Finish')]);

  // Lobby

  const toggle = (name, label, about, d) => h('label.switch', {}, h('input', { type: 'checkbox', 'data-keep': name, checked: d.settings[name], onchange() { send('settings', { changes: { [name]: this.checked } }); } }), h('span.knob', { 'aria-hidden': 'true' }), h('span', {}, h('strong', {}, label), h('small', {}, about)));
  const rules = (d) => [
    toggle('autoOpen', 'Open buzzers right away', 'Off: you open them, for example after reading aloud', d),
    toggle('penalty', 'Wrong answers lose points', 'Off: a wrong answer costs nothing', d)];
  const person = (d) => (p) => h('li.person', { class: `hue-${d.settings.teams ? d.teams.find((t) => t.id === p.team)?.color : p.color} ${p.online ? '' : 'away'}` }, p.face ? h('button.face-off', { title: 'Take their picture off', 'aria-label': `Take ${p.name}’s picture off`, onclick: async () => { if (await ask(`Take ${p.name}’s picture off?`, { yes: 'Take it off' })) send('noFace', { player: p.id }); } }, face(p)) : face(p), h('span', {}, p.name),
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
    d.cards.length > 0 && h('section.panel', {}, h('h2', {}, 'Gimmicks'), h('ul.gimmick-list', {}, d.cards.map((x) => h('li', {}, h('strong', {}, x.name), ` ${DEALS[x.deal]}`)))),
    h('button.button.primary.huge', { onclick: async () => { if (d.players.length || await ask('Start without players?', { text: 'They can still join later with the code.', yes: 'Start' })) send('start'); } }, 'Start the game')]);

  // Game

  const board = makeBoard(async (c, r, used) => {
    if (!used) return send('pick', { c, r });
    if (await ask('Put this one back?', { text: 'It can be picked again. Scores stay as they are.', yes: 'Put it back' })) send('restore', { c, r });
  });
  const clue = makeClue(live, { onplay: (action) => (action === 'next' ? send('next') : send('media', { action })) });
  const results = makeResults();
  const scores = makeScores({
    async onscore(x) {
      const value = await ask(`${x.name}’s score`, { yes: 'Change', input: { type: 'number', step: 100, value: x.score } });
      if (value !== null && value.trim() !== '' && Number.isInteger(Number(value))) send('score', { id: x.id, score: Number(value) });
    },
    onturn: (x) => send('turn', { id: x.id }),
  });

  const ONWARD = { slides: 'Next slides', wager: 'On to the wagers', question: 'Show the question' };
  const KEYS = { ' ': 'Space', ArrowRight: '→', ArrowLeft: '←' };
  const button = (label, key, kind, act, more) => h('button.control', { class: kind, 'data-key': key.toLowerCase(), 'data-keep': label, onclick: act, ...more }, h('span', {}, label), h('kbd', {}, KEYS[key] ?? key));
  let byHand = false;
  let stepped = ''; // the question that has had something to click through. Its buttons then stay until it's over
  const canStep = (stage) => ['question', 'open', 'sending', 'answer', 'info', 'writing', 'locked'].includes(stage);
  // The answer's slides, small, with everything on them that comes in by click. Pressing one shows it big, on this screen only
  const hasLook = (slide) => slide.layout === 'free' || Boolean(slide.media);
  const whole = (slide) => (slide.layout === 'free' ? atStep(slide, Infinity) : slide);
  function answerSlide(slide) {
    let small = h('span', {}, 'Play it here');
    if (slide.layout === 'free') { const sheet = makeSheet({ still: true }); sheet.draw(whole(slide)); small = sheet.el; } else if (!slide.media || slide.media.kind === 'image') small = makeSlide(slide).el;
    return h('button.crib-slide', { 'aria-label': 'See the answer’s slide bigger, only for you', onclick() {
      const big = makeSlide(whole(slide), { controls: true });
      const dialog = h('dialog.crib-big', { onclose() { big.destroy(); dialog.remove(); } }, h('div.slide-frame', {}, big.el), h('div.row', {}, h('span', {}, 'Only you see this.'), h('button.button', { onclick: () => dialog.close() }, 'Close')));
      document.body.append(dialog);
      dialog.showModal();
    } }, h('div.slide-frame', {}, small));
  }
  /** Everyone's answers side by side, to be clicked from best to worst. */
  function choosePlaces() {
    const isFinal = s.clue.kind === 'final' && !s.clue.asks;
    const { pays } = s.clue;
    const all = (isFinal ? sheetRows(s, true).rows.filter((x) => x.order || x.answer).map((x) => ({ ...x, text: x.answer, files: [] })) : sentRows(s).rows.filter((x, i, rows) => rows.findLastIndex((y) => y.contestant === x.contestant) === i).map((x) => ({ ...x, id: x.contestant })));
    const { seq, value } = s.clue;
    const picked = [];
    const gets = (x, place) => { if (!pays) return ['Full points', 'Half'][place] ?? 'No points'; const n = Math.round(stakeOf(s, x.id) * (pays[place] ?? pays.at(-1))); return n ? `${n > 0 ? '+' : '−'}${Math.abs(n)}` : 'Nothing'; };
    const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th'}`;
    const cards = h('div.place-cards');
    const give = h('button.button.primary', { onclick() { if (s.clue?.seq === seq) send('markPlaces', { ids: picked }); dialog.close(); } }, 'Give the points');
    const dialog = h('dialog.places', { onclose: () => dialog.remove() }, h('h2', {}, 'Who gets which place?'), h('p', {}, `Click the best one first, then the next. ${pays ? 'Whoever you leave out comes after the others.' : `First gets ${value}, second half. You can leave the rest.`}`), cards,
      h('div.row.end', {}, h('button.button', { onclick: () => dialog.close() }, 'Cancel'), h('button.button', { onclick() { picked.length = 0; draw(); } }, 'Start over'), give));
    function draw() {
      const held = cards.contains(document.activeElement) ? document.activeElement.dataset.id : null;
      give.disabled = !picked.length;
      cards.replaceChildren(...all.map((x) => {
        const place = picked.indexOf(x.id);
        return h('button.place-card', { class: `hue-${x.color}`, 'data-id': x.id, 'aria-pressed': String(place >= 0), onclick() { if (place >= 0) picked.splice(place, 1); else picked.push(x.id); draw(); } },
          h('div.sent-head', {}, h('strong', {}, x.name), h('span.place-badge', {}, place < 0 ? '' : ordinal(place + 1))), h('small', {}, place < 0 ? 'No place yet' : gets(x, place)),
          x.text && h('p', {}, x.text), x.files.map((file) => h('img.place-picture', { src: `/media/${file}`, alt: `Sent by ${x.name}` })), orderList(x.sorted));
      }));
      if (held) cards.querySelector(`[data-id="${held}"]`)?.focus();
    }
    draw();
    document.body.append(dialog);
    dialog.showModal();
  }
  const sent = makeSent((n, share) => send('markSent', { n, share }));
  const options = makeOptions((n) => send('rightOption', { n }));
  /** What the next click shows, small. */
  const comingUp = (slide) => { if (slide.layout !== 'free' && slide.media && slide.media.kind !== 'image') return h('span', {}, slide.media.sound || slide.media.kind === 'audio' ? 'A sound' : 'A video'); if (slide.layout !== 'free') return makeSlide(slide).el; const sheet = makeSheet({ still: true }); sheet.draw(slide); return sheet.el; };
  async function countdown(own) {
    const kind = await pickOne('How long?', [...new Set([own, 5, 10, 20, 30, 60, 120].filter(Boolean))].map((x) => ({ value: x, name: x < 120 ? `${x} seconds` : `${x / 60 % 1 ? `${x} seconds` : `${x / 60} minutes`}`, about: x === own ? 'What this question has' : '' })).concat({ value: 'other', name: 'Another time' }), 'Everyone sees it. At zero, nobody can buzz or send any more.');
    if (!kind) return;
    const seconds = kind === 'other' ? Number(await ask('How many seconds?', { yes: 'Start', input: { type: 'number', min: 1, max: 600, step: 1, value: 45 } })) : kind;
    if (Number.isInteger(seconds) && seconds > 0) send('timer', { seconds });
  }
  /** Marks by the board's number, or asks for it. */
  async function markNumbers(known) {
    if (known !== undefined) return send('markNumbers');
    const text = await ask('What’s the right number?', { text: 'The board doesn’t have it.', yes: 'Mark them', input: { inputMode: 'decimal', maxLength: 30 } });
    if (!text) return;
    const n = readNumber(text);
    if (n === null) toast('That isn’t a number.', true); else send('markNumbers', { target: n });
  }
  const clockButton = (d) => (d.timer ? button('Stop the countdown', 'T', '', () => send('timer', { seconds: null })) : button('Start a countdown', 'T', '', () => countdown(d.time)));
  // Wagers in the final: the rules, and everyone's own
  const askNumber = async (title, text, value, most) => { const n = await ask(title, { text, yes: 'Set', input: { type: 'number', min: 0, max: most, step: 1, value: value ?? '' } }); return n === null ? undefined : n.trim() === '' ? null : Number(n); };
  async function changeWager(id, name, now) {
    const n = await askNumber(id ? `${name}’s wager` : 'The same wager for everyone', 'Any number, whatever the limits are. Leave it empty for no wager.', now, LIMITS.cap);
    if (n !== undefined) send('setWager', { id, n });
  }
  async function changeWorth() {
    const n = await askNumber('What’s this one worth?', 'Points, the same for everyone. Leave it empty to play for the wagers.', s.clue.value, LIMITS.value);
    if (n !== undefined) send('setWorth', { points: n });
  }
  const wagers = region('section.panel.wagers', ({ rules: step, rows }) => {
    const change = (key, value) => send('wagerRules', { changes: { [key]: value } });
    const number = (key, label) => h('label.field', {}, h('span', {}, label), h('input', { type: 'number', min: 0, max: LIMITS.cap, step: 1, value: step[key], 'data-keep': `wager ${key}`, onchange() { const n = Math.min(LIMITS.cap, Math.max(0, Math.round(Number(this.value) || 0))); this.value = n; change(key, n); } }));
    const tick = (key, on, label, about, set) => h('label.switch', {}, h('input', { type: 'checkbox', checked: on, 'data-keep': `wager ${key}`, onchange() { change(key, set(this.checked)); } }), h('span.knob', { 'aria-hidden': 'true' }), h('span', {}, h('strong', {}, label), h('small', {}, about)));
    return [h('h2', {}, 'Wager rules'),
      h('label.field', {}, h('span', {}, 'Everyone may wager up to'), h('select', { 'data-keep': 'wager limit', onchange() { change('limit', this.value); } }, Object.entries(WAGERS).map(([value, name]) => h('option', { value, selected: value === step.limit }, name)))),
      step.limit !== 'none' && h('div.wager-numbers', {}, ['cap', 'more'].includes(step.limit) && number('cap', 'The set amount'), number('least', 'At least')),
      step.limit !== 'none' && tick('fixed', !step.fixed, 'Wagers can be changed', 'Off: the first one they send stays', (on) => !on),
      tick('safe', !step.safe, 'Wrong answers lose the wager', 'Off: a wrong answer costs nothing', (on) => !on),
      h('ul', {}, rows.map((x) => h('li', {}, h('span', {}, h('strong', {}, x.name), h('small', {}, `Has ${score(x.has)}. ${x.wager === null ? (x.barred ? 'Not wagering' : 'No wager yet') : `Wagers ${score(x.wager)}`}`)), h('div.row', {},
        h('button.button.dark', { 'data-keep': `wager of ${x.id}`, 'aria-label': `Set ${x.name}’s wager`, onclick: () => changeWager(x.id, x.name, x.wager) }, x.wager === null ? 'Set' : 'Change'),
        step.limit !== 'none' && h('button.button.dark', { 'data-keep': `bar ${x.id}`, 'aria-label': `${x.barred ? 'Let' : 'Don’t let'} ${x.name} wager`, onclick: () => send('barWager', { id: x.id, barred: !x.barred }) }, x.barred ? 'Let them' : 'Bar'))))),
      h('button.button.dark', { 'data-keep': 'wager all', onclick: () => changeWager(null) }, 'Same wager for everyone')];
  });
  const sheets = makeSheets((id, share) => send('mark', { id, share }));
  const controls = region('section.controls', (d) => {
    if (d.phase === 'board') {
      return [h('h2', {}, d.left ? (d.turn ? `${d.turn} picks` : 'Pick a question') : 'That was the last one'), h('p', {}, d.left ? `${d.left} left on the board. Click one to show it to everyone.` : 'Finish the game to show the final scores.'),
        d.rounds.length > 1 && h('div.row', { role: 'group', 'aria-label': 'Boards' }, d.rounds.map((name, n) => h('button.button.dark', { 'aria-pressed': String(n === d.round), onclick: async () => { if (n !== d.round && (n > d.round && !d.left || await ask(`Go to ${name}?`, { text: 'You can come back to this one.', yes: 'Go' }))) send('round', { n }); } }, name))),
        d.nextRound && !d.left && button(`On to ${d.nextRound}`, 'B', 'go', () => send('round', { n: d.round + 1 })),
        d.canFinal && button(d.begun ? 'Go on with the final' : 'Final question', 'Q', !d.left && !d.nextRound ? 'go' : '', async () => { if (!d.left || d.begun || await ask('Start the final question?', { text: `There ${d.left === 1 ? 'is 1 question' : `are ${d.left} questions`} left on the board. You can come back to them.`, yes: 'Start' })) send('final'); }),
        d.hasIntro && button('Show the rules', 'R', '', () => send('intro')),
        !d.left && !d.nextRound && button('Finish the game', 'F', d.canFinal ? '' : 'go', () => send('finish'))];
    }
    if (d.phase !== 'clue') return null;
    const { stage } = d;
    const sheet = d.kind === 'final' && d.type === 'question' && !d.asks; // written answers and orders, marked one by one
    const isInfo = ['cover', 'intro'].includes(d.kind) || d.type === 'slides';
    const onward = (kind) => (d.nextPart ? button(ONWARD[d.nextPart], ' ', kind, () => send('onward')) : button('Finish the game', 'F', kind, async () => { if (!sheet || d.marked >= d.of || await ask('Not every answer is marked', { text: 'Finish anyway?', yes: 'Finish' })) send('finish'); }));
    if (stage === 'wager' && d.daily) {
      const { contestant, wager, most } = d.daily;
      return [h('h2', {}, 'Daily Double'), contestant === null ? h('p', {}, 'Who plays it?') : h('p.waiting', {}, wager === null ? `${d.dailyName} is making a wager, up to ${most}` : `${d.dailyName} wagers ${wager}`),
        contestant === null && h('div.row', {}, d.people.map((x) => h('button.button.dark', { onclick: () => send('dailyFor', { id: x.id }) }, x.name))),
        wager !== null && button('Show the question', ' ', 'go', () => send('dailyGo')),
        contestant !== null && button(wager === null ? 'Type their wager for them' : 'Change the wager', 'W', '', async () => { const n = await ask(`${d.dailyName}’s wager`, { text: `From 1 to ${most}.`, yes: 'Wager', input: { type: 'number', min: 1, max: most, step: 1, value: wager ?? most } }); if (n?.trim()) send('dailyWager', { n: Number(n) }); }),
        clockButton(d),
        contestant !== null && d.people.length > 1 && h('button.link', { onclick: async () => { const id = await pickOne('Who plays it?', d.people.map((x) => ({ value: x.id, name: x.name }))); if (id) send('dailyFor', { id }); } }, 'Someone else plays it'),
        h('button.link', { onclick: () => send('close', { played: false }) }, 'Picked by mistake? Put it back')];
    }
    if (stage === 'wager') {
      return [h('h2', {}, 'Wagers'), h('p', {}, 'Players make their wagers now. You can change the rules, or anyone’s wager, below.'), h('p.waiting', {}, `${d.wagered} of ${d.of} are in`),
        d.nextPart && button(ONWARD[d.nextPart], ' ', 'go', async () => { if (d.wagersMissing === 0 || await ask('Not everyone has wagered', { text: 'Whoever hasn’t plays for nothing.', yes: 'Go on' })) send('onward'); }), clockButton(d), h('button.link', { onclick: () => send('close') }, 'Not yet, back to the board')];
    }
    return [
      d.parts > 1 && h('small', {}, `Part ${d.part + 1} of ${d.parts} of the final`),
      !isInfo && h('div.crib', {}, h('small', {}, 'Answer'), d.answers.some(hasLook) ? [d.crib && !d.sorted && h('p', {}, d.crib), h('div.crib-slides', {}, d.answers.map(answerSlide))] : (d.crib || !d.sorted) && h('p', {}, d.crib || 'Nothing written'), d.target !== undefined && h('p', {}, `The number: ${d.target.toLocaleString('en')}`), d.sorted && !d.answers.some(hasLook) && orderList({ list: d.sorted })),
      // Both buttons stay in their place, on and off, so clicking through never lands on another one
      d.stepped && h('div.steps', {}, h('small', {}, `${{ question: 'Question', answer: 'Answer' }[isInfo ? '' : d.side] ?? 'Slides'}${d.count > 1 ? `: slide ${d.n + 1} of ${d.count}` : ''}`), h('div.step-pair', {},
        button('Back', 'ArrowLeft', '', () => send('back'), { disabled: !d.back || !canStep(stage) }),
        button({ play: 'Play', part: 'Next part', slide: 'Next slide' }[d.next] ?? 'Next', 'ArrowRight', stage === 'info' && d.next ? 'go' : '', () => send('next'), { disabled: !d.next || !canStep(stage), 'data-keep': 'next' })),
        d.coming ? h('button.coming', { type: 'button', disabled: !canStep(stage), 'aria-label': 'Show the next part', onclick: () => send('next') }, h('div.slide-frame', {}, d.next === 'play' ? h('span', {}, 'Plays') : comingUp(d.coming)), h('span', {}, h('strong', {}, d.next === 'slide' ? `Next: slide ${d.n + 2} of ${d.count}` : d.next === 'play' ? 'Next: starts playing' : 'Next: more of this slide'), h('small', {}, isInfo ? '' : d.side === 'question' ? 'Still the question. The answer stays hidden.' : 'Part of the answer.')))
          : !isInfo && d.side === 'question' && h('small', {}, 'That’s all of the question. The answer only shows with “Show the answer”.')),
      stage === 'loading' && h('p.waiting', {}, 'Loading on everyone’s devices…'),
      d.reply && d.asks && ['question', 'sending'].includes(stage) && [
        stage === 'question' ? button(d.sent ? 'Take answers again' : 'Let everyone answer', ' ', d.timeUp ? '' : 'go', () => send('open')) : h('p.waiting.live', {}, `${d.sent} of ${d.of} sent something`),
        button(d.noAnswer ? 'Show everyone’s answers' : 'Show the answer', 'A', stage === 'question' && d.sent ? 'go' : '', () => send('reveal')),
        d.reply === 'pick' && !d.known && h('p.waiting', {}, 'No right option is ticked. Click it in the list below.'),
        stage === 'sending' && button('Stop taking answers', 'L', '', () => send('lock'))],
      (sheet ? d.sorts && ['locked', 'answer'].includes(stage) : d.sent > 0) && d.reply !== 'pick' && button('Choose the places', 'P', d.judged && !d.marked ? 'go' : '', choosePlaces),
      NUMBERS.includes(d.reply) && d.sent > 0 && button('Mark the closest', 'M', d.target === undefined && stage === 'answer' && !d.anyMarked ? 'go' : '', () => markNumbers(d.target)),
      d.sorted && (sheet ? ['locked', 'answer'].includes(stage) : d.sent > 0) && [button('Mark by closeness', 'M', '', () => send('markByCloseness')), h('small', {}, d.pays ? `From the closest on: ${d.pays.map((x) => `${Math.round(x * 100)}%`).join(', ')}${d.wagers ? ' of their wager' : ''}. The last goes for the rest too.` : 'Closest gets full points, 2nd half. You can still change it.')],
      stage === 'question' && d.talk && h('p.waiting', {}, 'You run this one: give the points by hand'),
      stage === 'question' && !d.reply && !d.talk && !d.allOut && button('Open buzzers', ' ', d.timeUp ? '' : 'go', () => send('open')),
      stage === 'question' && !d.reply && !d.talk && d.allOut && h('p.waiting', {}, d.daily ? 'That was their one go.' : 'Everyone has had a go.'),
      stage === 'open' && h('p.waiting.live', {}, 'Buzzers are open'),
      stage === 'buzzed' && [h('p.answering', {}, h('strong', {}, d.buzzer), { choice: d.picked === undefined ? ' is picking an option' : ` picked ${d.picked}`, spot: d.pointed ? ' clicked a spot' : ' is clicking a spot' }[d.after] ?? ' is answering'), h('div.pair', {}, button('Right', 'Y', 'right', () => send('judge', { right: true })), button('Wrong', 'N', 'wrong', () => send('judge', { right: false })))],
      d.canUndo && button(`Take back “${d.wasRight ? 'Right' : 'Wrong'}”`, 'Z', '', () => send('undo')),
      !d.reply && ['question', 'open', 'buzzed'].includes(stage) && button('Show the answer', 'A', d.talk || d.timeUp || (d.daily && stage === 'question') ? 'go' : '', () => send('reveal')),
      stage === 'open' && button('Close buzzers', 'L', '', () => send('lock')),
      (['open', 'sending', 'buzzed', 'writing'].includes(stage) || (stage === 'question' && d.talk)) && clockButton(d),
      stage === 'info' && (d.kind === 'final' ? onward(d.next ? '' : 'go') : d.kind === 'cover' && d.hasIntro ? button('On to the rules', ' ', d.next ? '' : 'go', () => send('intro')) : button('To the board', ' ', d.next ? '' : 'go', () => send('close'))),
      stage === 'writing' && [h('p.waiting.live', {}, `${d.answered} of ${d.of} have written something`), button('Time’s up', ' ', 'go', () => send('lockFinal', { locked: true }))],
      stage === 'locked' && [h('p', {}, 'Mark the answers below, before or after showing the right one.'), button('Show the answer', 'A', 'go', () => send('reveal')), !d.marked && h('button.link', { onclick: () => send('lockFinal', { locked: false }) }, 'Give them more time')],
      stage === 'answer' && (d.kind === 'final' ? onward(!sheet || d.marked >= d.of ? 'go' : '') : button('Back to the board', ' ', 'go', () => send('close'))),
      d.notes && h('div.crib.crib-notes', {}, h('small', {}, 'Your notes'), h('p', {}, d.notes)),
      d.media && h('div.media-controls', {}, h('small', {}, 'Playback, for everyone'), h('div.row', {},
        h('button.button.dark', { onclick: () => send('media', { action: d.playing ? 'pause' : 'play' }) }, d.playing ? 'Pause' : 'Play'),
        h('button.button.dark', { onclick: () => send('media', { action: 'skip', pos: -5 }) }, 'Back 5 s'), h('button.button.dark', { onclick: () => send('media', { action: 'restart' }) }, 'Restart'))),
      d.people && !isInfo && stage !== 'loading' && h('details.by-hand', { open: byHand || d.talk, ontoggle() { if (!d.talk) byHand = this.open; } }, h('summary', {}, 'Points by hand'), h('ul', {}, d.people.map((x) => h('li', {}, h('span', {}, x.name), h('div.row', {},
        d.asks && x.stake > 0 && [[1, '+'], [0.5, '+'], [-0.5, '−'], [-1, '−']].map(([share, sign]) => { const n = Math.round(x.stake * Math.abs(share)); return h('button.button.dark', { 'aria-label': `${sign === '+' ? 'Give' : 'Take'} ${n}: ${x.name}`, onclick: () => send('give', { id: x.id, share }) }, `${sign}${n}`); }),
        h('button.button.dark', { 'aria-label': `Another number: ${x.name}`, onclick: async () => { const n = await ask(`Points for ${x.name}`, { text: 'Any number. With a minus they lose them.', yes: 'Give', input: { type: 'number', step: 1, value: x.stake || 100 } }); if (n?.trim() && Number.isInteger(Number(n)) && Number(n)) send('give', { id: x.id, points: Number(n) }); } }, 'Other')))))),
      stage === 'question' && d.asks && !d.daily && !d.sent && !d.out && h('button.link', { onclick: async () => { const kind = await pickOne('How do they answer this one?', Object.entries(REPLIES).filter(([value]) => value !== (d.reply ?? d.after ?? (d.talk ? 'talk' : '')) && (!LISTS.includes(value) || d.canList)).map(([value, name]) => ({ value: value || 'buzz', name }))); if (kind) send('reply', { kind: kind === 'buzz' ? '' : kind }); } }, 'Have them answer another way'),
      d.asks && !d.daily && !d.reply && !d.talk && ['question', 'open'].includes(stage) && h('button.link', { onclick: async () => { const id = await pickOne('Who answers?', s.players.filter((p) => !s.settings.teams || p.team).map((p) => ({ value: p.id, name: p.name })), 'They answer now, without buzzing.'); if (id) send('call', { player: id }); } }, 'Let someone answer without buzzing'),
      d.wagers && d.type === 'question' && !['loading', 'buzzed'].includes(stage) && h('button.link', { onclick: async () => { const id = await pickOne('Whose wager?', d.people.map((p) => ({ value: p.id, name: p.name, about: `Wagers ${score(p.stake)}` }))); if (id) { const p = d.people.find((x) => x.id === id); changeWager(id, p.name, p.stake); } } }, 'Change someone’s wager'),
      d.kind === 'final' && d.type === 'question' && ['question', 'open', 'sending', 'writing', 'locked'].includes(stage) && !d.marked && !d.anyMarked && h('button.link', { onclick: changeWorth }, 'Change what it’s worth'),
      d.kind === 'final' && d.nextPart && !['answer', 'info', 'loading', 'buzzed'].includes(stage) && h('button.link', { onclick: async () => { if (await ask('Skip the rest of this part?', { yes: 'Skip' })) send('onward'); } }, 'Skip to the next part'),
      (d.kind === 'final' || (d.kind === 'cover' && d.hasIntro)) && h('button.link', { onclick: () => send('close') }, d.kind === 'cover' ? 'Skip the rules' : 'Back to the board'),
      !d.kind && stage !== 'answer' && h('button.link', { onclick: () => send('close', { played: false }) }, 'Picked by mistake? Put it back')];
  });
  let rollTo = '20'; // kept here, as the page redraws this part when someone joins
  const more = region('details.more', (d) => [h('summary', {}, 'Rules, players, dice'), rules(d),
    h('div.row', {}, h('button.button.dark', { onclick: () => send('flip') }, 'Flip a coin'), h('button.button.dark', { onclick: () => send('roll', { from: 1, to: 100 }) }, 'Roll 100'),
      h('form.roll-to', { onsubmit(event) { event.preventDefault(); send('roll', { from: 0, to: Number(rollTo) }); } }, h('button.button.dark', {}, 'Roll 0 to'), h('input', { type: 'number', min: 1, max: 1000000, step: 1, required: true, inputMode: 'numeric', value: rollTo, 'data-keep': 'roll-to', 'aria-label': 'Highest number to roll', oninput() { rollTo = this.value; } })),
      h('button.button.dark', { onclick: () => send('drawPlayer') }, 'Random player')),
    h('ul.people', {}, d.players.map(person(d))),
    d.cards.length > 0 && h('div.hands', {}, h('h3', {}, 'Who has what'), h('ul', {}, d.players.map((p) => h('li', {}, h('strong', {}, p.name), h('div.row', {},
      p.hand.map(({ card, left }) => ({ card: d.cards.find((x) => x.id === card), left })).filter((x) => x.card).map(({ card, left }) => h('button.button.dark', { title: 'Take it away, or give one more use', onclick: async () => { const add = await pickOne(`${p.name}: ${card.name}`, [{ value: 'more', name: 'One more use' }, { value: 'less', name: 'Take it away' }], card.text); if (add) send('giveCard', { player: p.id, card: card.id, add: add === 'more' }); } }, left === null ? card.name : `${card.name} (${left})`)),
      h('button.button.dark', { 'aria-label': `Give ${p.name} something`, onclick: async () => { const card = await pickOne(`Give ${p.name}`, d.cards.map((x) => ({ value: x.id, name: x.name, about: x.text }))); if (card) send('giveCard', { player: p.id, card, add: true }); } }, '+'))))))]);
  const over = region('section.controls', () => [h('h2', {}, 'Game over'), h('p', {}, s.trial ? 'This was a practice game, so the scores aren’t kept.' : 'The scores are kept. Find them with your boards, under Results.'), h('button.control.go', { onclick: () => { location.href = '/'; } }, s.trial ? 'Back to the editor' : 'Back to your boards'), h('button.control', { onclick: () => send('resume') }, 'Return to the board')]);

  const stage = h('div.stage');
  const side = h('aside.side');
  const table = h('main.table', {}, stage, side);
  const put = (parent, ...children) => { if (parent.childNodes.length !== children.length || children.some((x, i) => parent.childNodes[i] !== x)) parent.replaceChildren(...children); };
  let laid;
  const news = makeNews();

  function render() {
    news(s);
    top.set({ title: s.title, phase: s.phase });
    const people = { settings: s.settings, teams: s.teams, players: s.players, cards: s.cards };
    if (s.phase === 'lobby') lobby.set(people);
    else {
      more.set(people);
      const list = scoreData(s);
      scores.set(list);
      if (s.phase === 'over') { results.set({ list: list.list }); clue.clear(); over.set({}); put(stage, results.el); put(side, over.el); } else {
        const x = s.clue;
        const id = x && [x.kind, s.round, x.c, x.r, x.part].join();
        if (x && (x.next || x.n || x.step)) stepped = id; else if (!x) stepped = '';
        controls.set({
          timer: x?.timer ? x.timer.ends : null, timeUp: x?.timeUp, time: x?.time, daily: x?.daily, dailyName: x?.daily && x.daily.contestant !== null ? nameOf(s, x.daily.contestant) : '', target: x?.target, side: x?.side, coming: x?.coming, known: Boolean(x?.options?.some((y) => y.right)), anyMarked: Boolean(x?.sent?.some((y) => y.share !== undefined)),
          canList: x?.canList, canUndo: x?.canUndo, wasRight: x?.result?.right, asks: x?.asks, talk: x?.talk, after: x?.after, type: x?.type, part: x?.part, parts: x?.parts, nextPart: x?.nextPart, wager: x?.wager, pays: x?.pays, wagers: x?.kind === 'final' && x.value === null,
          picked: x?.pick === undefined ? undefined : x.options?.[x.pick]?.name || `option ${x.pick + 1}`, pointed: Boolean(x?.buzz && x.spots?.some((y) => y.player === x.buzz.player && y.right === undefined)), sorts: x?.reply === 'order', judged: x?.reply === 'order' && !x.right, sorted: sortedBy(s, x?.right)?.list.map(({ name, file }) => ({ name, file })), stepped: Boolean(x) && stepped === id, reply: x?.reply, sent: x?.sentBy?.length ?? 0, out: x?.out?.length ?? 0, noAnswer: Boolean(x?.answers?.every(isEmptySlide)),
          phase: s.phase, stage: x?.stage, answers: x?.answers, crib: x?.crib, notes: x?.notes, next: x?.next, n: x?.n, count: x?.count, back: Boolean(x?.n || x?.step), buzzer: x?.buzz && playerName(s, x.buzz.player), media: Boolean(x?.media), playing: x?.media?.playing,
          allOut: Boolean(x) && s.players.length > 0 && contestants(s).every((y) => x.out.includes(y.id) || x.blocked?.includes(y.id)), turn: s.turn && nameOf(s, s.turn),
          rounds: s.rounds, round: s.round, nextRound: s.rounds[s.round + 1], hasIntro: s.has.intro, canFinal: s.has.final, begun: s.has.begun,
          kind: x?.kind, of: contestants(s).length, people: x ? contestants(s).map(({ id, name }) => ({ id, name, stake: stakeOf(s, id) })) : null,
          ...(x?.kind === 'final' && { wagered: s.final.wagered.length, wagersMissing: contestants(s).filter((y) => !s.final.wagered.includes(y.id) && !s.final.barred.includes(y.id)).length, answered: s.final.answered.length, marked: Object.values(s.final.sheets).filter((y) => y.share !== undefined).length }),
          left: s.board.flatMap((c) => c.clues).filter((y) => !y.used && !y.empty).length,
        });
        board.set(boardData(s));
        put(stage, s.phase === 'clue' ? clue.el : board.el);
        clue.update(s);
        const wagering = x?.stage === 'wager' && !x.daily;
        if (wagering) wagers.set({ rules: x.wager, rows: contestants(s).map((y) => ({ id: y.id, name: y.name, has: s.scores[y.id] ?? 0, wager: s.final.sheets[y.id].wager, barred: s.final.barred.includes(y.id) })) });
        const marking = x?.kind === 'final' && !x.asks && ['locked', 'answer'].includes(x.stage);
        if (marking) sheets.set(sheetRows(s, true));
        if (x?.reply) sent.set(sentRows(s));
        const askRight = x?.reply === 'pick' && !x.options?.some((y) => y.right) && x.stage !== 'loading';
        options.set({ ...optionData(s, askRight ? 'Which one is right?' : 'Options'), mine: askRight });
        put(side, controls.el, ...(wagering ? [wagers.el] : []), ...(x?.options ? [options.el] : []), ...(marking ? [sheets.el] : []), ...(x?.sent?.length ? [sent.el] : []), scores.el, more.el);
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
