// The title page, answering by a click after a buzz, taking a mark back, and a final made of steps.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import * as g from '../server/game.js';
import { cleanBoard, emptyBoard, emptyFinal, emptyStep, readFinal, stepsToPlay } from '../shared/board.js';

const words = (text) => ({ layout: 'text', text, media: null });
const things = (...names) => names.map((name) => ({ name, file: null }));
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
const buzz = (game, player) => g.award(game, [{ player: player.id, at: 1100 }], 1100);
const seen = (game, player) => g.view(game, { you: player.id });
const choice = { reply: 'choice', items: things('Red', 'Green', 'Blue').map((x, i) => ({ ...x, right: i === 1 })) };

it('the title page comes before the rules, and the rules can come back without it', () => {
  const { game, people: [a] } = setup({ change: (b) => { b.cover = [words('The big quiz')]; b.intro = [words('Rule one')]; } });
  assert.equal(game.clue.kind, 'cover');
  g.show(game, 1000);
  assert.equal(game.clue.stage, 'info');
  assert.equal(seen(game, a).clue.category, 'Test');
  g.intro(game);
  assert.deepEqual([game.clue.kind, g.slideOf(game).text], ['intro', 'Rule one']);
  assert.throws(() => g.intro(game));
  g.close(game);
  g.intro(game);
  assert.equal(game.clue.kind, 'intro');
  const only = setup({ change: (b) => { b.cover = [words('The big quiz')]; } }).game;
  assert.throws(() => g.intro(only), /no rules/);
  g.close(only);
  assert.equal(only.phase, 'board');
});

