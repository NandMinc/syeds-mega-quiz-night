// Undo and redo in the board editor.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { makeHistory } from '../site/lib/history.js';

it('goes back and forth, to the part where the change was', () => {
  const x = makeHistory('a', 0);
  assert.equal(x.undo(), null);
  x.note('b', 0);
  x.open('final');
  x.note('c', 'final');
  assert.deepEqual(x.undo(), { text: 'b', place: 'final' });
  assert.deepEqual(x.undo(), { text: 'a', place: 0 });
  assert.equal(x.undo(), null);
  assert.deepEqual(x.redo(), { text: 'b', place: 0 });
  assert.deepEqual(x.redo(), { text: 'c', place: 'final' });
  assert.equal(x.redo(), null);
});
it('opens a removed board again, and the one beside it on redo', () => {
  const x = makeHistory('two', 1);
  x.note('one', 0);
  assert.deepEqual(x.undo(), { text: 'two', place: 1 });
  assert.deepEqual(x.redo(), { text: 'one', place: 0 });
});
it('forgets what was undone once something else changes', () => {
  const x = makeHistory('a', 0);
  x.note('b', 0);
  x.undo();
  x.note('c', 0);
  assert.equal(x.canRedo, false);
  assert.equal(x.undo().text, 'a');
});
it('takes typing as one step until there’s a pause', () => {
  const x = makeHistory('', 0);
  for (const [text, time] of [['h', 1000], ['hi', 1500], ['hi!', 4000]]) x.note(text, 0, { key: 'name', time });
  x.note('swapped', 0, { time: 4100 });
  assert.deepEqual([x.undo(), x.undo(), x.undo()].map((s) => s.text), ['hi!', 'hi', '']);
});
it('takes everything in one dialog as one step', () => {
  const x = makeHistory('a', 0);
  x.note('b', 0, { key: 'one', stays: true, time: 0 });
  x.note('c', 0, { key: 'one', stays: true, time: 1e6 });
  x.note('d', 0, { key: 'two', stays: true, time: 1e6 });
  assert.deepEqual([x.undo().text, x.undo().text], ['c', 'a']);
});
it('has no step for what ends as it began, or didn’t change', () => {
  const x = makeHistory('a', 0);
  assert.equal(x.note('a', 0), false);
  x.note('b', 0, { key: 'one', stays: true });
  x.note('a', 0, { key: 'one', stays: true });
  assert.equal(x.canUndo, false);
  x.note('c', 0, { key: 'one', stays: true });
  assert.equal(x.undo().text, 'a');
});
it('doesn’t keep more than a hundred steps, or too much', () => {
  const x = makeHistory('0', 0);
  for (let n = 1; n <= 150; n++) x.note(String(n), 0);
  let n = 0;
  while (x.undo()) n++;
  assert.equal(n, 100);
  const big = makeHistory('a'.repeat(15e6), 0);
  for (const letter of 'bcd') big.note(letter.repeat(15e6), 0);
  assert.deepEqual([big.undo()?.text[0], big.undo()?.text[0], big.undo()], ['c', 'b', null]);
});
