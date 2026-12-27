import assert from 'node:assert/strict';
import { it } from 'node:test';
import * as g from '../server/game.js';
import { emptyBoard } from '../shared/board.js';

function setup({ players = 2, settings = {} } = {}) {
  const board = emptyBoard('Test');
  for (const [c, category] of board.rounds[0].categories.entries()) for (const [r, clue] of category.clues.entries()) { clue.question.text = `Q${c}${r}`; clue.answer.text = `secret ${c}${r}`; }
  const game = g.newGame({ code: 'BCDF', host: 'h', board });
  g.setSettings(game, settings);
  const people = Array.from({ length: players }, (_, i) => g.addPlayer(game, `s${i}`, `P${i}`));
  g.start(game);
  return { game, people };
}
const buzz = (game, player) => g.award(game, [{ player: player.id, at: 1100 }], 1100);
const ask = (game, c = 0, r = 1) => { g.pick(game, c, r); g.show(game, 1000); if (game.clue.stage !== 'open') g.openBuzzers(game, 1000); };

it('right answers score and choose next; wrong ones cost points and let the others try', () => {
  const { game, people: [a, b] } = setup();
  ask(game);
  buzz(game, a);
  g.judge(game, false, 2000);
  assert.equal(game.scores[a.id], -200);
  assert.equal(game.clue.stage, 'open');
  assert.equal(g.canBuzz(game, a), false);
  buzz(game, b);
  g.judge(game, true, 3000);
  assert.deepEqual([game.scores[b.id], game.turn, game.clue.stage, game.clue.side], [200, b.id, 'answer', 'answer']);
  g.close(game);
  assert.deepEqual(game.used, ['0-1']);
  assert.throws(() => g.pick(game, 0, 1), /has been played/);
  g.restore(game, 0, 1);
  g.pick(game, 0, 1);
  g.close(game, false);
  assert.deepEqual(game.used, []);
});
it('when everyone has missed, buzzers stay closed', () => {
  const { game, people } = setup({ settings: { penalty: false } });
  ask(game);
  for (const p of people) { buzz(game, p); g.judge(game, false, 2000); }
  assert.equal(game.clue.stage, 'question');
  assert.deepEqual(Object.values(game.scores), [0, 0]);
  g.reveal(game, 3000);
  assert.equal(game.clue.stage, 'answer');
});
it('a team shares its score and its one go', () => {
  const { game, people: [a, b, c, d] } = setup({ players: 4, settings: { teams: true } });
  assert.deepEqual([a.team === c.team, b.team === d.team, a.team === b.team], [true, true, false]);
  ask(game);
  buzz(game, a);
  g.judge(game, false, 2000);
  assert.deepEqual([g.canBuzz(game, c), g.canBuzz(game, b)], [false, true]);
  assert.equal(game.scores[a.team], -200);
  const late = g.addPlayer(game, 's9', 'Late');
  assert.ok(late.team);
  assert.throws(() => g.setSettings(game, { teams: false }), /before the game starts/);
});
it('only the host sees answers and unopened questions, and nobody sees the words while a clue loads', () => {
  const { game, people: [a] } = setup();
  const seen = () => JSON.stringify(g.view(game, { you: a.id }));
  assert.ok(!seen().includes('Q00') && !seen().includes('secret'));
  g.pick(game, 0, 0);
  assert.ok(!seen().includes('Q00'));
  g.show(game, 1000);
  assert.ok(seen().includes('Q00') && !seen().includes('secret'));
  assert.ok(JSON.stringify(g.view(game, { host: true })).includes('secret 00'));
  g.reveal(game, 2000);
  assert.ok(seen().includes('secret 00'));
  assert.ok(!seen().includes('"s0"')); // nor anyone's key
});
it('stops sound and video for an answer, and goes on from the same place after a wrong one', () => {
  const { game, people: [a] } = setup();
  game.board.rounds[0].categories[0].clues[0].question = { layout: 'video', text: '', media: { kind: 'youtube', id: 'dQw4w9WgXcQ', start: 10, end: 0 } };
  ask(game, 0, 0);
  g.award(game, [{ player: a.id, at: 5000 }], 5000);
  assert.deepEqual(game.clue.media, { playing: false, pos: 14, at: 5000 });
  g.judge(game, false, 9000);
  assert.deepEqual(game.clue.media, { playing: true, pos: 14, at: 9000 });
  g.setMedia(game, 'skip', 10_000, -5);
  assert.deepEqual(game.clue.media, { playing: true, pos: 10, at: 10_000 });
});
it('names are unique and tidy', () => {
  const { game } = setup();
  assert.equal(g.addPlayer(game, 'x', '  p0 \n').name, 'p0 2');
  assert.throws(() => g.addPlayer(game, 'y', '\u200b '), /name/);
});
it('a player who leaves while answering doesn’t block the game', () => {
  const { game, people: [a, b] } = setup();
  ask(game);
  buzz(game, a);
  g.removePlayer(game, a.id);
  assert.equal(game.clue.stage, 'question');
  g.openBuzzers(game, 5000);
  buzz(game, b);
  g.judge(game, true, 6000);
});
