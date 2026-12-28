// Everyone picks an option, closest numbers, Daily Doubles, the countdown, results, category colours, and questions from a list.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { it } from 'node:test';
import * as g from '../server/game.js';
import { makeRooms, TIMING } from '../server/rooms.js';
import { Store } from '../server/store.js';
import { cleanBoard, emptyBoard, emptyStep, readNumber } from '../shared/board.js';

registerHooks({ resolve: (name, context, next) => next(name.startsWith('/shared/') ? new URL(`..${name}`, import.meta.url).href : name, context) });
const { placeCategory, placeList, readList } = await import('../site/lib/paste.js');

const words = (text) => ({ layout: 'text', text, media: null });
const items = (right = 1) => ['Red', 'Green', 'Blue'].map((name, i) => ({ name, file: null, ...(i === right && { right: true }) }));
function setup({ players = 3, settings = {}, clue = {}, change = () => {} } = {}) {
  const board = emptyBoard('Test');
  for (const c of board.rounds[0].categories) for (const x of c.clues) { x.question.text = 'Q'; x.answer.text = 'A'; }
  Object.assign(board.rounds[0].categories[0].clues[0], clue);
  change(board);
  const game = g.newGame({ code: 'BCDF', host: 'h', board: cleanBoard(board) });
  g.setSettings(game, settings);
  const people = Array.from({ length: players }, (_, i) => g.addPlayer(game, `s${i}`, `P${i}`));
  g.start(game);
  return { game, people };
}
const open = (game) => { g.pick(game, 0, 0); g.show(game, 1000); g.openBuzzers(game, 1000); };
const seen = (game, player) => g.view(game, { you: player.id }).clue;
const host = (game) => g.view(game, { host: true }).clue;
const buzz = (game, player, at = 1100) => g.award(game, [{ player: player.id, at }], at);

it('everyone picks: marked with the answer, and nobody sees what others picked or which is right before that', () => {
  const { game, people: [a, b, c] } = setup({ clue: { reply: 'pick', items: items() } });
  open(game);
  assert.throws(() => g.sendIn(game, a, { option: 9 }, 1500), /Pick one/);
  assert.throws(() => g.sendIn(game, a, { text: 'Green' }, 1500), /Pick one/);
  g.sendIn(game, a, { option: 0 }, 1500);
  g.sendIn(game, b, { option: 1 }, 1600);
  g.sendIn(game, a, { option: 1 }, 1700); // changes their mind
  g.sendIn(game, c, { option: 2 }, 1800);
  assert.equal(JSON.stringify(seen(game, c)).includes('"right"'), false);
  assert.deepEqual(seen(game, c).sent.map((x) => x.option), [2]);
  g.reveal(game, 2000);
  assert.deepEqual([game.scores[a.id], game.scores[b.id], game.scores[c.id]], [100, 100, 0]);
  assert.equal(game.turn, b.id, 'the first one who was right');
  assert.equal(seen(game, c).options[1].right, true);
});
it('without a right option the host says which it is, also after the answer', () => {
  const { game, people: [a, b] } = setup({ clue: { reply: 'pick', items: items(null) } });
  open(game);
  g.sendIn(game, a, { option: 0 }, 1500);
  g.sendIn(game, b, { option: 2 }, 1500);
  g.reveal(game, 2000);
  assert.deepEqual(game.scores, {});
  g.rightOption(game, 2);
  assert.deepEqual([game.scores[a.id], game.scores[b.id]], [0, 100]);
  g.rightOption(game, 0);
  assert.deepEqual([game.scores[a.id], game.scores[b.id]], [100, 0]);
  const early = setup({ clue: { reply: 'pick', items: items(null) } });
  open(early.game);
  g.rightOption(early.game, 1);
  assert.equal(JSON.stringify(seen(early.game, early.people[0])).includes('ight'), false);
});
it('a wrong pick loses a wager', () => {
  const { game, people: [a, b] } = setup({ change: (x) => { x.final = { name: '', steps: [emptyStep('wager'), { ...emptyStep('question'), question: words('Q'), answer: words('A'), reply: 'pick', items: items() }] }; } });
  g.startFinal(game);
  g.wager(game, a, 300);
  g.wager(game, b, 200);
  g.onward(game);
  g.show(game, 1000);
  g.openBuzzers(game, 1000);
  g.sendIn(game, a, { option: 1 }, 1500);
  g.sendIn(game, b, { option: 0 }, 1500);
  g.reveal(game, 2000);
  assert.deepEqual([game.scores[a.id], game.scores[b.id]], [300, -200]);
});