it('whoever buzzed picks an option, and only they', () => {
  const { game, people: [a, b, c] } = setup({ clue: choice });
  g.pick(game, 0, 0);
  assert.equal(seen(game, a).clue.options, null);
  g.show(game, 1000);
  assert.equal(seen(game, a).clue.options.length, 3);
  assert.doesNotMatch(JSON.stringify(seen(game, a)), /right/);
  assert.equal(g.view(game, { host: true }).clue.options[1].right, true);
  g.openBuzzers(game, 1000);
  assert.throws(() => g.pickOption(game, a, 1, 2000));
  buzz(game, a);
  assert.throws(() => g.pickOption(game, b, 1, 2000));
  for (const bad of [-1, 3, 1.5, '1', undefined]) assert.throws(() => g.pickOption(game, a, bad, 2000));
  g.pickOption(game, a, 0, 2000);
  assert.deepEqual([game.scores[a.id], game.clue.stage, game.clue.tried], [-100, 'open', [0]]);
  assert.equal(seen(game, b).clue.options[1].right, undefined); // still secret after a wrong one
  buzz(game, b);
  assert.throws(() => g.pickOption(game, b, 0, 2000)); // that one is crossed out
  g.pickOption(game, b, 1, 2000);
  assert.deepEqual([game.scores[b.id], game.clue.stage, game.turn], [100, 'answer', b.id]);
  assert.equal(seen(game, c).clue.options[1].right, true);
});
it('the options wait for the last slide, and without a right one the host judges', () => {
  const { game, people: [a] } = setup({ clue: { reply: 'choice', items: things('Red', 'Blue'), more: { question: [words('Now?')], answer: [] } } });
  g.pick(game, 0, 0);
  g.show(game, 1000);
  assert.equal(seen(game, a).clue.options, null);
  g.next(game, 1500);
  assert.equal(seen(game, a).clue.options.length, 2);
  g.openBuzzers(game, 1000);
  buzz(game, a);
  g.pickOption(game, a, 1, 2000);
  g.pickOption(game, a, 0, 2000); // a change of mind
  assert.deepEqual([game.clue.stage, game.clue.pick], ['buzzed', 0]);
  g.judge(game, false, 3000);
  assert.deepEqual(game.clue.tried, [0]);
});
it('a right or wrong can be taken back, and then the host judges', () => {
  const { game, people: [a, b] } = setup({ clue: choice });
  open(game);
  assert.throws(() => g.undo(game, 1000));
  buzz(game, a);
  g.pickOption(game, a, 0, 2000);
  assert.equal(g.view(game, { host: true }).clue.canUndo, true);
  assert.equal('last' in JSON.parse(JSON.stringify(seen(game, b))).clue, false);
  g.undo(game, 2500);
  assert.deepEqual([game.scores[a.id], game.clue.stage, game.clue.buzz.player, game.clue.pick, game.clue.tried, game.clue.out], [0, 'buzzed', a.id, 0, [], []]);
  g.judge(game, true, 3000);
  assert.deepEqual([game.scores[a.id], game.clue.stage, game.turn], [100, 'answer', a.id]);
  g.undo(game, 3500);
  assert.deepEqual([game.scores[a.id], game.clue.side, game.turn], [0, 'question', null]);
  g.judge(game, false, 4000);
  buzz(game, b);
  assert.throws(() => g.undo(game, 5000)); // someone else is answering
  g.pickOption(game, b, 1, 5000); // and for them the board knows again
  assert.deepEqual([game.clue.stage, game.scores[b.id]], ['answer', 100]);
  assert.equal(game.scores[a.id], -100);
});
it('a spot shows where they clicked, stays when it was wrong, and can move until then', () => {
  const { game, people: [a, b] } = setup({ clue: { reply: 'spot' } });
  open(game);
  assert.throws(() => g.pointAt(game, a, 0.5, 0.5));
  buzz(game, a);
  for (const [x, y] of [[2, 0], [-0.1, 0], [NaN, 0], ['0', 0], [0.5]]) assert.throws(() => g.pointAt(game, a, x, y));
  assert.throws(() => g.pointAt(game, b, 0.5, 0.5));
  g.pointAt(game, a, 0.1, 0.2);
  g.pointAt(game, a, 0.3, 0.4);
  assert.deepEqual(seen(game, b).clue.spots, [{ player: a.id, contestant: a.id, x: 0.3, y: 0.4, n: 0 }]);
  g.judge(game, false, 2000);
  buzz(game, b);
  g.pointAt(game, b, 0.6, 0.6);
  g.judge(game, true, 3000);
  assert.deepEqual(game.clue.spots.map((x) => x.right), [false, true]);
  assert.deepEqual([game.scores[a.id], game.scores[b.id]], [-100, 100]);
});
it('the host can give any number of points', () => {
  const { game, people: [a] } = setup();
  open(game);
  g.give(game, a.id, { points: 275 });
  g.give(game, a.id, { points: -5 });
  assert.equal(game.scores[a.id], 270);
  for (const points of [1.5, 'x', 2e6, NaN]) assert.throws(() => g.give(game, a.id, { points }));
});
it('a question without buzzers takes none', () => {
  const { game, people: [a] } = setup({ clue: { reply: 'talk' }, settings: { autoOpen: true } });
  g.pick(game, 0, 0);
  g.show(game, 1000);
  assert.deepEqual([game.clue.stage, g.canBuzz(game, a)], ['question', false]);
  assert.throws(() => g.openBuzzers(game, 1000));
  g.reveal(game, 2000);
  assert.equal(game.clue.stage, 'answer');
});

const question = (more) => ({ ...emptyStep('question'), question: words('Final Q'), answer: words('Final A'), ...more });
const withFinal = (...steps) => (b) => { b.final = { name: 'The end', steps }; };

