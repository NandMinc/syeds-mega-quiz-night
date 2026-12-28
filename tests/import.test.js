// Sorting an imported deck, and links the server follows.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { it } from 'node:test';
import { fetchPublic, isPublic } from '../server/link.js';

registerHooks({ resolve: (name, context, next) => next(name.startsWith('/shared/') ? new URL(`..${name}`, import.meta.url).href : name, context) });
const { isWayOn, itemsFrom, optionsFrom, sortDeck, wantsChoice, wantsOrder, wantsPicture, wantsSeveral, wantsSpot } = await import('../site/lib/deck.js');

const slide = (title, { links = [], words = [], tables = [], shapes = [], media = false } = {}) => ({ title, words: [title, ...words].filter(Boolean), links, tables, shapes, media });
const number = (list) => list.map((s, i) => ({ ...s, n: i + 1 }));

it('a deck with a linked table becomes boards, rules and a final question', () => {
  const cell = (text, to) => ({ text, to });
  const deck = number([
    slide('Rules', { words: ['No phones'] }), slide('', { words: ['score'] }),
    slide('', { links: [3, 5, 8, 9, 10, 12], tables: [[[cell('Songs', -1), cell('', -1)], [cell('$100', 3), cell('$100', 8)], [cell('$200', 5), cell('$200*', 9)], [cell('', -1), cell('$300', 10)], [cell('FINAL', 12), cell('', -1)]]] }),
    slide('SONGS - $100', { words: ['Which?'] }), slide('SONGS - $100', { words: ['This'], links: [2] }),
    slide('SONGS - $200', { words: ['Listen'], media: true }), slide('SONGS - $200', { words: ['EXTRA SLIDE'] }), slide('SONGS - $200', { words: ['That'], links: [2] }),
    slide('FILMS - $100', { words: ['One'], links: [2] }), slide('FILMS - $200', { words: ['Two'], links: [2] }), slide('FILMS - $300', { words: ['Three'] }), slide('FILMS - $300', { words: ['Four'], links: [2] }),
    slide('Final', { words: ['Wager up to $2,000'] }), slide('Final', { words: ['The end'] }),
  ]);
  const plan = sortDeck(deck);
  assert.deepEqual(plan.intro, [0]);
  assert.deepEqual(plan.final, { question: [12], answer: [13] });
  assert.deepEqual(plan.rounds[0].columns.map((c) => c.name), ['Songs', 'FILMS']);
  assert.deepEqual(plan.rounds[0].columns.map((c) => c.cells.map(({ question, answer, value }) => [question, answer, value])), [
    [[[3], [4], 100], [[5], [7], 200], [[], [], null]], [[[8], [], 100], [[9], [], 200], [[10], [11], 300]]]);
  assert.deepEqual(plan.left, [1]);
});
it('squares can be separate shapes, and a deck can have two boards', () => {
  const square = (c, r, text, to) => ({ x: c * 200, y: 100 + r * 100, w: 180, h: 80, text, to });
  const head = (c, text) => ({ x: c * 200, y: 10, w: 180, h: 60, text, to: -1 });
  const board = (from) => slide('', { links: [0, 1, 2, 3, 4, 5].map((n) => from + n), shapes: [head(0, 'A'), head(1, 'B'), ...[0, 1, 2, 3, 4, 5].map((n) => square(n % 2, Math.floor(n / 2), String((Math.floor(n / 2) + 1) * 100), from + n))] });
  const deck = number([board(2), board(8), ...Array.from({ length: 12 }, (_, n) => slide(`Q${n}`, { links: [n < 6 ? 0 : 1] }))]);
  const { rounds } = sortDeck(deck);
  assert.equal(rounds.length, 2);
  assert.deepEqual(rounds[1].columns.map((c) => [c.name, c.cells.map((x) => x.question[0])]), [['A', [8, 10, 12]], ['B', [9, 11, 13]]]);
});
it('a question can lead to its answer and back to the board, with buttons under the squares', () => {
  const square = (n, text, to) => ({ x: (n % 2) * 200, y: 100 + Math.floor(n / 2) * 100, w: 180, h: 80, text, to });
  const board = slide('', { links: [1, 3, 5, 7, 9, 12], shapes: [{ x: 0, y: 10, w: 180, h: 60, text: 'A', to: -1 }, { x: 200, y: 10, w: 180, h: 60, text: 'B', to: -1 }, ...[1, 3, 5, 7, 14].map((to, n) => square(n, String((Math.floor(n / 2) + 1) * 100), to)), { x: 60, y: 400, w: 150, h: 60, text: 'Final round', to: 9 }, { x: 260, y: 400, w: 150, h: 60, text: 'Scores', to: 12 }] });
  const both = (to) => slide('Q', { links: [to, 0] });
  const back = slide('A', { links: [0] });
  // The last question has its answer further on, after a hint
  const deck = number([board, both(2), back, both(4), back, both(6), back, both(8), back, slide('Q', { links: [10] }), slide('A', { links: [12] }), slide(''), slide('Scores', { words: ['Team 1'], links: [0] }), back, slide('Q', { links: [15, 16, 0] }), slide('Hint', { links: [14] }), back]);
  const plan = sortDeck(deck);
  assert.deepEqual(plan.rounds[0].columns.map((c) => [c.name, c.cells.map((x) => [x.value, x.question, x.answer])]), [
    ['A', [[100, [1], [2]], [200, [5], [6]], [300, [14, 15], [16]]]], ['B', [[100, [3], [4]], [200, [7], [8]], [null, [], []]]]]);
  assert.deepEqual(plan.final, { question: [9], answer: [10] });
  assert.deepEqual(plan.left, [11, 12, 13]);
});
it('without a board, slides are taken as question and answer in turn', () => {
  const plan = sortDeck(number(Array.from({ length: 7 }, (_, n) => slide(`S${n}`))));
  assert.equal(plan.guessed, true);
  assert.deepEqual(plan.rounds[0].columns.flatMap((c) => c.cells.map((x) => [x.question[0], x.answer[0]])), [[0, 1], [2, 3], [4, 5], [6, undefined]]);
});
it('the server only follows links to public addresses', async () => {
  for (const x of ['8.8.8.8', '1.1.1.1', '2606:4700::1111']) assert.equal(isPublic(x), true, x);
  for (const x of ['10.0.0.188', '192.168.1.1', '172.16.0.1', '127.0.0.1', '100.68.142.13', '169.254.169.254', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1', '64:ff9b::a00:1', '2002:a00:1::', '2001:0:1::', 'nonsense']) assert.equal(isPublic(x), false, x);
  for (const link of ['http://example.com/a.mp3', 'https://10.0.0.188/', 'https://[::1]/', 'https://127.1/', 'https://2130706433/', 'https://localhost/', 'https://example.com:8443/', 'https://a:b@example.com/', 'file:///etc/passwd', 'javascript:1', 'what', undefined]) await assert.rejects(fetchPublic(link), (e) => e.expected === true, String(link));
  await assert.rejects(fetchPublic('https://example.com/x', (host) => host === 'docs.google.com'), /can’t be used/);
});
it('knows a question that asks for a picture', () => {
  for (const x of ['Bring me a screenshot of a cat', 'Paste it into the channel', 'Send me a photo', 'Post your best drawing']) assert.equal(wantsPicture(x), true, x);
  for (const x of ['What anime is this picture from?', 'Which film won Best Picture?', 'Who sends letters?', 'Which photographer took this?']) assert.equal(wantsPicture(x), false, x);
});
it('finds the things to sort, and their order, on the slides', () => {
  const image = (file, x, y) => ({ type: 'image', x, y, w: 180, h: 150, media: { kind: 'image', file } });
  const words = (t, x, y, w = 200) => ({ type: 'box', x, y, w, h: 40, paras: [{ runs: [{ t }] }] });
  const free = (...objs) => ({ layout: 'free', objs });
  const intro = free(words('Rank these', 0, 0, 1280));
  const question = free(words('Rank these', 0, 0, 1280), image('a', 50, 120), words('Anna', 45, 275), image('b', 400, 125), words('Ben', 390, 280), image('c', 750, 118), words('Cleo', 740, 272));
  // Numbered, in no order on the slide
  const numbered = free(image('a', 750, 120), words('3. Anna', 740, 75), image('b', 50, 120), words('1. Benny', 45, 75), image('c', 400, 120), words('2. Cleo', 390, 75));
  assert.deepEqual(itemsFrom([intro, question], [numbered], 15), { known: true, items: [{ name: 'Ben', file: 'b' }, { name: 'Cleo', file: 'c' }, { name: 'Anna', file: 'a' }] });
  // By place: a row, then the one below, whatever numbers are beside them
  const placed = free(image('c', 60, 300), words('76.7', 60, 455), image('b', 500, 110), words('13.3', 500, 265), image('a', 50, 100), words('30.6', 50, 255));
  assert.deepEqual(itemsFrom([question], [placed], 15).items.map((x) => x.file), ['a', 'b', 'c']);
  assert.deepEqual([itemsFrom([question], [free(image('x', 0, 0))], 15).known, itemsFrom([question], [], 2).items.length], [false, 0]);
  assert.deepEqual(itemsFrom([intro], [numbered], 15).items, []);
});
it('knows a question that asks to sort things', () => {
  for (const x of ['Sort these people by days watched', 'You Will have to rank them in order.', 'Put the films in the right order', 'Organize the following films in order of length']) assert.equal(wantsOrder(x), true, x);
  for (const x of ['What rank was that monster?', 'Fate/Grand Order', 'In what order did they appear?', 'What sort of animal is this?']) assert.equal(wantsOrder(x), false, x);
});
it('a small button to another slide is dropped, a linked sentence or big box stays', () => {
  assert.equal(isWayOn({ text: 'Show answer', w: 250, h: 66 }), true);
  for (const x of [{ text: '', w: 250, h: 66 }, { text: 'Which film has this song in its opening scene?', w: 250, h: 66 }, { text: 'Big', w: 900, h: 400 }]) assert.equal(isWayOn(x), false);
});
it('knows a question with several right options', () => {
  for (const x of ['Select all that apply.', 'Pick two of these']) assert.equal(wantsSeveral(x), true, x);
  for (const x of ['Which of these is wrong?', 'Pick one']) assert.equal(wantsSeveral(x), false, x);
});
it('the slide a deck opens with is the title page, and rules stay rules', () => {
  const board = (at) => slide('', { links: [at, at, at, at, at], shapes: [0, 1, 2, 3, 4].map((n) => ({ x: 0, y: n * 100, w: 90, h: 80, text: String(n + 1), to: at })) });
  const start = (...titles) => { const { cover, intro } = sortDeck(number([...titles.map((t) => slide(t)), board(titles.length + 1), slide('Q')])); return { cover, intro }; };
  assert.deepEqual(start('Quiz party', 'Rules', 'More'), { cover: [0], intro: [1, 2] });
  assert.deepEqual(start('How to play', 'More'), { cover: [], intro: [0, 1] });
  assert.deepEqual(start('Quiz party'), { cover: [0], intro: [] });
});
it('finds options to pick from: pictures, or the lines of a list', () => {
  const lines = (...t) => ({ type: 'box', x: 0, y: 0, w: 900, h: 300, paras: t.map((x) => ({ runs: [{ t: x }] })) });
  const image = (file, x) => ({ type: 'image', x, y: 100, w: 180, h: 150, media: { kind: 'image', file } });
  const free = (...objs) => ({ layout: 'free', objs });
  const list = free(lines('Which show?'), lines('a) One', 'b) Two', '', 'c) Three'));
  assert.deepEqual(optionsFrom([list], [], 15), { known: false, items: ['One', 'Two', 'Three'].map((name) => ({ name, file: null })) });
  assert.deepEqual(optionsFrom([list], [free(lines('Two'))], 15).items[1], { name: 'Two', file: null, right: true });
  const long = optionsFrom([free(lines('10. One', '2. Two', '3. Three', 'x'.repeat(500)))], [], 15).items;
  assert.deepEqual([long[0].name, long[3].name.length], ['One', 120]); // one that goes on and on is cut short
  assert.equal(optionsFrom([list], [list], 15).known, false); // the whole list again says nothing
  const marked = structuredClone(list);
  marked.objs[1].paras[3].runs[0].color = '#ffff00';
  assert.deepEqual(optionsFrom([list], [marked], 15).items.map((x) => x.right), [undefined, undefined, true]); // coloured on the answer
  const pictures = free(lines('Which of these?'), image('a', 0), image('b', 300), image('c', 600));
  const found = optionsFrom([pictures], [free(image('c', 0))], 15);
  assert.deepEqual([found.known, found.items.map((x) => x.right)], [true, [undefined, undefined, true]]);
  assert.deepEqual(optionsFrom([free(lines('Just a question'))], [], 15).items, []);
});
it('knows a question to pick one from, or to find something in', () => {
  for (const x of ['Which of these is wrong?', 'which one of them did I like']) assert.equal(wantsChoice(x), true, x);
  for (const x of ['Which film is this?', 'Of these, name two']) assert.equal(wantsChoice(x), false, x);
  for (const x of ['Who is hiding and where?', 'Find the cat', 'Where’s Waldo?']) assert.equal(wantsSpot(x), true, x);
  for (const x of ['What show is this?', 'What rank was that monster?']) assert.equal(wantsSpot(x), false, x);
});