it('reads numbers the way people type them', () => {
  assert.deepEqual(['1,200', '$ 1 200.50', '-3', '−4', '50%', '.5', 'ten', '', '1.2.3', '1e5'].map(readNumber), [1200, 1200.5, -3, -4, 50, 0.5, null, null, null, null]);
});
it('the closest number wins, and a tie pays both', () => {
  const { game, people: [a, b, c] } = setup({ clue: { reply: 'near', target: 100 } });
  open(game);
  assert.throws(() => g.sendIn(game, a, { text: 'many' }, 1500), /digits/);
  g.sendIn(game, a, { text: '90' }, 1500);
  g.sendIn(game, b, { text: '110' }, 1500);
  g.sendIn(game, c, { text: '50' }, 1500);
  assert.equal(seen(game, a).target, undefined);
  assert.equal(host(game).target, 100);
  g.reveal(game, 2000);
  assert.deepEqual([a, b, c].map((x) => game.scores[x.id]), [100, 100, 0]);
  assert.equal(seen(game, a).target, 100);
});
it('with Price Is Right rules whoever goes over is out, and maybe that’s everyone', () => {
  const play = (...said) => {
    const { game, people } = setup({ clue: { reply: 'under', target: 100 } });
    open(game);
    people.forEach((p, i) => g.sendIn(game, p, { text: said[i] }, 1500));
    g.reveal(game, 2000);
    return people.map((p) => game.scores[p.id]);
  };
  assert.deepEqual(play('101', '60', '20'), [0, 100, 0]);
  assert.deepEqual(play('100', '99', '101'), [100, 0, 0]);
  assert.deepEqual(play('101', '102', '103'), [0, 0, 0]);
});
it('the host can give the number in the game', () => {
  const { game, people: [a, b] } = setup({ clue: { reply: 'near' } });
  open(game);
  g.sendIn(game, a, { text: '7' }, 1500);
  g.sendIn(game, b, { text: '12' }, 1500);
  g.reveal(game, 2000);
  assert.deepEqual(game.scores, {});
  assert.throws(() => g.markNumbers(game), /right number/);
  g.markNumbers(game, 8);
  assert.deepEqual([game.scores[a.id], game.scores[b.id]], [100, 0]);
});

