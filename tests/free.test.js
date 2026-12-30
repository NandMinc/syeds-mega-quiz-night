// Slides from the advanced editor, and questions with several slides.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as g from '../server/game.js';
import { cleanBoard, emptyBoard, isPlayable, setSlides, slidesOf, slideWords } from '../shared/board.js';
import { MOST, parasOf } from '../shared/free.js';
import { between, readWords, restyle, splice } from '../site/lib/words.js';

const FILE = (letter, extension) => `${letter.repeat(22)}.${extension}`;
const thing = (id, type, more = {}) => ({ id, type, x: 10, y: 20, w: 300, h: 200, ...more });
const free = (...objs) => ({ layout: 'free', text: '', media: null, bg: '#2a2147', bgMedia: null, objs, notes: '' });
const words = (id, text, more = {}) => thing(id, 'box', { paras: parasOf(text), ...more });
const simple = (text) => ({ layout: 'text', text, media: null });
function boardWith(question, answer = [simple('secret answer')]) {
  const board = emptyBoard('Test');
  const clue = board.rounds[0].categories[0].clues[0];
  setSlides(clue, 'question', question);
  setSlides(clue, 'answer', answer);
  return cleanBoard(board);
}
const first = (board) => board.rounds[0].categories[0].clues[0];

describe('advanced slides', () => {
  it('come through a save the same, and saving again changes nothing', () => {
    const all = free(words('a', 'One\nTwo', { shape: 'star', fill: '#FFC233', stroke: '#000000', dash: true, shadow: true, g: 'g1', step: 2 }), thing('b', 'line', { stroke: '#ffffff', sw: 8, head: 'end' }),
      thing('c', 'image', { media: { kind: 'image', file: FILE('a', 'png') }, mask: 'circle', blur: 5 }), thing('d', 'video', { media: { kind: 'youtube', id: 'dQw4w9WgXcQ', start: 5, end: 0 } }),
      thing('e', 'audio', { media: { kind: 'audio', file: FILE('b', 'mp3') } }), thing('f', 'table', { cells: [['x', 'y']], headRow: true }));
    const board = boardWith([all]);
    assert.deepEqual(cleanBoard(board), board);
    const { objs } = first(board).question;
    assert.deepEqual([objs[0].fill, objs[0].step, objs[0].g, objs[2].mask, objs[3].media.start, objs[5].cells], ['#ffc233', 2, 'g1', 'circle', 5, [['x', 'y']]]);
    assert.equal(slideWords(first(board).question), 'One\nTwo\nx y');
  });
  it('lose whatever could be more than a look', () => {
    const evil = 'red;background:url(https://evil.example)';
    const { question } = first(boardWith([{ ...free(words('a', 'Hi', { color: evil, font: evil, onclick: 'x', paras: [{ list: 'yes', runs: [{ t: 'Hi', color: evil, font: 'constructor', b: 'yes', html: '<b>' }] }] })), bg: evil, script: 1 }]));
    assert.ok(!JSON.stringify(question).includes('evil'));
    assert.deepEqual([question.objs[0].paras, question.objs[0].onclick, question.script], [[{ list: false, runs: [{ t: 'Hi' }] }], undefined, undefined]);
  });
  it('are refused when broken or too big', () => {
    const bad = [
      { ...free(), objs: null }, free(null), free(thing('a', 'script')), free(thing('a', 'constructor')), free(words('a', 'x'), words('a', 'y')), free(words('a b', 'x')), free(words('a', 'x', { x: '5' })), free(words('a', 'x', { w: null })),
      free(thing('a', 'box')), free(words('a', 'x'.repeat(MOST.words + 1))), free(thing('a', 'image', { media: { kind: 'image', file: '../x.png' } })), free(thing('a', 'table', { cells: [['a'], ['b', 'c']] })), free(thing('a', 'table', { cells: [] })),
      free(...Array.from({ length: MOST.objs + 1 }, (_, i) => words(`o${i}`, 'x'))), { ...free(), notes: 'x'.repeat(MOST.notes + 1) },
    ];
    for (const slide of bad) assert.throws(() => boardWith([slide]), { status: 400 }, JSON.stringify(slide).slice(0, 90));
    assert.throws(() => boardWith(Array.from({ length: MOST.slides + 1 }, () => simple('x'))), { status: 400 });
  });
  it('take only what fits: no sound in a picture’s place', () => {
    const board = boardWith([free(thing('a', 'image', { media: { kind: 'audio', file: FILE('a', 'mp3') } }))]);
    assert.equal(first(board).question.objs[0].media, null);
    assert.equal(isPlayable(first(board)), false);
  });
  it('leave boards from before them as they were', () => {
    const board = boardWith([simple('Old')]);
    assert.deepEqual(Object.keys(first(board)), ['value', 'question', 'answer']);
    assert.deepEqual(slidesOf(first(board), 'question'), [simple('Old')]);
  });
});

