// Rules slides, clicks, several boards, the final question, points by hand and gimmicks.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import * as g from '../server/game.js';
import { cleanBoard, emptyBoard, emptyRound } from '../shared/board.js';
import { atStep, parasOf, stepsOf } from '../shared/free.js';

const words = (text) => ({ layout: 'text', text, media: null });
const obj = (id, more) => ({ id, type: 'box', step: 0, x: 0, y: 0, w: 100, h: 100, paras: parasOf(''), ...more });
const free = (...objs) => ({ layout: 'free', text: '', media: null, bg: '#000000', bgMedia: null, objs, notes: '' });
/** A final question as boards had it before it was made of steps. */
const oldFinal = (more) => ({ name: '', cap: 1000, question: words(''), answer: words(''), ...more });
const card = (id, more = {}) => ({ id, name: id, text: '', kind: 'item', deal: 'all', uses: 1, does: [], ...more });
function setup({ players = 3, settings = {}, change = () => {}, start = true } = {}) {
  const board = emptyBoard('Test');
  for (const c of board.rounds[0].categories) for (const x of c.clues) { x.question.text = 'Q'; x.answer.text = 'A'; }
  change(board);
  const game = g.newGame({ code: 'BCDF', host: 'h', board: cleanBoard(board) });
  g.setSettings(game, settings);
  const people = Array.from({ length: players }, (_, i) => g.addPlayer(game, `s${i}`, `P${i}`));
  if (start) g.start(game);
  return { game, people };
}
const open = (game, c = 0, r = 1) => { g.pick(game, c, r); g.show(game, 1000); if (game.clue.stage !== 'open') g.openBuzzers(game, 1000); };
const buzz = (game, player) => g.award(game, [{ player: player.id, at: 1100 }], 1100);
const seen = (game, player) => JSON.stringify(g.view(game, { you: player.id }));