it('a Daily Double: whoever’s turn it is wagers, and answers alone', () => {
  const { game, people: [a, b] } = setup({ settings: { penalty: false }, clue: { double: true } });
  g.setTurn(game, a.id);
  g.pick(game, 0, 0);
  assert.equal(game.clue.stage, 'wager');
  assert.equal(seen(game, b).slide, null);
  assert.equal(JSON.stringify(g.view(game, { you: b.id })).includes('"Q"'), false);
  assert.throws(() => g.dailyWager(game, b, 100), /yours/);
  assert.throws(() => g.dailyWager(game, a, 501), /from 1 to 500/);
  assert.throws(() => g.dailyGo(game), /no wager/);
  g.dailyWager(game, a, 400);
  g.dailyGo(game);
  assert.equal(game.clue.stage, 'loading');
  g.show(game, 1000);
  assert.deepEqual([game.clue.stage, game.clue.buzz.player, game.clue.value], ['buzzed', a.id, 400]);
  g.judge(game, false, 2000);
  assert.equal(game.scores[a.id], -400, 'a wager is lost whatever the setting says');
  assert.equal(game.clue.stage, 'question');
  assert.equal(g.canBuzz(game, b), false);
  assert.throws(() => g.callOn(game, b.id, 2100));
  g.undo(game, 2200);
  g.judge(game, true, 2300);
  assert.deepEqual([game.scores[a.id], game.turn], [400, a.id]);
});
it('the board doesn’t give a Daily Double away, and the host can choose who plays and wager for them', () => {
  const { game, people: [a, b] } = setup({ clue: { double: true, reply: 'pick', items: items() } });
  for (const p of [{ host: true }, { you: a.id }]) assert.equal(JSON.stringify(g.view(game, p)).includes('double'), false);
  g.pick(game, 0, 0);
  assert.throws(() => g.dailyWager(game, null, 100), /who plays/);
  g.dailyFor(game, b.id);
  g.dailyWager(game, null, 100);
  g.dailyGo(game);
  g.show(game, 1000);
  assert.equal(game.clue.after, 'choice', 'an option for everyone becomes one for them');
  g.pickOption(game, b, 1, 1500);
  assert.equal(game.scores[b.id], 100);
});
it('a Daily Double survives its player leaving', () => {
  const { game, people: [a, b] } = setup({ clue: { double: true } });
  g.setTurn(game, a.id);
  g.pick(game, 0, 0);
  g.dailyWager(game, a, 100);
  g.removePlayer(game, a.id);
  assert.throws(() => g.dailyGo(game));
  g.dailyFor(game, b.id);
  g.dailyWager(game, b, 100);
  g.dailyGo(game);
  g.show(game, 1000);
  assert.equal(game.clue.buzz.player, b.id);
});

it('a question’s countdown starts with the buzzers, waits during an answer, and closes them', () => {
  const { game, people: [a, b] } = setup({ clue: { time: 20 } });
  open(game);
  assert.equal(game.clue.timer.ends, 21_000);
  buzz(game, a, 6000);
  assert.equal(game.clue.timer, null);
  g.judge(game, false, 9000);
  assert.deepEqual([game.clue.stage, game.clue.timer.ends], ['open', 24_000]);
  g.timeUp(game);
  assert.deepEqual([game.clue.stage, game.clue.timer, game.clue.timeUp], ['question', null, true]);
  g.openBuzzers(game, 30_000);
  assert.equal(game.clue.timer.ends, 50_000);
  buzz(game, b, 31_000);
  g.setTimer(game, 5, 31_000);
  g.timeUp(game);
  assert.equal(game.clue.stage, 'buzzed', 'the host decides about someone who’s answering');
  g.judge(game, true, 37_000);
  assert.equal(game.clue.timer, null);
  assert.throws(() => g.setTimer(game, 0, 1));
});
it('the server ends a countdown by itself, and answers from the last moment still count', async () => {
  const board = emptyBoard('T');
  for (const c of board.rounds[0].categories) for (const x of c.clues) x.question.text = 'Q';
  Object.assign(board.rounds[0].categories[0].clues[0], { reply: 'text' });
  const rooms = makeRooms({ timing: { ...TIMING, lead: 0, loading: 0, late: 150 } });
  try {
    const code = rooms.create('h', cleanBoard(board));
    const page = (more) => { const me = { state: null }; Object.assign(me, rooms.connect(code, { send: (m) => { if (m.t === 'state') me.state = m.state; }, end() {}, ...more })); return me; };
    const [h, p] = [page({ host: 'h' }), page({})];
    const wait = async (test) => { for (let i = 0; i < 300 && !test(); i++) await new Promise((r) => { setTimeout(r, 10); }); assert.ok(test()); };
    p.receive({ t: 'join', key: 'k'.repeat(24), name: 'Ann' });
    h.receive({ t: 'start' });
    h.receive({ t: 'pick', c: 0, r: 0 });
    await wait(() => h.state.clue.stage === 'question');
    h.receive({ t: 'open' });
    h.receive({ t: 'timer', seconds: 1 });
    await new Promise((r) => { setTimeout(r, 1040); });
    p.receive({ t: 'send', text: 'just in time' });
    assert.equal(h.state.clue.sent.length, 1);
    await wait(() => h.state.clue.stage === 'question');
    assert.equal(h.state.clue.timeUp, true);
    p.receive({ t: 'send', text: 'too late' });
    assert.equal(h.state.clue.sent[0].text, 'just in time');
  } finally { rooms.stop(); }
});

