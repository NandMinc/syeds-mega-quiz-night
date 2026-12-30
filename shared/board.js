// What a board is. Used by the server, which checks every board saved, and by the editor.
//
// board  = { title, rounds: [{ type: 'grid', name?, categories: [{ name, file?, color?, clues: [clue] }] }], cover?: [slide], intro?: [slide], final?, cards?: [card] }   (`cover`: the title page, `intro`: the rules)
//          (a category's `file`: a picture shown with its name, or instead of it)
// final  = { name, steps: [step] }, played from first to last. Boards from before December 28, 2026 have another shape: readFinal
// step   = { type: 'slides', question, more? }
//        | { type: 'wager', least, cap, limit, fixed?, safe? }   (`limit`: a key of WAGERS. `fixed`: a wager can't be changed. `safe`: a wrong answer doesn't lose it)
//        | { type: 'question', name, worth: 'points' or 'wager', value, pays, ...as a clue }   (`pays`: percents of that, by place. The last goes for the rest)
// card   = an item or class the maker made up (cards.js)
// category = { name, clues: [clue], color? }   (`color`: 0 to 7, one of the site's, or '#rrggbb'. Without it, it goes by the category's place)
// clue   = { value, question: slide, answer: slide, more?: { question: [slide], answer: [slide] } }   (`more`: the slides after the first)
// clue.reply = 'text' or 'image' (pictures and text): everyone sends an answer in. Without it, they buzz.
//               'order': they put clue.items = [{ name, file }] in order. The list is in the right order,
//               unless `judged`: then the host picks who did best.
//               'choice': they buzz, then pick one of clue.items = [{ name, file, right? }]. If none is `right`, the host judges.
//               'spot': they buzz, then click a place on the slide, and the host judges.
//               'pick': everyone picks one of clue.items, as for 'choice'. Marked when the answer comes out.
//               'near' and 'under': everyone sends a number, and the closest to clue.target wins; with 'under' without going over it.
//               'talk': no buzzers, the host runs it. 'write' (only in the final): everyone writes until the host says stop.
// clue.time  = seconds on the countdown, which starts when they can answer. clue.double: a Daily Double, only on a board
// slide  = { layout, text, media }, or one from the advanced editor (free.js)
// media  = null | { kind: 'image' | 'audio' | 'video', file } | { kind: 'youtube', id, start, end, sound? }   (`sound`: a video that's only heard, uploaded ones too. `wait` on any but an image: the host starts it)
//
// Rounds are played in order. Points are what they say: a second board worth double has double points in it.

import { cleanCards } from './cards.js';
import { cleanFree, freeWords, isEmptyFree, MOST } from './free.js';

export const LIMITS = { title: 80, category: 60, text: 2000, answer: 2000, categories: 8, rows: 8, value: 100_000, rounds: 4, cap: 1_000_000, items: 15, item: 60, option: 120, steps: 12, pays: 10, percent: 1000, time: 600, number: 1e12 };

/** The slide layouts, and the media each can hold. */
export const LAYOUTS = {
  text: { name: 'Text', media: [] },
  image: { name: 'Image', media: ['image'] },
  split: { name: 'Text beside image', media: ['image'] },
  stack: { name: 'Image above text', media: ['image'] },
  video: { name: 'Video', media: ['video', 'youtube'] },
  audio: { name: 'Audio', media: ['audio', 'youtube', 'video'] },
};