it('rules slides come first, can come back, and are never a question', () => {
  const { game, people: [a] } = setup({ change: (b) => { b.intro = [words('Rule one'), words('Rule two')]; } });
  assert.equal(game.clue.kind, 'intro');
  g.show(game, 1000);
  assert.equal(game.clue.stage, 'info');
  assert.match(seen(game, a), /Rule one/);
  assert.equal(g.canBuzz(game, a), false);
  assert.throws(() => g.openBuzzers(game, 1000));
  assert.throws(() => g.give(game, a.id, 1));
  g.next(game, 2000);
  assert.match(seen(game, a), /Rule two/);
  g.close(game);
  assert.deepEqual([game.phase, game.used], ['board', []]);
  g.intro(game);
  g.close(game);
  assert.throws(() => g.intro(setup().game), /no rules/);
});
it('lines come in one by one without giving away the next, and things go away', () => {
  const lines = parasOf('First\nSecret line');
  lines[1].step = 1;
  const slide = free(obj('a', { paras: lines }), obj('b', { fill: '#ff0000', until: 2 }), obj('c', { fill: '#00ff00', step: 2 }));
  const { game, people: [a] } = setup({ change: (b) => { b.rounds[0].categories[0].clues[0].question = slide; } });
  assert.deepEqual(stepsOf(slide), [1, 2]);
  g.pick(game, 0, 0);
  g.show(game, 1000);
  assert.doesNotMatch(seen(game, a), /Secret/);
  assert.match(seen(game, a), /nnnnnn nnnn/); // keeps its room
  g.next(game, 2000);
  assert.match(seen(game, a), /Secret line/);
  assert.deepEqual(atStep(slide, 1).objs.map((o) => o.id), ['a', 'b']);
  g.next(game, 3000);
  assert.deepEqual(g.view(game).clue.slide.objs.map((o) => o.id), ['a', 'c']);
});
it('clips wait for their click, or for Play', () => {
  const file = `${'x'.repeat(22)}.mp3`;
  const { game } = setup({ change: (b) => {
    const [one, two] = b.rounds[0].categories[0].clues;
    one.question = free({ id: 'a', type: 'audio', x: 0, y: 0, w: 100, h: 100, media: { kind: 'audio', file }, play: 1 });
    two.question = { layout: 'audio', text: '', media: { kind: 'audio', file, wait: true } };
  } });
  g.pick(game, 0, 0);
  g.show(game, 1000);
  assert.equal(game.clue.media, null);
  assert.equal(g.view(game, { host: true }).clue.next, 'play');
  g.next(game, 5000);
  assert.deepEqual([game.clue.media.playing, game.clue.media.at], [true, 5000]);
  g.close(game);
  g.pick(game, 0, 1);
  g.show(game, 1000);
  assert.equal(game.clue.media.playing, false);
});
it('a game has several boards, and each remembers what was played', () => {
  const { game, people: [a] } = setup({ change: (b) => { const next = emptyRound([200, 400], 2); next.categories[0].clues[0].question.text = 'Later secret'; next.name = 'Double'; b.rounds.push(next); } });
  open(game);
  buzz(game, a);
  g.judge(game, true, 2000);
  assert.throws(() => g.setRound(game, 1), /back to the board/);
  g.close(game);
  g.setRound(game, 1);
  const view = g.view(game);
  assert.deepEqual([view.rounds, view.round, view.board.length, game.used], [['Board 1', 'Double'], 1, 2, []]);
  assert.doesNotMatch(JSON.stringify(view), /Later secret/);
  open(game, 0, 0);
  buzz(game, a);
  g.judge(game, true, 2000);
  assert.equal(game.scores[a.id], 400);
  g.close(game);
  g.setRound(game, 0);
  assert.deepEqual(game.used, ['0-1']);
  assert.throws(() => g.setRound(game, 5));
});
it('points can be given by hand, and someone can be let in without a buzz', () => {
  const { game, people: [a, b] } = setup();
  open(game);
  g.give(game, b.id, { share: 0.5 });
  g.give(game, a.id, { share: -1 });
  assert.deepEqual([game.scores[a.id], game.scores[b.id]], [-200, 100]);
  assert.throws(() => g.give(game, a.id, { share: 7 }));
  g.callOn(game, b.id, 2000);
  assert.deepEqual([game.clue.stage, game.clue.buzz.player], ['buzzed', b.id]);
  g.judge(game, true, 3000);
  assert.equal(game.scores[b.id], 300);
});
it('wagers and written answers stay secret until they are marked', () => {
  const { game, people: [a, b, c] } = setup({ change: (x) => { x.final = oldFinal({ cap: 500, question: words('Last question'), answer: words('Last answer') }); } });
  game.scores[a.id] = 900;
  g.startFinal(game);
  assert.doesNotMatch(seen(game, a), /Last question/);
  assert.throws(() => g.wager(game, a, 901));
  assert.throws(() => g.wager(game, b, 501));
  assert.throws(() => g.wager(game, b, -5));
  assert.throws(() => g.wager(game, b, 1.5));
  g.wager(game, a, 777);
  g.wager(game, b, 333);
  assert.match(seen(game, a), /777/);
  assert.doesNotMatch(seen(game, b), /777/);
  assert.throws(() => g.write(game, a, 'early'));
  g.onward(game);
  g.show(game, 1000);
  assert.equal(game.clue.stage, 'writing');
  assert.doesNotMatch(seen(game, a), /Last answer/);
  assert.throws(() => g.wager(game, b, 1));
  g.write(game, a, 'alpha answer');
  g.write(game, b, 'x'.repeat(5000));
  assert.equal(game.final.answers[b.id].length, g.LIMITS.answer);
  assert.doesNotMatch(seen(game, b), /alpha answer/);
  assert.throws(() => g.mark(game, a.id, 1));
  g.lockFinal(game, true);
  assert.throws(() => g.write(game, a, 'late'));
  g.mark(game, a.id, 1);
  assert.match(seen(game, b), /alpha answer/);
  g.mark(game, a.id, 0.5); // changing your mind
  assert.equal(game.scores[a.id], 900 + 389);
  g.mark(game, b.id, -0.5);
  assert.equal(game.scores[b.id], -166);
  g.mark(game, c.id, -1); // no wager, nothing to lose
  assert.equal(game.scores[c.id] ?? 0, 0);
  g.reveal(game, 2000);
  assert.match(seen(game, a), /Last answer/);
  assert.throws(() => g.mark(game, a.id, 3));
  g.finish(game);
});
it('someone brought along shares the points, right or wrong', () => {
  const { game, people: [a, b, c] } = setup({ change: (x) => { x.cards = [card('friend', { does: [{ type: 'join' }] })]; } });
  assert.throws(() => g.useCard(game, a, 'friend', b.id), /while a question/);
  open(game);
  assert.throws(() => g.useCard(game, a, 'friend', a.id), /someone else/);
  g.useCard(game, a, 'friend', b.id);
  assert.throws(() => g.useCard(game, a, 'friend', c.id), /can't use/);
  buzz(game, a);
  g.judge(game, false, 2000);
  assert.deepEqual([game.scores[a.id], game.scores[b.id], game.scores[c.id] ?? 0], [-200, -200, 0]);
  assert.deepEqual([g.canBuzz(game, a), g.canBuzz(game, b), g.canBuzz(game, c)], [false, false, true]);
});
it('items multiply, protect, block, take and give another go; classes work by themselves', () => {
  const cards = [card('double', { does: [{ type: 'win', n: 2 }] }), card('shield', { does: [{ type: 'lose', n: 0 }] }), card('hush', { does: [{ type: 'block' }] }), card('thief', { does: [{ type: 'take', n: 50 }] }), card('again', { does: [{ type: 'again' }] }),
    card('hero', { kind: 'class', deal: 'host', uses: 0, does: [{ type: 'win', n: 1.5, always: true }] })];
  const { game, people: [a, b, c] } = setup({ change: (x) => { x.cards = cards; } });
  g.useCard(game, c, 'thief', b.id);
  assert.deepEqual([game.scores[c.id], game.scores[b.id]], [50, -50]);
  g.giveCard(game, a.id, 'hero', true);
  open(game);
  g.useCard(game, a, 'double');
  g.useCard(game, b, 'hush', c.id);
  assert.equal(g.canBuzz(game, c), false);
  g.useCard(game, c, 'again');
  assert.equal(g.canBuzz(game, c), true);
  g.useCard(game, c, 'shield');
  buzz(game, c);
  g.judge(game, false, 2000);
  assert.ok(Object.is(game.scores[c.id], 50));
  buzz(game, a);
  g.judge(game, true, 2000);
  assert.equal(game.scores[a.id], 600); // 200 × 2 × 1.5
  g.close(game);
  open(game, 1, 1);
  buzz(game, a);
  g.judge(game, true, 2000);
  assert.equal(game.scores[a.id], 900); // the item is spent, the class stays
  g.giveCard(game, a.id, 'hero', false);
  assert.equal(game.hands[a.id].some((x) => x.card === 'hero'), false);
});
it('cards are dealt at the start and to latecomers, chosen once, and hands are private', () => {
  const cards = [card('luck', { deal: 'random' }), card('knight', { deal: 'choose', kind: 'class' }), card('mage', { deal: 'choose', kind: 'class' })];
  const { game, people: [a, b] } = setup({ start: false, change: (x) => { x.cards = cards; } });
  g.chooseCard(game, a, 'knight');
  g.chooseCard(game, a, 'mage');
  assert.throws(() => g.chooseCard(game, a, 'luck'));
  g.start(game);
  assert.deepEqual(game.hands[a.id].map((x) => x.card).sort(), ['luck', 'mage']);
  assert.throws(() => g.chooseCard(game, a, 'knight'), /chosen already/);
  g.chooseCard(game, b, 'knight');
  const late = g.addPlayer(game, 's9', 'Late');
  assert.deepEqual(game.hands[late.id].map((x) => x.card), ['luck']);
  const view = g.view(game, { you: b.id });
  assert.deepEqual(view.hand.map((x) => x.card).sort(), ['knight', 'luck']);
  assert.equal('hand' in view.players[0], false);
  assert.deepEqual(view.players[0].badges, ['mage']);
  g.removePlayer(game, a.id);
  assert.equal(a.id in game.hands, false);
});
it('dice and draws tell everyone, and a game saved before all this still runs', () => {
  const { game, people: [a] } = setup();
  g.roll(game, 0, 20, () => 0.999);
  assert.equal(g.view(game, { you: a.id }).news.text, '20 (0 to 20)');
  g.drawPlayer(game, () => 0);
  assert.deepEqual(g.view(game).news, { n: 2, text: 'P0', kind: 'roll' });
  for (const [value, says] of [[0, '0 (0 to 7)'], [0.999, '7 (0 to 7)']]) { g.roll(game, 0, 7, () => value); assert.equal(game.news.text, says); }
  g.roll(game, 1, 100, () => 0);
  assert.equal(game.news.text, '1 (1 to 100)');
  g.flip(game, () => 0.9);
  assert.equal(game.news.text, 'Tails');
  for (const [from, to] of [[0, 0], [0, -5], [0, 2.5], [0, NaN], [0, 1e9], [undefined, 6]]) assert.throws(() => g.roll(game, from, to), /whole number/);
  for (const name of ['usedIn', 'hands', 'final', 'news']) delete game[name];
  open(game);
  buzz(game, a);
  g.judge(game, true, 2000);
  g.close(game);
  g.view(game, { host: true });
  assert.equal(game.scores[a.id], 200);
});
it('a board keeps only what belongs in it', () => {
  const board = emptyBoard();
  assert.deepEqual(Object.keys(cleanBoard(board)), ['title', 'rounds']); // as saved before
  const bad = (change) => { const b = emptyBoard(); change(b); assert.throws(() => cleanBoard(b), (e) => e.expected === true); };
  bad((b) => { b.rounds = []; });
  bad((b) => { b.rounds = Array.from({ length: 5 }, () => emptyRound()); });
  bad((b) => { b.final = oldFinal({ cap: 1.5 }); });
  bad((b) => { b.cards = [card('a'), card('a')]; });
  bad((b) => { b.cards = [card('a', { does: [{ type: 'constructor' }] })]; });
  bad((b) => { b.cards = [card('a', { does: [{ type: 'win', n: 1e9 }] })]; });
  bad((b) => { b.cards = [card('a', { deal: 'toString' })]; });
  bad((b) => { b.intro = Array.from({ length: 11 }, () => words('x')); });
  board.cards = [card('a', { extra: 1, does: [{ type: 'join', n: 5, always: true }] })];
  board.rounds[0].categories[0].clues[0].question = { layout: 'audio', text: '', media: { kind: 'youtube', id: 'abcdefghijk', start: 5, end: 0 } };
  const clean = cleanBoard(board);
  assert.deepEqual(clean.cards[0].does, [{ type: 'join' }]);
  assert.equal('extra' in clean.cards[0], false);
  assert.equal(clean.rounds[0].categories[0].clues[0].question.media.sound, true); // in a sound's place it's only heard
});
it('the host gets what is new on the answer slide, not the question again', () => {
  const { game, people: [a] } = setup({ change: (b) => {
    const [one, two] = b.rounds[0].categories[0].clues;
    one.question = free(obj('t', { paras: parasOf('FILMS - $100\nWhich one?') }));
    one.answer = free(obj('t', { paras: parasOf('Films- - $100\nThis one') }));
    Object.assign(two, { question: words('Paris'), answer: words('Paris') });
  } });
  g.pick(game, 0, 0);
  assert.equal(g.view(game, { host: true }).clue.crib, 'This one');
  assert.equal('crib' in g.view(game, { you: a.id }).clue, false);
  g.close(game);
  g.pick(game, 0, 1);
  assert.equal(g.view(game, { host: true }).clue.crib, 'Paris');
});

it('answers sent in stay secret until marked, keep their order, and score full or half', () => {
  const { game, people: [a, b, c] } = setup({ change: (x) => { const [one, two] = x.rounds[0].categories[0].clues; one.reply = 'image'; one.answer = words(''); two.reply = 'text'; } });
  const send = (who, text, files = [], at = 2000) => g.sendIn(game, who, { text, files }, at);
  g.pick(game, 0, 0);
  g.show(game, 1000);
  assert.throws(() => send(a, 'early'), /now/);
  g.openBuzzers(game, 1000);
  assert.equal(game.clue.stage, 'sending');
  assert.equal(g.canBuzz(game, a), false);
  assert.throws(() => g.callOn(game, a.id, 1500));
  assert.throws(() => send(a, ' '), /first/);
  assert.throws(() => send(a, '', ['1', '2', '3', '4', '5']), /most/);
  send(a, 'mine', ['pic-a'], 3000);
  send(b, 'later', [], 4000);
  assert.doesNotMatch(seen(game, b), /mine|pic-a/);
  assert.deepEqual(g.view(game, { you: c.id }).clue.sentBy, [a.id, b.id]);
  assert.match(seen(game, a), /pic-a/);
  send(a, 'better', ['pic-b'], 5000); // sending again gives up the earlier time
  assert.deepEqual(game.clue.sent.map((x) => [x.player, x.ms]), [[b.id, 3000], [a.id, 4000]]);
  const [first, second] = game.clue.sent;
  g.markSent(game, first.n, 1);
  g.markSent(game, second.n, -1);
  g.markSent(game, second.n, 0.5); // a corrected mark doesn't count twice
  assert.deepEqual([game.scores[b.id], game.scores[a.id], game.turn], [100, 50, b.id]);
  assert.match(seen(game, c), /better/);
  assert.throws(() => send(b, 'again'), /now/);
  send(c, 'wrong');
  g.markSent(game, game.clue.sent.at(-1).n, 0);
  send(c, 'second try');
  assert.equal(game.clue.sent.length, 4);
  g.closeBuzzers(game);
  assert.throws(() => send(c, 'too late'), /now/);
  g.reveal(game, 9000);
  assert.deepEqual([game.clue.stage, game.clue.side], ['answer', 'question']); // no answer slide, so the question stays
  assert.match(seen(game, a), /second try/);
  assert.throws(() => g.markSent(game, 99, 1));
  assert.throws(() => g.markSent(game, first.n, 5));
  g.close(game);
  g.pick(game, 0, 1);
  g.show(game, 1000);
  g.openBuzzers(game, 1000);
  assert.throws(() => send(a, 'x', ['pic']), /only text/);
});
it('the host can switch a question to sent in answers and back, until someone has answered', () => {
  const { game, people: [a, b] } = setup({ settings: { teams: true } });
  g.pick(game, 0, 0);
  g.show(game, 1000);
  g.setReply(game, 'text');
  g.openBuzzers(game, 1000);
  g.sendIn(game, a, { text: 'x', files: [] }, 2000);
  assert.equal(game.clue.sent[0].contestant, a.team);
  assert.notEqual(a.team, b.team);
  g.closeBuzzers(game);
  assert.throws(() => g.setReply(game, ''), /any more/);
  g.close(game, false);
  g.pick(game, 0, 0);
  g.show(game, 1000);
  g.setReply(game, 'image');
  assert.throws(() => g.setReply(game, 'toString'));
  g.setReply(game, '');
  g.openBuzzers(game, 1000);
  assert.equal(game.clue.stage, 'open');
});
it('a board keeps how a question is answered, and nothing made up', () => {
  const board = emptyBoard();
  const [one, two, three] = board.rounds[0].categories[0].clues;
  Object.assign(one, { reply: 'image' }); Object.assign(two, { reply: 'constructor' }); Object.assign(three, { reply: '' });
  assert.deepEqual(cleanBoard(board).rounds[0].categories[0].clues.slice(0, 3).map((x) => x.reply), ['image', undefined, undefined]);
});

const things = (...names) => names.map((name) => ({ name, file: null }));
/** The order a player sends for these names. */
const orderOf = (game, ...names) => names.map((name) => g.view(game, { host: true }).clue.items.find((x) => x.name === name).id);
it('things to sort come shuffled, without a hint of the right order', () => {
  const { game, people: [a, b] } = setup({ change: (x) => { Object.assign(x.rounds[0].categories[0].clues[0], { reply: 'order', items: things('One', 'Two', '', 'Three', 'Four') }); } });
  const send = (who, order) => g.sendIn(game, who, { files: [], order }, 2000);
  g.pick(game, 0, 0);
  g.show(game, 1000);
  assert.doesNotMatch(seen(game, a), /Two|mixed|right/);
  g.openBuzzers(game, 1000);
  const mine = g.view(game, { you: a.id }).clue;
  assert.deepEqual(mine.items.map((x) => x.id), [0, 1, 2, 3]);
  assert.notDeepEqual(mine.items.map((x) => x.name), ['One', 'Two', 'Three', 'Four']);
  assert.deepEqual([mine.right, mine.mixed], [undefined, undefined]);
  for (const bad of [undefined, 'x', [0, 1], [0, 1, 2, 2], [0, 1, 2, 9], [0, 1, 2, 3, 3]]) assert.throws(() => send(a, bad), /everything/);
  send(a, orderOf(game, 'Two', 'One', 'Three', 'Four'));
  send(b, orderOf(game, 'One', 'Two', 'Three', 'Four'));
  assert.deepEqual(game.clue.sent[1].order, g.view(game, { host: true }).clue.right);
  g.markByCloseness(game);
  assert.deepEqual([game.scores[a.id], game.scores[b.id], game.turn], [50, 100, b.id]);
  g.markByCloseness(game); // again changes nothing
  assert.deepEqual([game.scores[a.id], game.scores[b.id]], [50, 100]);
  g.reveal(game, 3000);
  assert.ok(g.view(game, { you: a.id }).clue.right);
});
it('in the final, the closest order wins the wager and the furthest loses it', () => {
  const { game, people } = setup({ players: 7, change: (x) => { x.final = oldFinal({ question: words('Rank them'), more: { question: [words('These')], answer: [] }, reply: 'order', items: things('1', '2', '3', '4', '5') }); } });
  for (const p of people) game.scores[p.id] = 1000;
  g.startFinal(game);
  for (const p of people) g.wager(game, p, 100);
  g.onward(game);
  g.show(game, 1000);
  assert.equal(g.view(game, { you: people[0].id }).clue.items, null); // the list waits for the last slide
  g.next(game, 2000);
  assert.equal(g.view(game, { you: people[0].id }).clue.items.length, 5);
  const orders = ['12345', '21345', '21345', '21354', '54321', '53421'];
  orders.forEach((x, i) => g.write(game, people[i], orderOf(game, ...x)));
  assert.throws(() => g.write(game, people[6], 'words'), /everything/);
  assert.equal(g.view(game).clue.final, undefined);
  assert.deepEqual(g.view(game, { you: people[1].id }).final.answered.length, 6);
  assert.throws(() => g.markByCloseness(game)); // not while they're still at it
  g.lockFinal(game, true);
  g.markByCloseness(game);
  // Second and third are equally close, and share second place. Whoever sent nothing comes last
  assert.deepEqual(people.map((p) => game.scores[p.id]), [1100, 1050, 1050, 950, 900, 900, 900]);
  g.mark(game, people[4].id, 0);
  assert.equal(game.scores[people[4].id], 1000);
});
it('a board keeps what is to be put in order, and refuses nonsense', () => {
  const board = emptyBoard();
  const [one, two] = board.rounds[0].categories[0].clues;
  Object.assign(one, { reply: 'order', items: [{ name: 'A', file: 'x'.repeat(22) + '.png', more: 1 }, { name: '', file: null }], question: words('Q') });
  Object.assign(two, { reply: 'text', items: things('gone') });
  const [clean, other] = cleanBoard(board).rounds[0].categories[0].clues;
  assert.deepEqual(clean.items, [{ name: 'A', file: 'x'.repeat(22) + '.png' }, { name: '', file: null }]);
  assert.equal(other.items, undefined);
  for (const items of [undefined, [null], [{ name: 'A', file: '../x' }], [{ file: null }], Array(16).fill({ name: 'A', file: null })]) { one.items = items; assert.throws(() => cleanBoard(board)); }
  // With one thing there's nothing to sort: the buzzers it is
  const { game } = setup({ change: (x) => { Object.assign(x.rounds[0].categories[0].clues[0], { reply: 'order', items: things('A') }); } });
  open(game, 0, 0);
  assert.equal(game.clue.stage, 'open');
});
it('without a right order, the host picks who gets which place', () => {
  const { game, people: [a, b, c, d] } = setup({ players: 4, change: (x) => { Object.assign(x.rounds[0].categories[0].clues[0], { reply: 'order', judged: true, items: things('A', 'B', 'C') }); } });
  g.pick(game, 0, 0);
  g.show(game, 1000);
  g.openBuzzers(game, 1000);
  assert.throws(() => g.markPlaces(game, [a.id]));
  for (const p of [a, b, c]) g.sendIn(game, p, { files: [], order: [2, 0, 1] }, 2000);
  assert.equal(g.view(game, { host: true }).clue.right, undefined);
  assert.throws(() => g.markByCloseness(game));
  for (const bad of [undefined, [], [a.id, a.id], [d.id], ['p99']]) assert.throws(() => g.markPlaces(game, bad), /first/);
  g.markPlaces(game, [c.id, a.id]);
  assert.deepEqual([a, b, c, d].map((p) => game.scores[p.id] ?? 0), [50, 0, 100, 0]);
  assert.equal(game.turn, c.id);
  g.markPlaces(game, [b.id, c.id, a.id]); // a change of mind
  assert.deepEqual([a, b, c].map((p) => game.scores[p.id]), [0, 100, 50]);
  g.reveal(game, 3000);
  assert.equal(g.view(game, { you: a.id }).clue.right, undefined);
});
it('places also go for text answers, and for wagers in the final', () => {
  const { game, people } = setup({ players: 6, change: (x) => { x.rounds[0].categories[0].clues[0].reply = 'text'; x.final = oldFinal({ question: words('Rank'), reply: 'order', judged: true, items: things('A', 'B', 'C') }); } });
  g.pick(game, 0, 0);
  g.show(game, 1000);
  g.openBuzzers(game, 1000);
  g.sendIn(game, people[1], { text: 'one', files: [] }, 2000);
  g.markPlaces(game, [people[1].id]);
  assert.equal(game.scores[people[1].id], 100);
  g.close(game);
  for (const p of people) game.scores[p.id] = 1000;
  g.startFinal(game);
  for (const p of people) g.wager(game, p, 100);
  g.onward(game);
  g.show(game, 1000);
  for (const p of people.slice(0, 5)) g.write(game, p, [0, 1, 2]);
  assert.throws(() => g.markPlaces(game, [people[0].id])); // still writing
  g.lockFinal(game, true);
  assert.throws(() => g.markPlaces(game, [people[5].id])); // sent nothing
  g.markPlaces(game, people.slice(0, 5).map((p) => p.id).reverse());
  assert.deepEqual(people.map((p) => game.scores[p.id]), [900, 950, 1000, 1050, 1100, 900]);
  assert.equal(cleanBoard(game.board).final.steps[1].judged, true);
});
it('a category can have a picture, with or without a name', () => {
  const file = `${'a'.repeat(22)}.png`;
  const { game, people: [a] } = setup({ change: (b) => { Object.assign(b.rounds[0].categories[0], { name: '', file }); } });
  const board = () => g.view(game, { you: a.id }).board;
  assert.deepEqual([board()[0].name, board()[0].file, board()[1].file], ['', file, undefined]);
  open(game);
  assert.equal(g.view(game, { you: a.id }).clue.categoryFile, file);
  const bad = emptyBoard('Test');
  bad.rounds[0].categories[0].file = '../secret.png';
  assert.throws(() => cleanBoard(bad), { status: 400 });
  assert.equal('file' in cleanBoard(emptyBoard('Test')).rounds[0].categories[0], false);
});