it('results say what each question gave whom, with taken back points left out', () => {
  const { game, people: [a, b] } = setup({ change: (x) => { x.rounds[0].categories[0].name = 'Films'; } });
  open(game);
  buzz(game, a);
  g.judge(game, true, 1200);
  g.undo(game, 1300);
  g.judge(game, false, 1400);
  buzz(game, b, 1500);
  g.judge(game, true, 1600);
  g.close(game);
  g.setScore(game, a.id, 50);
  g.pick(game, 1, 0);
  g.show(game, 2000);
  g.close(game, false); // picked by mistake
  const { list, questions } = g.results(game);
  assert.deepEqual(list.map((x) => [x.name, x.score]), [['P1', 100], ['P0', 50], ['P2', 0]]);
  assert.deepEqual(questions, [{ name: 'Films for 100', got: { [a.id]: -100, [b.id]: 100 } }, { name: '', got: { [a.id]: 150 } }]);
  assert.equal(JSON.stringify(g.results(game)).includes('s0'), false);
});
it('results are kept with their board, once per game, only for its owner, and go with it', () => {
  const store = new Store(':memory:');
  const [me, them] = ['1', '2'].map((x) => store.userBySession(store.signIn(x, `${x}@x.com`)).id);
  const board = cleanBoard(emptyBoard('T'));
  const id = store.addBoard(me, board);
  store.keepResult(me, id, 'r1', { title: 'T', list: [], questions: [] });
  store.keepResult(me, id, 'r1', { title: 'T again', list: [], questions: [] });
  store.keepResult(them, id, 'r2', { title: 'Not theirs' });
  store.keepResult(me, 'gone', 'r3', {});
  assert.deepEqual(store.results(me, id).map((x) => x.title), ['T again']);
  assert.deepEqual([store.results(them, id), store.deleteResult(them, 'r1')], [[], false]);
  assert.equal(store.boards(me)[0].games, 1);
  store.deleteBoard(me, id);
  assert.deepEqual(store.results(me, id), []);
  store.close();
});

it('categories have a colour of their own, or go by their place', () => {
  const board = emptyBoard('T');
  Object.assign(board.rounds[0].categories[0], { color: 5 });
  Object.assign(board.rounds[0].categories[1], { color: '#12Ab9f' });
  Object.assign(board.rounds[0].categories[2], { color: 'red;background:url(x)' });
  Object.assign(board.rounds[0].categories[3], { color: 8 });
  const clean = cleanBoard(board);
  assert.deepEqual(clean.rounds[0].categories.map((c) => c.color), [5, '#12Ab9f', undefined, undefined, undefined]);
  const game = g.newGame({ code: 'BCDF', host: 'h', board: clean });
  assert.deepEqual(g.view(game, { host: true }).board.map((c) => c.color), [5, '#12Ab9f', 2, 3, 4]);
});
it('the host sees what the next click brings, and players don’t', () => {
  const { game, people: [a] } = setup({ clue: { more: { question: [words('Second part')], answer: [] } } });
  g.pick(game, 0, 0);
  g.show(game, 1000);
  assert.equal(host(game).coming.text, 'Second part');
  assert.equal(JSON.stringify(seen(game, a)).includes('Second part'), false);
  g.next(game, 1100);
  assert.equal(host(game).coming, null);
});

