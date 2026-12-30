import assert from 'node:assert/strict';
import { it } from 'node:test';
import { cleanBoard, emptyBoard, readYouTube } from '../shared/board.js';

it('keeps a good board as it is, and drops what doesn’t belong', () => {
  const board = emptyBoard('Mine');
  assert.deepEqual(cleanBoard(board), board);
  board.extra = 1;
  board.rounds[0].categories[0].clues[0].question = { layout: 'video', text: 'x', media: { kind: 'youtube', id: 'dQw4w9WgXcQ', start: 5, end: 3, evil: true } };
  const clean = cleanBoard(board);
  assert.equal(clean.extra, undefined);
  assert.deepEqual(clean.rounds[0].categories[0].clues[0].question.media, { kind: 'youtube', id: 'dQw4w9WgXcQ', start: 5, end: 0 });
});
it('refuses broken boards', () => {
  const broken = (change) => { const b = emptyBoard(); change(b, b.rounds[0].categories); return () => cleanBoard(b); };
  const clue = (x) => (b, c) => Object.assign(c[0].clues[0], x);
  for (const change of [(b) => { b.rounds = []; }, (b, c) => { c.length = 0; }, (b, c) => { c[0].clues.pop(); }, (b) => { b.title = 'x'.repeat(81); }, clue({ value: 1.5 }), clue({ value: -1 }), clue({ question: null }),
    clue({ question: { layout: 'nope', text: '', media: null } }), clue({ question: { layout: 'image', text: '', media: { kind: 'image', file: '../../x.png' } } }), (b, c) => { while (c.length < 9) c.push(structuredClone(c[0])); }]) assert.throws(broken(change), { status: 400 });
  assert.throws(() => cleanBoard(null), { status: 400 });
});
it('drops media that doesn’t fit the layout', () => {
  const board = emptyBoard();
  board.rounds[0].categories[0].clues[0].question = { layout: 'text', text: 'x', media: { kind: 'youtube', id: 'dQw4w9WgXcQ' } };
  assert.equal(cleanBoard(board).rounds[0].categories[0].clues[0].question.media, null);
});
it('keeps an image above text, but no video there', () => {
  const board = emptyBoard();
  const [one, two] = board.rounds[0].categories[0].clues;
  one.question = { layout: 'stack', text: 'Who is this?', media: { kind: 'image', file: `${'a'.repeat(22)}.png` } };
  two.question = { layout: 'stack', text: 'x', media: { kind: 'youtube', id: 'dQw4w9WgXcQ' } };
  const [first, second] = cleanBoard(board).rounds[0].categories[0].clues;
  assert.deepEqual(first.question, one.question);
  assert.deepEqual(second.question, { layout: 'stack', text: 'x', media: null });
});
it('reads every kind of YouTube link', () => {
  const id = 'dQw4w9WgXcQ';
  for (const link of [`https://www.youtube.com/watch?v=${id}`, `youtube.com/watch?v=${id}&list=x`, `https://youtu.be/${id}?si=abc`, `https://m.youtube.com/shorts/${id}`, `https://www.youtube.com/embed/${id}`, `https://music.youtube.com/watch?v=${id}`]) assert.deepEqual(readYouTube(link), { id, start: 0 }, link);
  assert.equal(readYouTube(`https://youtu.be/${id}?t=1m30s`).start, 90);
  assert.equal(readYouTube(`https://youtu.be/${id}?t=42`).start, 42);
  for (const link of ['', 'hello', 'https://example.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com/watch?v=short', 'https://vimeo.com/123']) assert.equal(readYouTube(link), null, link);
});