describe('playing them', () => {
  function game(question, answer) {
    const play = g.newGame({ code: 'BCDF', host: 'h', board: boardWith(question, answer) });
    const player = g.addPlayer(play, 's', 'Ann');
    g.start(play);
    g.pick(play, 0, 0);
    return { play, player, seen: () => JSON.stringify(g.view(play, { you: player.id })), host: () => g.view(play, { host: true }).clue };
  }
  it('shows players only what has come in, and never the host’s notes', () => {
    const { play, seen, host } = game([{ ...free(words('a', 'part zero'), words('b', 'part one', { step: 1 }), words('c', 'part three', { step: 3 })), notes: 'my notes' }, simple('second slide')]);
    assert.ok(!seen().includes('part'));
    g.show(play, 1000);
    const has = () => ['part zero', 'part one', 'part three', 'second slide', 'secret answer', 'my notes'].filter((x) => seen().includes(x));
    assert.deepEqual(has(), ['part zero']);
    assert.deepEqual([host().notes, host().next, host().count], ['my notes', 'part', 2]);
    g.next(play, 2000);
    assert.deepEqual(has(), ['part zero', 'part one']);
    g.next(play, 3000);
    assert.deepEqual([has(), host().next], [['part zero', 'part one', 'part three'], 'slide']);
    g.next(play, 4000);
    assert.deepEqual([has(), host().next], [['second slide'], null]);
    assert.throws(() => g.next(play, 5000), /last slide/);
    g.back(play, 6000);
    assert.deepEqual(has(), ['part zero']);
    assert.throws(() => g.back(play, 6000), /first slide/);
    g.reveal(play, 7000);
    assert.deepEqual(has(), ['secret answer']);
  });
  it('lets the buzzers stay open from slide to slide, but holds the slides while someone answers', () => {
    const { play, player } = game([simple('one'), simple('two'), simple('three')], [simple('A'), simple('B')]);
    g.show(play, 1000);
    g.openBuzzers(play, 1000);
    g.next(play, 2000);
    assert.equal(play.clue.stage, 'open');
    g.award(play, [{ player: player.id, at: 2500 }], 2500);
    assert.throws(() => g.next(play, 2600));
    g.judge(play, true, 3000);
    assert.deepEqual([play.clue.side, play.clue.n], ['answer', 0]);
    g.next(play, 4000);
    assert.equal(g.slideOf(play).text, 'B');
  });
  it('starts a sound when its part comes in, on the clock the slide already has', () => {
    const media = (letter) => ({ media: { kind: 'audio', file: FILE(letter, 'mp3') } });
    const { play } = game([free(thing('a', 'audio', media('a')), thing('b', 'audio', { ...media('b'), step: 1 })), free(words('c', 'x'), thing('d', 'audio', { ...media('d'), step: 2 }))]);
    g.show(play, 1000);
    assert.deepEqual(play.clue.media, { playing: true, pos: 0, at: 1000, from: {} });
    g.next(play, 5000);
    assert.deepEqual(play.clue.media, { playing: true, pos: 4, at: 5000, from: { 1: 4 } });
    g.next(play, 9000);
    assert.equal(play.clue.media, null);
    g.next(play, 9500);
    assert.deepEqual(play.clue.media, { playing: true, pos: 0, at: 9500, from: { 2: 0 } });
  });
  it('goes on with games saved before slides had numbers', () => {
    const { play, seen } = game([simple('one'), simple('two')]);
    g.show(play, 1000);
    delete play.clue.n; delete play.clue.step;
    assert.ok(seen().includes('one'));
    g.next(play, 2000);
    assert.ok(seen().includes('two'));
  });
});