it('reads a list from a spreadsheet or typed with bars', () => {
  assert.deepEqual(readList('Category\tPoints\tQuestion\tAnswer\nSpace\t200\t"Two\nlines, ""quoted"""\tMoon\n\t400\tNext?\tMars\n'), [
    { category: 'Space', value: 200, question: 'Two\nlines, "quoted"', answer: 'Moon' }, { category: 'Space', value: 400, question: 'Next?', answer: 'Mars' }]);
  assert.deepEqual(readList('Who? | Me\n\nFood | What? | Bread'), [{ category: '', value: null, question: 'Who?', answer: 'Me' }, { category: 'Food', value: null, question: 'What?', answer: 'Bread' }]);
  assert.deepEqual(readList('  '), []);
});
it('a list only fills empty squares, by category and points', () => {
  const [round] = emptyBoard('T').rounds;
  Object.assign(round.categories[0], { name: 'Space' });
  round.categories[0].clues[1].question.text = 'Mine';
  const list = [['Space', 200, 'A'], ['space', 300, 'B'], ['Food', null, 'C'], ['', null, 'D']].map(([category, value, question]) => ({ category, value, question, answer: '' }));
  assert.equal(placeList(round, list), 4);
  const text = (c) => round.categories[c].clues.map((x) => x.question.text);
  assert.deepEqual(text(0), ['A', 'Mine', 'B', '', '']);
  assert.deepEqual([round.categories[1].name, text(1)[0]], ['Food', 'C']);
  assert.equal(text(2)[0], 'D');
  assert.deepEqual(round.categories[0].clues.map((x) => x.value), [100, 200, 300, 400, 500]);
  assert.equal(placeList(round, Array.from({ length: 40 }, (_, i) => ({ category: '', value: null, question: `x${i}`, answer: '' }))), 20);
  cleanBoard({ title: 'T', rounds: [round] });
});
it('a whole category comes over with its colour, and takes this board’s points', () => {
  const [round] = emptyBoard('T').rounds;
  const from = { name: 'Old', color: 6, clues: [1, 2, 3, 4, 5, 6].map((n) => ({ value: n, question: words(`Q${n}`), answer: words('A'), double: true })) };
  assert.equal(placeCategory(round, from), 1);
  assert.deepEqual([round.categories.length, round.categories[0].name, round.categories[0].color, round.categories[0].clues[4].value], [5, 'Old', 6, 500]);
  from.clues[0].question.text = 'changed';
  assert.equal(round.categories[0].clues[0].question.text, 'Q1');
});

it('a practice game isn’t listed or kept, there’s one at a time, and it goes when nobody has it open', async () => {
  const kept = [];
  const store = { games: () => [], saveGame: (code) => kept.push(code), deleteGame() {}, keepResult: () => kept.push('result') };
  const rooms = makeRooms({ store, timing: { ...TIMING, trial: 40 } });
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
  const board = emptyBoard('T');
  board.rounds[0].categories[0].clues[0].question.text = 'Q';
  try {
    const first = rooms.create('h', cleanBoard(board), 'b', true);
    const code = rooms.create('h', cleanBoard(board), 'b', true);
    assert.throws(() => rooms.about(first), /no game/);
    assert.deepEqual(rooms.hostedBy('h'), []);
    assert.deepEqual(rooms.hostedBy('h', true).map((x) => x.code), [code]);
    let state;
    const open = () => rooms.connect(code, { host: 'h', send: (m) => { if (m.t === 'state') ({ state } = m); }, end() {} });
    const page = open();
    const player = rooms.connect(code, { send() {}, end() {} });
    player.receive({ t: 'join', key: 'k'.repeat(24), name: 'Test' });
    page.receive({ t: 'start' });
    page.receive({ t: 'score', id: state.players[0].id, score: 100 });
    page.receive({ t: 'finish' });
    assert.equal(state.trial, true);
    page.gone();
    player.gone();
    await wait(10);
    const again = open(); // a reload
    await wait(80);
    assert.equal(rooms.about(code).code, code);
    again.gone();
    await wait(80);
    assert.throws(() => rooms.about(code), /no game/);
    rooms.create('h', cleanBoard(board), 'b', true);
  } finally { rooms.stop(); }
  assert.deepEqual(kept, []);
});
