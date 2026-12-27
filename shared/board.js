// What a board is. Used by the server, which checks every board saved, and by the editor.
//
// board  = { title, rounds: [{ type: 'grid', name?, categories: [{ name, clues: [clue] }] }], intro?: [slide], final?, cards?: [card] }
// final  = { name, cap, question, answer, more? }   (`cap`: what everyone may wager, however few points they have)
// card   = an item or class the maker made up (cards.js)
// clue   = { value, question: slide, answer: slide, more?: { question: [slide], answer: [slide] } }   (`more`: the slides after the first)
// clue.reply = 'text' or 'image' (pictures and text): everyone sends an answer in. Without it, they buzz.
//               'order': they put clue.items = [{ name, file }] in order. The list is in the right order,
//               unless `judged`: then the host picks who did best. Also on `final`.
// slide  = { layout, text, media }, or one from the advanced editor (free.js)
// media  = null | { kind: 'image' | 'audio' | 'video', file } | { kind: 'youtube', id, start, end, sound? }   (`sound`: a video that's only heard, uploaded ones too. `wait` on any but an image: the host starts it)
//
// Rounds are played in order. Points are what they say: a second board worth double has double points in it.

import { cleanCards } from './cards.js';
import { cleanFree, freeWords, isEmptyFree, MOST } from './free.js';

export const LIMITS = { title: 80, category: 60, text: 600, categories: 8, rows: 8, value: 100_000, rounds: 4, cap: 1_000_000, items: 15, item: 60 };

/** The slide layouts, and the media each can hold. */
export const LAYOUTS = {
  text: { name: 'Text', media: [] },
  image: { name: 'Image', media: ['image'] },
  split: { name: 'Text + image', media: ['image'] },
  video: { name: 'Video', media: ['video', 'youtube'] },
  audio: { name: 'Audio', media: ['audio', 'youtube', 'video'] },
};

/** How players can answer a question. '' is the usual way, and isn't written down. */
export const REPLIES = { '': 'Buzzers', text: 'Send in text', image: 'Send in pictures or text', order: 'Put things in order' };
/** The things to sort that are filled in. It takes at least two to be a question. */
export const itemsOf = (clue) => (clue.items ?? []).filter((x) => x.name.trim() || x.file);
/** How close an order is: things in the right place, and how many places they're off in all. */
export const compareOrder = (order, right) => ({ hits: order.filter((x, i) => right[i] === x).length, off: order.reduce((sum, x, i) => sum + Math.abs(i - right.indexOf(x)), 0) });

export const emptySlide = () => ({ layout: 'text', text: '', media: null });
export const emptyClue = (value) => ({ value, question: emptySlide(), answer: emptySlide() });
export const emptyCategory = (values) => ({ name: '', clues: values.map(emptyClue) });
export const emptyRound = (values = [100, 200, 300, 400, 500], columns = 5) => ({ type: 'grid', categories: Array.from({ length: columns }, () => emptyCategory(values)) });
export const emptyBoard = (title = 'Untitled board') => ({ title, rounds: [emptyRound()] });
export const emptyFinal = () => ({ name: '', cap: 1000, question: emptySlide(), answer: emptySlide() });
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
function cleanReply({ reply, items, judged }, kinds) {
  if (!reply || !kinds.includes(reply)) return {};
  if (reply !== 'order') return { reply };
  if (!Array.isArray(items) || items.length > LIMITS.items) throw wrong(`There are at most ${LIMITS.items} things to put in order.`);
  return { reply, ...(judged === true ? { judged } : {}), items: items.map((x) => {
    if (!isObject(x) || (x.file && !FILE.test(x.file))) throw wrong('Something to put in order is broken.');
    return { name: text(x.name, LIMITS.item, 'A name'), file: x.file || null };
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
  const intro = board.intro ?? [];
  if (!Array.isArray(intro) || intro.length > MOST.slides) throw wrong(`There are at most ${MOST.slides} rules slides.`);
  const cards = cleanCards(board.cards, { wrong, text });
  return {
    title: text(board.title, LIMITS.title, 'The title').trim() || 'Untitled board', rounds: board.rounds.map(cleanRound),
    ...(intro.length ? { intro: intro.map(cleanSlide) } : {}), ...(board.final ? { final: cleanFinal(board.final) } : {}), ...(cards.length ? { cards } : {}),
  };
}
function cleanFinal(final) {
  if (!isObject(final) || !Number.isInteger(final.cap) || final.cap < 0 || final.cap > LIMITS.cap) throw wrong(`The most anyone may wager is a whole number up to ${LIMITS.cap}.`);
  return { name: text(final.name, LIMITS.category, 'The final round’s name'), cap: final.cap, question: cleanSlide(final.question), answer: cleanSlide(final.answer), ...cleanMore(final.more), ...cleanReply(final, ['order']) };
}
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
        return {
          name: text(category.name, LIMITS.category, 'A category name'),
          clues: category.clues.map((clue) => {
            if (!isObject(clue) || !Number.isInteger(clue.value) || clue.value < 0 || clue.value > LIMITS.value) throw wrong(`Points are whole numbers from 0 to ${LIMITS.value}.`);
            return { value: clue.value, question: cleanSlide(clue.question), answer: cleanSlide(clue.answer), ...cleanMore(clue.more), ...cleanReply(clue, Object.keys(REPLIES)) };
          }),
        };
      }),
  };
}