/** How players can answer a question. '' is the usual way, and isn't written down. */
export const REPLIES = { '': 'Buzzers', text: 'Send in text', image: 'Send in pictures or text', order: 'Put things in order', choice: 'Buzz, then pick an option', pick: 'Everyone picks an option', near: 'Everyone guesses a number: closest wins', under: 'Everyone guesses a number: closest without going over', spot: 'Buzz, then click a spot on the slide', talk: 'Out loud, without buzzers' };
/** In the final there's one more. */
export const FINAL_REPLIES = { write: 'Write an answer, until you say stop', ...REPLIES };
/** The replies where someone buzzes first and then does something. */
export const AFTER_BUZZ = ['choice', 'spot'];
/** The replies that need a list of things, and those with a number to guess. */
export const LISTS = ['order', 'choice', 'pick'];
export const NUMBERS = ['near', 'under'];
/** A number the way people type it: 1,200 or $1 200.50. Null if it isn't one. */
export function readNumber(text) {
  const plain = String(text ?? '').replace(/[\s,'’$€£¥%]/g, '').replace(/[−–]/g, '-');
  const n = /^[-+]?(\d+\.?\d*|\.\d+)$/.test(plain) ? Number(plain) : NaN;
  return Number.isFinite(n) && Math.abs(n) <= LIMITS.number ? n : null;
}
export const WAGERS = { more: 'A set amount, or all they have', cap: 'A set amount', have: 'All they have', any: 'As much as they like', none: 'Nothing: the host sets the wagers' };
export const PAYS = [100, 50, 0, -50, -100];
/** The things to sort or pick from that are filled in. It takes at least two to be a question. */
export const itemsOf = (clue) => (clue.items ?? []).filter((x) => x.name.trim() || x.file);
/** How close an order is: things in the right place, and how many places they're off in all. */
export const compareOrder = (order, right) => ({ hits: order.filter((x, i) => right[i] === x).length, off: order.reduce((sum, x, i) => sum + Math.abs(i - right.indexOf(x)), 0) });

export const emptySlide = () => ({ layout: 'text', text: '', media: null });
export const emptyClue = (value) => ({ value, question: emptySlide(), answer: emptySlide() });
export const emptyCategory = (values) => ({ name: '', clues: values.map(emptyClue) });
export const emptyRound = (values = [100, 200, 300, 400, 500], columns = 5) => ({ type: 'grid', categories: Array.from({ length: columns }, () => emptyCategory(values)) });
export const emptyBoard = (title = 'Untitled board') => ({ title, rounds: [emptyRound()] });
export const emptyStep = (type, cap = 1000) => ({ type,
  ...(type === 'wager' ? { least: 0, cap, limit: 'more' } : { question: emptySlide(), answer: emptySlide() }), ...(type === 'question' ? { name: '', worth: 'wager', value: cap, pays: [...PAYS], reply: 'write' } : {}) });
export const emptyFinal = (cap = 1000) => ({ name: '', steps: [emptyStep('wager', cap), emptyStep('question', cap)] });
/** A final in today's shape. It used to be always a wager and then one question. */
export function readFinal(final) {
  if (!final || final.steps) return final;
  const { name = '', cap, ...clue } = final;
  return { name, steps: [{ ...emptyStep('wager'), cap }, { ...emptyStep('question', Math.min(LIMITS.value, cap) || 0), ...clue, reply: clue.reply === 'order' ? 'order' : 'write' }] };
}
/** The steps that have something to show. A wager alone is no final. */
export function stepsToPlay(final) {
  const steps = (readFinal(final)?.steps ?? []).filter((x) => x.type === 'wager' || isPlayable(x));
  return steps.some((x) => x.type !== 'wager') ? steps : [];
}
export const roundName = (board, n) => board.rounds[n].name || `Board ${n + 1}`;

export const isEmptySlide = (slide) => (slide.layout === 'free' ? isEmptyFree(slide) : !slide.text.trim() && !slide.media);
/** All slides of a clue's 'question' or 'answer', in order. There's always at least one. */
export const slidesOf = (clue, side) => [clue[side], ...(clue.more?.[side] ?? [])];
export function setSlides(clue, side, [first, ...rest]) {
  const more = { question: [], answer: [], ...clue.more, [side]: rest };
  clue[side] = first;
  if (more.question.length || more.answer.length) clue.more = more; else delete clue.more;
}
/** Every file and video on a slide. */
export const mediaOf = (slide) => (slide.layout === 'free' ? [slide.bgMedia, ...slide.objs.map((o) => o.media)] : [slide.media]).filter(Boolean);
/** A slide in words, for lists and for the host. */
export function slideWords(slide) {
  const written = slide.layout === 'free' ? freeWords(slide) : slide.text.trim();
  const [first] = mediaOf(slide);
  return written || (first?.sound ? 'Audio' : { image: 'Image', audio: 'Audio', video: 'Video', youtube: 'YouTube video' }[first?.kind]) || '';
}
/** Media as it goes in a place for `kinds`, or null if it doesn't fit. In a sound's place, a video is only heard. */
export function fitMedia(media, kinds) {
  if (!kinds.includes(media?.kind)) return null;
  const { sound, ...rest } = media;
  return kinds.includes('audio') && media.kind !== 'audio' ? { ...rest, sound: true } : rest;
}
/** A clue without a question can't be played. */
export const isPlayable = (clue) => slidesOf(clue, 'question').some((slide) => !isEmptySlide(slide));

/** The id in any kind of YouTube link, and where the link starts, or null. */
export function readYouTube(text) {
  const link = String(text ?? '').trim();
  let url;
  try { url = new URL(/^https?:/i.test(link) ? link : `https://${link}`); } catch { return null; }
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = url.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') id = url.searchParams.get('v') ?? /^\/(?:embed|shorts|live)\/([^/]+)/.exec(url.pathname)?.[1];
  if (!/^[\w-]{11}$/.test(id ?? '')) return null;
  const time = url.searchParams.get('t') ?? url.searchParams.get('start') ?? '';
  const [, h, m, s] = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(time) ?? [];
  return { id, start: Number(h ?? 0) * 3600 + Number(m ?? 0) * 60 + Number(s ?? 0) };
}

export const FILE = /^[\w-]{22}\.[a-z0-9]{3,4}$/;

const wrong = (message) => Object.assign(new Error(message), { status: 400, expected: true });
const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
function text(value, most, what) {
  if (typeof value !== 'string') throw wrong(`${what} is missing.`);
  if (value.length > most) throw wrong(`${what} is too long. The most is ${most} characters.`);
  return value;
}
const seconds = (value) => (Number.isInteger(value) && value > 0 && value < 86_400 ? value : 0);

function cleanSlide(slide) {
  if (isObject(slide) && slide.layout === 'free') return cleanFree(slide, cleanMedia);
  if (!isObject(slide) || !Object.hasOwn(LAYOUTS, slide.layout)) throw wrong('A slide has an unknown layout.');
  return { layout: slide.layout, text: text(slide.text, LIMITS.text, 'Slide text'), media: cleanMedia(slide.media, LAYOUTS[slide.layout].media) };
}
function cleanMore(more) {
  const sides = ['question', 'answer'].map((side) => {
    const slides = isObject(more) ? more[side] ?? [] : [];
    if (!Array.isArray(slides) || slides.length >= MOST.slides) throw wrong(`A question or answer has at most ${MOST.slides} slides.`);
    return [side, slides.map(cleanSlide)];
  });
  return sides.some(([, slides]) => slides.length) ? { more: Object.fromEntries(sides) } : {};
}
function cleanReply({ reply, items, judged, target, time }, kinds) {
  return { ...cleanKind({ reply, items, judged, target }, kinds), ...(time ? { time: whole(time, 0, LIMITS.time, 'A countdown, in seconds,') } : {}) };
}
function cleanKind({ reply, items, judged, target }, kinds) {
  if (!reply || !kinds.includes(reply)) return {};
  if (NUMBERS.includes(reply)) {
    if (target !== undefined && target !== null && !(Number.isFinite(target) && Math.abs(target) <= LIMITS.number)) throw wrong('The number to guess is broken.');
    return { reply, ...(Number.isFinite(target) ? { target } : {}) };
  }
  if (!LISTS.includes(reply)) return { reply };
  if (!Array.isArray(items) || items.length > LIMITS.items) throw wrong(`There are at most ${LIMITS.items} things to pick from or put in order.`);
  const pick = reply !== 'order';
  return { reply, ...(judged === true && !pick ? { judged } : {}), items: items.map((x) => {
    if (!isObject(x) || (x.file && !FILE.test(x.file))) throw wrong('Something to pick or put in order is broken.');
    return { name: text(x.name, pick ? LIMITS.option : LIMITS.item, 'A name'), file: x.file || null, ...(pick && x.right === true ? { right: true } : {}) };
  }) };
}
function cleanMedia(given, kinds) {
  const media = isObject(given) ? fitMedia(given, kinds) : null;
  if (!media) return null;
  const how = { ...(media.sound ? { sound: true } : {}), ...(media.wait === true && media.kind !== 'image' ? { wait: true } : {}) };
  if (media.kind === 'youtube') {
    if (!/^[\w-]{11}$/.test(media.id)) throw wrong("That isn't a YouTube video.");
    const [start, end] = [seconds(media.start), seconds(media.end)];
    return { kind: 'youtube', id: media.id, start, end: end > start ? end : 0, ...how };
  }
  if (typeof media.file !== 'string' || !FILE.test(media.file)) throw wrong('A slide has an unknown file.');
  return { kind: media.kind, file: media.file, ...how };
}

/** A copy with only what belongs in a board, or an error saying what's wrong with it. */
export function cleanBoard(board) {
  if (!isObject(board) || !Array.isArray(board.rounds)) throw wrong("That isn't a board.");
  if (board.rounds.length < 1 || board.rounds.length > LIMITS.rounds) throw wrong(`A game has 1 to ${LIMITS.rounds} boards.`);
  const before = (name, what) => {
    const slides = board[name] ?? [];
    if (!Array.isArray(slides) || slides.length > MOST.slides) throw wrong(`There are at most ${MOST.slides} ${what}.`);
    return slides.length ? { [name]: slides.map(cleanSlide) } : {};
  };
  const cards = cleanCards(board.cards, { wrong, text });
  return {
    title: text(board.title, LIMITS.title, 'The title').trim() || 'Untitled board', rounds: board.rounds.map(cleanRound),
    ...before('cover', 'title pages'), ...before('intro', 'rules slides'), ...(board.final ? { final: cleanFinal(board.final) } : {}), ...(cards.length ? { cards } : {}),
  };
}
const whole = (n, from, to, what) => { if (!Number.isInteger(n) || n < from || n > to) throw wrong(`${what} is a whole number from ${from} to ${to}.`); return n; };
function cleanFinal(given) {
  const final = isObject(given) ? readFinal(given) : null;
  if (!final || !Array.isArray(final.steps)) throw wrong('The final question is broken.');
  if (final.steps.length > LIMITS.steps) throw wrong(`A final has at most ${LIMITS.steps} steps.`);
  return { name: text(final.name, LIMITS.category, 'The final round’s name'), steps: final.steps.map(cleanStep) };
}
/** Also for the host, who can change these during a game. */
export function cleanWager(step) {
  if (!isObject(step) || !Object.hasOwn(WAGERS, step.limit)) throw wrong('A wager needs a limit.');
  return { type: 'wager', least: whole(step.least, 0, LIMITS.cap, 'The least anyone may wager'), cap: whole(step.cap, 0, LIMITS.cap, 'The most anyone may wager'), limit: step.limit, ...(step.fixed === true ? { fixed: true } : {}), ...(step.safe === true ? { safe: true } : {}) };
}
function cleanStep(step) {
  if (!isObject(step)) throw wrong('A step of the final is broken.');
  if (step.type === 'wager') {
    return cleanWager(step);
  }
  const slides = { question: cleanSlide(step.question), answer: cleanSlide(step.answer), ...cleanMore(step.more) };
  if (step.type === 'slides') return { type: 'slides', ...slides };
  if (step.type !== 'question' || !['points', 'wager'].includes(step.worth)) throw wrong('A step of the final is of an unknown kind.');
  if (!Array.isArray(step.pays) || !step.pays.length || step.pays.length > LIMITS.pays) throw wrong(`There are 1 to ${LIMITS.pays} places with points.`);
  return {
    type: 'question', name: text(step.name, LIMITS.category, 'A question’s name'), worth: step.worth, value: whole(step.value, 0, LIMITS.value, 'What a question is worth'),
    pays: step.pays.map((x) => whole(x, -LIMITS.percent, LIMITS.percent, 'What a place gets, in percent,')), ...slides, ...cleanReply(step, Object.keys(FINAL_REPLIES)),
  };
}
const isColor = (x) => (Number.isInteger(x) && x >= 0 && x < 8) || (typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x));
function cleanRound(round) {
  if (!isObject(round) || round.type !== 'grid' || !Array.isArray(round.categories)) throw wrong("That isn't a board.");
  const { categories } = round;
  const rows = categories[0]?.clues?.length;
  if (categories.length < 1 || categories.length > LIMITS.categories) throw wrong(`A board has 1 to ${LIMITS.categories} categories.`);
  if (!(rows >= 1 && rows <= LIMITS.rows)) throw wrong(`A category has 1 to ${LIMITS.rows} clues.`);
  const name = round.name === undefined ? '' : text(round.name, LIMITS.category, 'A board’s name').trim();
  return {
      type: 'grid', ...(name ? { name } : {}),
      categories: categories.map((category) => {
        if (!isObject(category) || !Array.isArray(category.clues) || category.clues.length !== rows) throw wrong('Every category needs the same number of clues.');
        if (category.file && !FILE.test(category.file)) throw wrong('A category has a broken picture.');
        return {
          name: text(category.name, LIMITS.category, 'A category name'), ...(category.file ? { file: category.file } : {}), ...(isColor(category.color) ? { color: category.color } : {}),
          clues: category.clues.map((clue) => {
            if (!isObject(clue) || !Number.isInteger(clue.value) || clue.value < 0 || clue.value > LIMITS.value) throw wrong(`Points are whole numbers from 0 to ${LIMITS.value}.`);
            return { value: clue.value, question: cleanSlide(clue.question), answer: cleanSlide(clue.answer), ...cleanMore(clue.more), ...cleanReply(clue, Object.keys(REPLIES)), ...(clue.double === true ? { double: true } : {}) };
          }),
        };
      }),
  };
}