describe('text', () => {
  const at = (p, c) => ({ p, c });
  const line = (...runs) => ({ list: false, runs });
  it('changes the look of some words, and joins what looks the same', () => {
    const bold = restyle(parasOf('one two\nthree'), at(0, 4), at(1, 2), () => ({ b: true }));
    assert.deepEqual(bold, [line({ t: 'one ' }, { t: 'two', b: true }), line({ t: 'th', b: true }, { t: 'ree' })]);
    assert.deepEqual(between(bold, at(0, 5), at(1, 3)), [{ t: 'wo', b: true }, { t: 'th', b: true }, { t: 'r' }]);
    assert.deepEqual(restyle(bold, at(0, 0), at(1, 9), () => ({ b: undefined })), parasOf('one two\nthree'));
  });
  it('puts in text over several lines, looking like what’s before it', () => {
    const start = [line({ t: 'one ' }, { t: 'two', b: true }), line({ t: 'three' })];
    assert.deepEqual(splice(start, at(0, 6), at(1, 2), 'X\nY'), { paras: [line({ t: 'one ' }, { t: 'twX', b: true }), line({ t: 'Y', b: true }, { t: 'ree' })], at: at(1, 1) });
    assert.deepEqual(splice([line()], at(0, 0), at(0, 0), 'a'), { paras: parasOf('a'), at: at(0, 1) });
  });
  it('each line can have its own alignment, which stays through a save and through typing', () => {
    const paras = [{ list: false, align: 'right', runs: [{ t: 'a' }] }, { list: true, align: 'center', runs: [{ t: 'b' }] }, { list: false, align: 'url(x)', runs: [{ t: 'c' }] }];
    const [o] = first(boardWith([free(thing('a', 'box', { paras, align: 'justify' }))])).question.objs;
    assert.deepEqual([o.align, ...o.paras.map((p) => p.align)], ['justify', 'right', 'center', undefined]);
    assert.deepEqual(splice(o.paras, at(0, 1), at(0, 1), '\nx').paras.map((p) => p.align), ['right', 'right', 'center', undefined]);
    const t = (data) => ({ nodeType: 3, nodeName: '#text', data });
    const el = (nodeName, childNodes = [], dataset = {}) => ({ nodeType: 1, nodeName, childNodes, dataset });
    assert.deepEqual(readWords(el('DIV', [el('DIV', [t('a'), el('BR'), t('b')], { align: 'right' }), el('DIV', [t('c')])])).paras, [
      { list: false, align: 'right', runs: [{ t: 'a' }] }, { list: false, align: 'right', runs: [{ t: 'b' }] }, line({ t: 'c' })]);
  });
  it('reads back what browsers make of typing, and drops looks that aren’t ours', () => {
    const t = (data) => ({ nodeType: 3, nodeName: '#text', data });
    const el = (nodeName, childNodes = [], dataset = {}) => ({ nodeType: 1, nodeName, childNodes, dataset });
    const inner = t('two');
    const root = el('DIV', [t('loose'), el('DIV', [t('one '), el('SPAN', [inner], { f: '{"b":true}' }), el('SPAN', [t('!')], {})]), el('DIV', [el('BR')], { list: '1' }), el('DIV', [el('DIV', [t('nested')])])]);
    const { paras, at: places } = readWords(root, [{ node: inner, offset: 1 }, { node: root, offset: 2 }]);
    assert.deepEqual(paras, [line({ t: 'loose' }), line({ t: 'one ' }, { t: 'two', b: true }, { t: '!' }), { list: true, runs: [] }, line({ t: 'nested' })]);
    assert.deepEqual(places, [at(1, 5), at(2, 0)]);
    assert.deepEqual(readWords(el('DIV')).paras, [line()]);
  });
});

it('lines come in one by one, or together with the one above, and stay so when the text changes', async () => {
  const { stepsOf } = await import('../shared/free.js');
  const { numberLines, stillTogether, withAbove } = await import('../site/lib/words.js');
  const lines = (...list) => list.map((t) => ({ list: false, runs: t ? [{ t }] : [] }));
  const steps = (paras) => paras.map((p) => p.step ?? 0);
  const drake = lines('I like green', '', 'Bring me a screenshot', '', 'Include the name');
  assert.deepEqual(steps(numberLines(drake)), [1, 0, 2, 0, 3]);
  const grouped = numberLines(drake, 0, [false, false, false, false, true]);
  assert.deepEqual(steps(grouped), [1, 0, 2, 0, 2]);
  assert.deepEqual(withAbove(grouped), [false, false, false, false, true]);
  // The box itself comes at click 3, with its first line
  assert.deepEqual(steps(numberLines(drake, 3)), [0, 0, 4, 0, 5]);
  assert.deepEqual(steps(numberLines(lines('a', 'b', 'c'), 3, [false, true, false])), [0, 0, 4]);
  const again = (was, now) => steps(numberLines(now, 0, stillTogether(was, now)));
  const abc = numberLines(lines('a', 'b', 'c', 'd'), 0, [false, false, true, false]); // a, b+c, d
  assert.deepEqual(again(abc, lines('new', 'a', 'b', 'c', 'd')), [1, 2, 3, 3, 4]);
  assert.deepEqual(again(abc, lines('a', 'b', 'between', 'c', 'd')), [1, 2, 2, 2, 3]);
  assert.deepEqual(again(abc, lines('a', 'b', 'c', 'd', 'end')), [1, 2, 2, 3, 4]);
  assert.deepEqual(again(abc, lines('b', 'c', 'd')), [1, 1, 2]);
  assert.deepEqual(again(abc, lines('a', 'd')), [1, 2]);
  assert.deepEqual(again(abc, lines()), []);
  // In a game they come at the same click
  const slide = { layout: 'free', objs: [{ step: 0, paras: grouped }] };
  assert.deepEqual(stepsOf(slide), [1, 2]);
});

it('a background picture can be pulled to the slide’s shape, and only a picture', () => {
  const fitOf = (extra) => {
    const board = emptyBoard('Test');
    board.rounds[0].categories[0].clues[0].question = { layout: 'free', text: '', media: null, bg: '#000000', bgMedia: { kind: 'image', file: FILE('a', 'png') }, objs: [], notes: '', ...extra };
    return cleanBoard(board).rounds[0].categories[0].clues[0].question.bgFit;
  };
  assert.deepEqual([fitOf({ bgFit: 'fill' }), fitOf({}), fitOf({ bgFit: 'x' }), fitOf({ bgFit: 'fill', bgMedia: null })], ['fill', undefined, undefined, undefined]);
});
