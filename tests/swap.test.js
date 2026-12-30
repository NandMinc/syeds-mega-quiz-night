// Questions trading places in the editor, and the titles that say what they're worth.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { it } from 'node:test';
import { cleanBoard, emptyBoard, setSlides } from '../shared/board.js';
import { parasOf } from '../shared/free.js';

registerHooks({ resolve: (name, context, next) => next(name.startsWith('/shared/') ? new URL(`..${name}`, import.meta.url).href : name, context) });
const { swapClues } = await import('../site/lib/swap.js');

const words = (text) => ({ layout: 'text', text, media: null });
const box = (y, paras, h = 80) => ({ id: `b${y}`, type: 'box', x: 10, y, w: 600, h, paras });
const free = (...objs) => ({ layout: 'free', text: '', media: null, bg: '#2a2147', bgMedia: null, objs, notes: '' });
/** A board with 100, 200, 300... in each of its categories, and `question` and `answer` in the second square of the first one. */
function made(question, answer = words('')) {
  const board = emptyBoard();
  const { categories } = board.rounds[0];
  categories.forEach((c, i) => { c.name = ['History', 'Rivers'][i] ?? ''; c.clues.forEach((x, r) => { x.value = (r + 1) * 100; }); });
  Object.assign(categories[0].clues[1], { question, answer });
  return { board, categories };
}
const [A, B] = [{ c: 0, r: 1 }, { c: 1, r: 3 }];
/** What a question's slide says after going from 200 to 400. */
const after = (text, answer) => { const { categories } = made(words(text), answer && words(answer)); swapClues(categories, A, B); const x = categories[1].clues[3]; return answer ? x.answer.text : x.question.text; };

it('swaps the questions, and the points stay where they are', () => {
  const { board, categories } = made(words('One?'), words('1'));
  Object.assign(categories[1].clues[3], { question: words('Two?'), double: true });
  assert.deepEqual(swapClues(categories, A, B), []);
  assert.deepEqual([categories[0].clues[1], categories[1].clues[3]].map((x) => [x.question.text, x.value, x.double]), [['Two?', 200, true], ['One?', 400, undefined]]);
  assert.equal(categories[1].clues[3].answer.text, '1');
  assert.deepEqual(categories.map((c) => c.clues.map((x) => x.value)), categories.map((c) => c.clues.map((_, r) => (r + 1) * 100)));
  cleanBoard(board);
});
it('puts the new points in a title', () => {
  for (const [from, to] of [['History for 200\nWho?', 'History for 400\nWho?'], ['HISTORY 200', 'HISTORY 400'], ['$200\nWho?', '$400\nWho?'], ['200 points\nWho?', '400 points\nWho?'], ['Kings (200 pts)\nWho?', 'Kings (400 pts)\nWho?'], ['200: Kings\nWho?', '400: Kings\nWho?'], ['200 - Kings\nWho?', '400 - Kings\nWho?']]) assert.equal(after(from), to);
});
it('leaves other numbers alone', () => {
  for (const text of ['200', 'What is 100 + 200?', 'In the year 200?\nTrue or false', '200-year-old bridge\nWhere is it', '200 countries took part\nIn what', 'History for 1200\nWho?', 'History for 2000\nWho?', 'History for 1,200\nWho?', 'Kings\nThere were 200']) assert.equal(after(text), text);
});
it('changes an answer only if it’s surely a title', () => {
  assert.equal(after('What is 100 + 100?', '200'), '200');
  assert.equal(after('How many?', '200\nThat’s a lot'), '200\nThat’s a lot');
  assert.equal(after('How many?', 'History for 200\n200'), 'History for 400\n200');
  assert.equal(after('Kings for 200\nWho?', 'Kings for 200\nHenry'), 'Kings for 400\nHenry');
});
it('changes both titles, once each', () => {
  const { categories } = made(words('History for 200\nOne'));
  categories[1].clues[3].question = words('Rivers for 400\nTwo');
  assert.deepEqual(swapClues(categories, A, B), ['History for 400', 'Rivers for 200']);
  assert.deepEqual(swapClues(categories, A, B), ['Rivers for 400', 'History for 200']);
  assert.equal(categories[0].clues[1].question.text, 'History for 200\nOne');
});
it('writes a thousand the way it was written', () => {
  const { categories } = made(words('History for 1,000\nWho?'));
  [categories[0].clues[1].value, categories[1].clues[3].value] = [1000, 2000];
  swapClues(categories, A, B);
  assert.equal(categories[1].clues[3].question.text, 'History for 2,000\nWho?');
});
it('finds the title of an advanced slide, also in pieces, and on every slide', () => {
  const title = [{ list: false, runs: [{ t: 'History for ' }, { t: '2', b: true }, { t: '00', color: '#ffffff' }, { t: ' points' }] }];
  const { categories } = made(words(''));
  const clue = categories[0].clues[1];
  setSlides(clue, 'question', [free(box(300, parasOf('There were 200')), box(20, title)), free(box(10, parasOf('History')), box(12, parasOf('200')), box(400, parasOf('200')))]);
  assert.deepEqual(swapClues(categories, A, B), ['History for 400 points', '400']);
  assert.deepEqual(title[0].runs, [{ t: 'History for ' }, { t: '400', b: true }, { t: '', color: '#ffffff' }, { t: ' points' }]);
  assert.deepEqual(clue.question.objs[0].paras, parasOf('There were 200'));
  assert.deepEqual(clue.more.question[0].objs.map((o) => o.paras[0].runs[0].t), ['History', '400', '200']);
});