it('a final runs through its steps in the order its maker chose', () => {
  const { game, people: [a, b] } = setup({ change: withFinal(
    { ...emptyStep('slides'), question: words('Welcome') }, question({ name: 'Warm-up', worth: 'points', value: 300, reply: '' }),
    { ...emptyStep('wager'), limit: 'have', least: 50 }, question({ reply: 'choice', items: choice.items }), question({ worth: 'points', value: 1000, pays: [200, 10], reply: 'text' })) });
  g.startFinal(game);
  g.show(game, 1000);
  assert.deepEqual([game.clue.stage, g.view(game, { host: true }).clue.nextPart], ['info', 'question']);
  g.onward(game);
  g.show(game, 1000);
  assert.deepEqual([game.clue.stage, seen(game, a).clue.category], ['question', 'Warm-up']);
  g.openBuzzers(game, 1000);
  buzz(game, a);
  assert.throws(() => g.onward(game)); // someone is answering
  g.judge(game, true, 2000);
  assert.equal(game.scores[a.id], 300);
  g.onward(game);
  assert.throws(() => g.wager(game, a, 49));
  assert.throws(() => g.wager(game, a, 301));
  g.wager(game, a, 300);
  g.wager(game, b, 0); // has nothing, so nothing is all they can wager
  g.onward(game);
  g.show(game, 1000);
  g.openBuzzers(game, 1000);
  buzz(game, a);
  g.pickOption(game, a, 1, 2000);
  assert.equal(game.scores[a.id], 600);
  assert.doesNotMatch(JSON.stringify(seen(game, b).final), /300/);
  g.onward(game);
  g.show(game, 1000);
  g.openBuzzers(game, 1000);
  g.sendIn(game, a, { text: 'one', files: [] }, 2000);
  g.sendIn(game, b, { text: 'two', files: [] }, 2100);
  g.markPlaces(game, [b.id, a.id]);
  assert.deepEqual([game.scores[a.id], game.scores[b.id]], [700, 2000]);
  assert.throws(() => g.markSent(game, 1, 0.3));
  assert.throws(() => g.onward(game), /last/);
  g.finish(game);
  g.resume(game);
  assert.equal(g.view(game).has.final, false);
  assert.throws(() => g.startFinal(game), /played/);
});
it('going back to the board keeps the place in the final, and an unplayed one starts over', () => {
  const { game, people: [a] } = setup({ change: withFinal(emptyStep('wager'), question({ reply: '' }), question({ name: 'Second' })) });
  g.startFinal(game);
  g.wager(game, a, 400);
  g.close(game);
  assert.equal(game.final, null);
  g.startFinal(game);
  g.wager(game, a, 400);
  g.onward(game);
  g.show(game, 1000);
  g.openBuzzers(game, 1000);
  buzz(game, a);
  g.judge(game, false, 2000);
  assert.equal(game.scores[a.id], -400);
  g.close(game);
  assert.deepEqual([g.view(game).has.final, g.view(game).has.begun], [true, true]);
  g.startFinal(game);
  assert.equal(seen(game, a).clue.category, 'Second');
  assert.equal(game.used.length, 0);
});
it('a wager is lost even when wrong answers cost nothing', () => {
  const { game, people: [a] } = setup({ settings: { penalty: false }, change: withFinal(emptyStep('wager'), question({ reply: '' })) });
  g.startFinal(game);
  g.wager(game, a, 400);
  g.onward(game);
  g.show(game, 1000);
  g.openBuzzers(game, 1000);
  buzz(game, a);
  g.judge(game, false, 2000);
  assert.equal(game.scores[a.id], -400);
});
it('finals from before are read as a wager and a question', () => {
  const old = { name: 'Last', cap: 700, question: words('Q'), answer: words('A') };
  const final = readFinal(old);
  assert.deepEqual(final.steps.map((x) => x.type), ['wager', 'question']);
  assert.deepEqual([final.steps[0].cap, final.steps[1].reply, final.steps[1].worth], [700, 'write', 'wager']);
  assert.deepEqual(readFinal(final), final);
  const board = { ...emptyBoard(), final: old };
  assert.deepEqual(cleanBoard(cleanBoard(board)).final, cleanBoard(board).final);
  assert.equal(stepsToPlay({ ...old, question: words('') }).length, 0);
  assert.equal(stepsToPlay(emptyFinal()).length, 0);
});
it('a game that was running before the update still works', () => {
  const { game, people: [a] } = setup();
  game.board.final = { name: '', cap: 700, question: words('Q'), answer: words('A') };
  open(game);
  delete game.clue.asks;
  g.upgrade(game);
  buzz(game, a);
  g.judge(game, true, 2000);
  g.close(game);
  assert.equal(game.scores[a.id], 100);
  Object.assign(game, { phase: 'clue', clue: { kind: 'final', stage: 'writing' }, final: { wagers: {}, answers: {}, marks: {} } });
  game.board.final = { name: '', cap: 700, question: words('Q'), answer: words('A') };
  g.upgrade(game);
  assert.deepEqual([game.phase, game.final], ['board', null]);
  g.startFinal(game);
  assert.equal(game.clue.stage, 'wager');
});
it('a board refuses a broken final and broken options', () => {
  const bad = (change) => { const b = emptyBoard(); b.final = emptyFinal(); change(b); assert.throws(() => cleanBoard(b), (e) => e.expected === true); };
  bad((b) => { b.final.steps = Array.from({ length: 13 }, () => emptyStep('wager')); });
  bad((b) => { b.final.steps = [null]; });
  bad((b) => { b.final.steps[0].limit = 'constructor'; });
  bad((b) => { b.final.steps[0].least = -1; });
  bad((b) => { b.final.steps[1].type = 'x'; });
  bad((b) => { b.final.steps[1].pays = []; });
  bad((b) => { b.final.steps[1].pays = [1e9]; });
  bad((b) => { b.final.steps[1].worth = 'gold'; });
  bad((b) => { b.final = 7; });
  bad((b) => { Object.assign(b.rounds[0].categories[0].clues[0], { reply: 'choice', items: [{ name: 'x'.repeat(121), file: null }] }); });
  const b = emptyBoard();
  Object.assign(b.rounds[0].categories[0].clues[0], { reply: 'choice', judged: true, items: [{ name: 'A', file: null, right: true, more: 1 }, { name: 'B', file: null, right: 'yes' }] });
  const [clue] = cleanBoard(b).rounds[0].categories[0].clues;
  assert.deepEqual([clue.judged, clue.items], [undefined, [{ name: 'A', file: null, right: true }, { name: 'B', file: null }]]);
});
it('the host changes the wager rules while the final is on', () => {
  const { game, people: [a, b, c] } = setup({ change: withFinal({ ...emptyStep('wager'), limit: 'cap', cap: 500 }, question()) });
  g.startFinal(game);
  g.wager(game, a, 500);
  g.wagerRules(game, { cap: 200, least: 50 });
  assert.equal(game.final.wagers[a.id], 200); // brought down to what's allowed now
  assert.throws(() => g.wager(game, a, 201));
  g.wagerRules(game, { limit: 'any', fixed: true });
  g.wager(game, b, 90_000);
  assert.throws(() => g.wager(game, b, 100), /can’t be changed/);
  g.setWager(game, b.id, 0); // limits are for players
  g.barWager(game, a.id, true);
  assert.deepEqual([game.final.wagers[a.id], seen(game, a).final.open, seen(game, b).final.open], [undefined, false, true]);
  assert.deepEqual(seen(game, b).final.barred, []);
  assert.throws(() => g.wager(game, a, 100), /host decides/);
  g.wagerRules(game, { limit: 'none' });
  assert.throws(() => g.wager(game, c, 100), /host decides/);
  g.setWager(game, null, 700);
  assert.deepEqual([a, b, c].map((x) => game.final.wagers[x.id]), [700, 700, 700]);
  assert.throws(() => g.wagerRules(game, { limit: 'all' }));
  assert.throws(() => g.wagerRules(game, { cap: -1 }));
  assert.throws(() => g.setWager(game, a.id, 1.5));
  assert.throws(() => g.setWager(game, 'nobody', 5));
});
it('a changed wager moves points already given, and a safe one is never lost', () => {
  const { game, people: [a, b] } = setup({ change: withFinal({ ...emptyStep('wager'), safe: true }, question()) });
  g.startFinal(game);
  g.setWager(game, null, 400);
  g.onward(game);
  g.show(game, 1000);
  g.lockFinal(game, true);
  g.mark(game, a.id, 1);
  g.mark(game, b.id, -1);
  assert.deepEqual([game.scores[a.id], game.scores[b.id]], [400, 0]);
  g.setWager(game, a.id, 1000);
  assert.equal(game.scores[a.id], 1000);
  assert.throws(() => g.setWorth(game, 50), /already/);
});
it('a final question can be played for points instead, and back', () => {
  const { game, people: [a] } = setup({ change: withFinal(emptyStep('wager'), question()) });
  g.startFinal(game);
  g.wager(game, a, 100);
  g.onward(game);
  g.show(game, 1000);
  g.setWorth(game, 250);
  assert.equal(seen(game, a).clue.value, 250);
  assert.throws(() => g.setWager(game, a.id, 5));
  g.setWorth(game, null);
  g.setWorth(game, 300);
  g.lockFinal(game, true);
  g.mark(game, a.id, 1);
  assert.equal(game.scores[a.id], 300);
});
