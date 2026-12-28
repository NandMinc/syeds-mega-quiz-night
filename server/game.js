// The rules of a game, as plain functions on one plain object: no sockets, no timers, no clock (rooms.js has those).
// Whoever answers and scores is a "contestant": a team when teams are on, or else a player.
import { AFTER_BUZZ, cleanWager, compareOrder, emptySlide, isEmptySlide, isPlayable, itemsOf, LIMITS as BOARD, LISTS, mediaOf, NUMBERS, readFinal, readNumber, REPLIES, roundName, slidesOf, slideWords, stepsToPlay } from '../shared/board.js';
import { EFFECTS, isUsable, needsClue, needsTarget } from '../shared/cards.js';
import { atStep, startOf, stepsOf } from '../shared/free.js';
import { problem } from './problem.js';

export const LIMITS = { players: 40, teams: 8, name: 20, answer: BOARD.answer, reply: BOARD.answer, pictures: 4 };
export const COLORS = 8;

export function cleanName(name) {
  const text = [...String(name ?? '').normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, LIMITS.name).join('');
  if (!text) throw problem('Choose a name first.');
  return text;
}

export function newGame({ code, host, board }) {
  return {
    code, host, board, round: 0, phase: 'lobby',
    settings: { teams: false, autoOpen: false, penalty: true },
    players: [], teams: [], scores: {}, used: [], clue: null, turn: null, seq: 0, nextId: 1,
    usedIn: {}, hands: {}, final: null, news: null, log: [],
  };
}

/** A game saved by an older version. One that was in its final question goes back to the board: that part has changed too much. */
export function upgrade(game) {
  if (game.board.final && !game.board.final.steps) {
    game.board.final = readFinal(game.board.final);
    if (Object.keys(game.final?.marks ?? {}).length) game.final = { wagers: {}, answers: {}, marks: {}, part: game.board.final.steps.length };
    else game.final = null;
    if (game.clue?.kind === 'final') Object.assign(game, { phase: 'board', clue: null });
  }
  if (game.clue && !game.clue.kind) game.clue.asks = true;
  return game;
}

const grid = (game) => game.board.rounds[game.round].categories;
const key = (c, r) => `${c}-${r}`;
export const playerById = (game, id) => game.players.find((p) => p.id === id);
export const contestantOf = (game, player) => (game.settings.teams ? player.team : player.id);
const contestants = (game) => (game.settings.teams ? game.teams : game.players);
/** May this player buzz, going by who they are and who has had a go? */
export const canBuzz = (game, player) => Boolean(game.clue?.asks) && !game.clue.reply && !game.clue.talk && contestantOf(game, player) !== null && !isOut(game, contestantOf(game, player));
const isOut = ({ clue }, id) => clue.out.includes(id) || Boolean(clue.blocked?.includes(id));
/** Tells everyone. Pages show it when `n` changes. */
const say = (game, text, kind = '') => { game.news = { n: (game.news?.n ?? 0) + 1, text, kind }; };
const nameOf = (game, id) => contestants(game).find((x) => x.id === id)?.name ?? 'Someone';

function freeName(list, name, own) {
  const taken = new Set(list.filter((x) => x !== own).map((x) => x.name.toLowerCase()));
  let free = name;
  for (let n = 2; taken.has(free.toLowerCase()); n++) free = `${[...name].slice(0, LIMITS.name - 3).join('')} ${n}`;
  return free;
}
const smallestTeam = (game) => [...game.teams].sort((a, b) => size(game, a) - size(game, b))[0]?.id ?? null;
const size = (game, team) => game.players.filter((p) => p.team === team.id).length;

export function addPlayer(game, secret, name) {
  name = freeName(game.players, cleanName(name));
  if (game.players.length >= LIMITS.players) throw problem('This game is full.', 409);
  const id = `p${game.nextId++}`;
  const player = { id, secret, name, color: (game.nextId - 2) % COLORS, team: game.settings.teams ? smallestTeam(game) : null };
  game.players.push(player);
  if (game.phase !== 'lobby') deal(game, player);
  return player;
}
export function removePlayer(game, id) {
  game.players = game.players.filter((p) => p.id !== id);
  delete game.scores[id];
  if (game.hands) delete game.hands[id];
  if (game.turn === id) game.turn = null;
  if (game.clue?.sent) game.clue.sent = game.clue.sent.filter((x) => x.contestant !== id);
  if (game.clue?.buzz?.player === id) Object.assign(game.clue, { buzz: null, stage: 'question' });
  const daily = game.clue?.daily;
  if (daily && game.clue.stage === 'wager' && (daily.player === id || daily.contestant === id)) Object.assign(daily, { player: null, ...(daily.contestant === id && { contestant: null, wager: null }) });
}
export const rename = (game, player, name) => { player.name = freeName(game.players, cleanName(name), player); };
/** Their picture's file, or null for none. */
export const setFace = (player, file) => { player.face = file; };

// Teams

export function addTeam(game) {
  if (game.teams.length >= LIMITS.teams) throw problem(`The most is ${LIMITS.teams} teams.`);
  const id = `t${game.nextId++}`;
  const colors = new Set(game.teams.map((t) => t.color));
  const color = Array.from({ length: COLORS }, (_, i) => i).find((i) => !colors.has(i)) ?? 0;
  game.teams.push({ id, name: freeName(game.teams, `Team ${game.teams.length + 1}`), color });
}
function findTeam(game, id) {
  const team = game.teams.find((t) => t.id === id);
  if (!team) throw problem("That team doesn't exist.");
  return team;
}
export const renameTeam = (game, id, name) => { const team = findTeam(game, id); team.name = freeName(game.teams, cleanName(name), team); };
export function removeTeam(game, id) {
  findTeam(game, id);
  if (game.teams.length <= 2) throw problem('A team game needs at least two teams.');
  game.teams = game.teams.filter((t) => t.id !== id);
  delete game.scores[id];
  if (game.turn === id) game.turn = null;
  for (const p of game.players) if (p.team === id) p.team = smallestTeam(game);
}
export function setTeam(game, player, id) {
  if (!game.settings.teams) throw problem("This game doesn't have teams.");
  player.team = findTeam(game, id).id;
}
export function shuffleTeams(game, random = Math.random) {
  if (!game.settings.teams) throw problem("This game doesn't have teams.");
  const order = game.players.map((p) => [random(), p]).sort((a, b) => a[0] - b[0]);
  order.forEach(([, p], i) => { p.team = game.teams[i % game.teams.length].id; });
}

export function setSettings(game, changes) {
  for (const [name, value] of Object.entries(changes ?? {})) {
    if (!Object.hasOwn(game.settings, name) || typeof value !== 'boolean') throw problem("That setting doesn't exist.");
    if (name === 'teams' && value !== game.settings.teams) {
      if (game.phase !== 'lobby') throw problem('Teams can only be turned on or off before the game starts.', 409);
      game.scores = {};
      game.settings.teams = value;
      while (value && game.teams.length < 2) addTeam(game);
      for (const p of game.players) p.team = null;
      for (const p of game.players) if (value) p.team = smallestTeam(game);
    }
    game.settings[name] = value;
  }
}

// Playing

export function start(game) {
  if (game.phase !== 'lobby') throw problem('The game has already started.', 409);
  game.phase = 'board';
  for (const player of game.players) deal(game, player);
  if (game.board.cover) put(game, { kind: 'cover' });
  else if (game.board.intro) intro(game);
}
const onBoard = (game) => { if (game.phase !== 'board') throw problem('Go back to the board first.', 409); };
/**
 * What's up: the title page ('cover'), the rules ('intro'), a part of the final ('final'), or a question of the board (no `kind`).
 * `asks`: a question played like the board's, also in the final. `after`: what whoever buzzes does, 'choice' or 'spot'.
 */
function put(game, more) {
  game.phase = 'clue';
  game.clue = { seq: ++game.seq, value: null, stage: 'loading', side: 'question', n: 0, step: 0, showAt: null, openAt: null, out: [], buzz: null, order: [], result: null, media: null, ...more };
}
/** The rules, or whatever the board's maker wants to say first. The host can bring them back later. */
export function intro(game) {
  if (game.clue?.kind !== 'cover') onBoard(game);
  if (!game.board.intro) throw problem('This board has no rules slides.', 409);
  put(game, { kind: 'intro' });
}
export function setRound(game, n) {
  onBoard(game);
  if (!Number.isInteger(n) || !game.board.rounds[n]) throw problem("That board doesn't exist.");
  if (n === game.round) return;
  const usedIn = { ...game.usedIn, [game.round]: game.used };
  Object.assign(game, { usedIn, used: usedIn[n] ?? [], round: n });
  say(game, roundName(game.board, n));
}
export function finish(game) { leaveFinal(game); Object.assign(game, { phase: 'over', clue: null }); }
export function resume(game) {
  if (game.phase !== 'over') throw problem("The game isn't over.", 409);
  game.phase = 'board';
}

/** Puts a clue up. It stays hidden ('loading') until `show`, so that everyone's pictures and videos can load first. */
export function pick(game, c, r) {
  onBoard(game);
  const clue = grid(game)[c]?.clues[r];
  if (!clue) throw problem("That clue doesn't exist.");
  if (game.used.includes(key(c, r))) throw problem('That one has been played.', 409);
  if (!isPlayable(clue)) throw problem('That clue has no question.', 409);
  if (!clue.double) {
    put(game, { c, r, value: clue.value });
    return ask(game, clue.reply);
  }
  put(game, { c, r, stage: 'wager', daily: { contestant: null, player: null, wager: null } });
  if (contestants(game).some((x) => x.id === game.turn)) dailyFor(game, game.turn);
}

// A Daily Double: one player or team wagers first, and then answers alone. clue.daily is { contestant, player, wager }, and
// clue.value is their wager once the question is up.

const daily = (game) => { const clue = current(game, 'wager'); if (!clue.daily) throw problem("That can't be done right now.", 409); return clue.daily; };
/** All they have, or the most a question on this board is worth, if that's more. */
const mostDaily = (game, id) => Math.max(1, game.scores[id] ?? 0, ...grid(game).flatMap((c) => c.clues.map((x) => x.value)));
/** Whose it is: whoever's turn it was, unless the host says otherwise. */
export function dailyFor(game, id) {
  const it = daily(game);
  if (!contestants(game).some((x) => x.id === id)) throw problem("They aren't in this game.");
  if (it.contestant !== id) Object.assign(it, { contestant: id, player: null, wager: null });
}
/** By `player`, or by the host for them. */
export function dailyWager(game, player, n) {
  const it = daily(game);
  if (it.contestant === null) throw problem('Choose who plays it first.', 409);
  if (player && contestantOf(game, player) !== it.contestant) throw problem('This one isn’t yours.', 409);
  const most = mostDaily(game, it.contestant);
  if (!Number.isInteger(n) || n < 1 || n > most) throw problem(`Wager a whole number from 1 to ${most}.`);
  Object.assign(it, { wager: n, player: player?.id ?? it.player });
}
/** On to the question, once there's a wager. */
export function dailyGo(game) {
  const it = daily(game);
  if (it.wager === null) throw problem('There’s no wager yet.', 409);
  it.player ??= game.players.find((p) => contestantOf(game, p) === it.contestant)?.id ?? null;
  if (it.player === null) throw problem('There’s nobody in that team.', 409);
  Object.assign(game.clue, { stage: 'loading', value: it.wager });
  // They answer alone, so what everyone else would send in is picked or said aloud instead
  const { reply } = source(game);
  ask(game, reply === 'pick' ? 'choice' : AFTER_BUZZ.includes(reply) ? reply : '');
}
/** How the question that's up is answered. */
function ask(game, kind) {
  const { clue } = game;
  if (LISTS.includes(kind) && itemsOf(source(game)).length < 2) kind = '';
  for (const x of ['sentFrom', 'mixed', 'reply', 'sent', 'after', 'talk']) delete clue[x];
  clue.asks = true;
  if (AFTER_BUZZ.includes(kind)) clue.after = kind;
  else if (kind === 'talk') clue.talk = true;
  else if (kind) Object.assign(clue, { reply: kind, sent: [] });
  if (kind === 'order') mix(game);
}
const current = (game, ...stages) => {
  if (!game.clue) throw problem('No clue is open.', 409);
  if (stages.length && !stages.includes(game.clue.stage)) throw problem("That can't be done right now.", 409);
  return game.clue;
};
function source({ board, clue, round }) {
  if (['cover', 'intro'].includes(clue.kind)) { const [question, ...rest] = board[clue.kind]; return { question, answer: emptySlide(), more: { question: rest, answer: [] } }; }
  return clue.kind === 'final' ? stepsToPlay(board.final)[clue.part] : board.rounds[round].categories[clue.c].clues[clue.r];
}
const slides = (game, side = game.clue.side) => slidesOf(source(game), side);
/** The slide that's up. Games saved before a side could have several slides have no `n` or `step`. */
export const slideOf = (game) => slides(game)[game.clue.n ?? 0];
export const questionMedia = (game) => [...slides(game, 'question').flatMap(mediaOf), ...(hasOptions(game.clue) ? optionsOf(game).filter((x) => x.file).map(({ file }) => ({ kind: 'image', file })) : [])];
const optionsOf = (game) => itemsOf(source(game));
const hasOptions = (clue) => clue?.after === 'choice' || clue?.reply === 'pick';
const plays = (media) => ['audio', 'video', 'youtube'].includes(media?.kind);
/** What starts by itself. On an advanced slide everything shares one clock, and `from` says where on it each step came in. */
function playFrom(slide, at) {
  if (slide.layout === 'free') return playsAt(slide, 0) ? { playing: true, pos: 0, at, from: {} } : null;
  return plays(slide.media) ? { playing: true, pos: slide.media.start ?? 0, at, ...(slide.media.wait ? { playing: false } : {}) } : null;
}
const playsAt = (slide, step) => slide.objs.some((o) => plays(o.media) && startOf(o) === step);
/** What the host's next click brings up, so they can see it first. */
function coming(game) {
  const next = nextIs(game);
  if (!next) return null;
  const { notes, ...slide } = atStep(...(next === 'slide' ? [slides(game)[(game.clue.n ?? 0) + 1], 0] : [slideOf(game), nextStep(game)]));
  return slide;
}
/** The next click's parts of the slide that's up, or undefined. */
const nextStep = (game) => stepsOf(slideOf(game)).find((step) => step > (game.clue.step ?? 0));
/** What the host's next click does: 'play', 'part', 'slide' or null. */
function nextIs(game) {
  const step = nextStep(game);
  if (step === undefined) return (game.clue.n ?? 0) + 1 < slides(game).length ? 'slide' : null;
  const { objs } = slideOf(game);
  return objs.some((o) => o.play === step && o.step < step) && !objs.some((o) => o.step === step || o.until === step || o.paras?.some((p) => p.step === step)) ? 'play' : 'part';
}
/** The things to sort, in a new order. What players get to see is numbered by that, so the numbers say nothing. */
function mix(game, random = Math.random) {
  const mixed = itemsOf(source(game)).map((_, i) => i);
  for (let i = mixed.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [mixed[i], mixed[j]] = [mixed[j], mixed[i]]; }
  if (mixed.every((x, i) => x === i)) mixed.push(mixed.shift());
  game.clue.mixed = mixed;
}
const rightOrder = ({ clue }) => clue.mixed.map((_, i) => clue.mixed.indexOf(i));
function cleanOrder({ clue }, order) {
  if (!Array.isArray(order) || order.length !== clue.mixed.length || !clue.mixed.every((_, i) => order.includes(i))) throw problem('Put everything in order first.');
  return [...order];
}
const MOVING = ['question', 'open', 'sending', 'answer', 'info', 'writing', 'locked']; // when the host can go through the slides

function turnTo(game, n, at) { Object.assign(game.clue, { n, step: 0 }); game.clue.media = playFrom(slideOf(game), at); }
/** Brings in the slide's next part, or else the next slide of the question or the answer. */
export function next(game, at) {
  const clue = current(game, ...MOVING);
  const step = nextStep(game);
  if (step === undefined) {
    if (!nextIs(game)) throw problem('That was the last slide.', 409);
    return turnTo(game, (clue.n ?? 0) + 1, at);
  }
  clue.step = step;
  if (!playsAt(slideOf(game), step)) return;
  const pos = clue.media ? place(clue.media, at) : 0;
  clue.media = { playing: true, pos, at, from: { ...clue.media?.from, [step]: pos } };
}
/** To the start of this slide, or from there to the slide before. */
export function back(game, at) {
  const clue = current(game, ...MOVING);
  if (!clue.step && !clue.n) throw problem('This is the first slide.', 409);
  turnTo(game, clue.step ? clue.n : clue.n - 1, at);
}

export function show(game, at) {
  const clue = current(game, 'loading');
  Object.assign(clue, { stage: clue.asks ? 'question' : clue.type === 'question' ? 'writing' : 'info', showAt: at, media: playFrom(slideOf(game), at) });
  if (clue.asks || clue.type === 'question') entry(game);
  if (clue.daily) {
    Object.assign(clue, { stage: 'buzzed', buzz: { player: clue.daily.player, contestant: clue.daily.contestant } });
    if (!playerById(game, clue.daily.player)) Object.assign(clue, { stage: 'question', buzz: null });
    return ownTime(game, at);
  }
  if (clue.talk || clue.stage === 'writing') ownTime(game, at);
  if (game.settings.autoOpen && clue.asks && !clue.talk) openBuzzers(game, at);
}

// The countdown. clue.timer is { ends, total } while it runs; `timeUp` once it has run out. rooms.js calls timeUp at its end.

/** Starts it with `seconds`, or stops it with null. */
export function setTimer(game, seconds, at) {
  const clue = current(game, 'wager', 'question', 'open', 'sending', 'buzzed', 'writing');
  if (seconds !== null && !(Number.isInteger(seconds) && seconds > 0 && seconds <= 600)) throw problem('A countdown is 1 to 600 seconds.');
  clue.timer = seconds === null ? null : { ends: at + seconds * 1000, total: seconds * 1000 };
  clue.timeUp = false;
  delete clue.timeLeft;
}
/** The time that the board's maker gave this question, if any. */
function ownTime(game, at) {
  const { time } = source(game);
  if (time) setTimer(game, time, at);
}
/** Out of time: nobody can buzz or send any more. Someone who's answering is left to the host. */
export function timeUp(game) {
  const { clue } = game;
  if (!clue?.timer) return;
  if (clue.stage === 'open' || clue.stage === 'sending') closeBuzzers(game);
  else if (clue.stage === 'writing') clue.stage = 'locked';
  Object.assign(clue, { timer: null, timeUp: true });
}
/** Someone buzzed: the clock waits, and goes on where it was if they're wrong. */
function holdTimer(clue, at) {
  if (clue.timer) clue.timeLeft = { left: Math.max(3000, clue.timer.ends - at), total: clue.timer.total };
  clue.timer = null;
}
/** Opens the buzzers, or the sending in of answers on a question that takes those. */
export function openBuzzers(game, at) {
  const clue = current(game, 'question');
  if (clue.talk) throw problem('This question goes without buzzers.', 409);
  Object.assign(clue, { stage: clue.reply ? 'sending' : 'open', openAt: at, order: [] });
  if (clue.reply) clue.sentFrom ??= at;
  if (clue.after || clue.reply === 'pick') clue.openedOnce = true;
  clue.timeUp = false;
  if (clue.timeLeft) { clue.timer = { ends: at + clue.timeLeft.left, total: clue.timeLeft.total }; delete clue.timeLeft; } else if (!clue.timer) ownTime(game, at);
}
export function closeBuzzers(game) { Object.assign(current(game, 'open', 'sending'), { stage: 'question', openAt: null, timer: null }); }

// Questions where everyone sends in an answer. clue.sent is [{ n, contestant, player, text, files, order?, option?, num?, ms, share?, points?, along? }], first in first.

/** The host changes how this question is answered, as long as nobody has. */
export function setReply(game, kind) {
  const clue = current(game, 'question');
  if (!clue.asks || clue.daily || !Object.hasOwn(REPLIES, kind) || clue.sent?.length || clue.out.length) throw problem("That can't be changed any more.", 409);
  if (LISTS.includes(kind) && itemsOf(source(game)).length < 2) throw problem(`This question has nothing to ${kind === 'order' ? 'put in order' : 'pick from'}.`, 409);
  ask(game, kind);
}
/** Whether this player can send something in now. Once theirs has won points, that's it. */
export function canSend(game, player) {
  const { clue } = game;
  const id = contestantOf(game, player);
  return clue?.stage === 'sending' && id !== null && !isOut(game, id) && !clue.sent.some((x) => x.contestant === id && x.share > 0) && clue.sent.filter((x) => x.contestant === id).length < 20;
}
/** Sending again takes the place of what the host hasn't marked yet. */
export function sendIn(game, player, { text, files = [], order, option }, at) {
  if (!canSend(game, player)) throw problem("You can't send anything now.", 409);
  const { clue } = game;
  const sorted = clue.reply === 'order' ? cleanOrder(game, order) : undefined;
  const picks = clue.reply === 'pick';
  if (picks && !(Number.isInteger(option) && optionsOf(game)[option])) throw problem('Pick one of the options.');
  const num = NUMBERS.includes(clue.reply) ? readNumber(text) : undefined;
  if (num === null) throw problem('Send a number, in digits.');
  const said = sorted || picks ? '' : num !== undefined ? num.toLocaleString('en', { maximumFractionDigits: 6 }) : String(text ?? '').trim().slice(0, LIMITS.reply);
  if (files.length > (clue.reply === 'image' ? LIMITS.pictures : 0)) throw problem(clue.reply === 'image' ? `The most is ${LIMITS.pictures} pictures.` : 'This question takes only text.');
  if (!said && !files.length && !sorted && !picks) throw problem('Write or add something first.');
  const contestant = contestantOf(game, player);
  clue.sent = clue.sent.filter((x) => x.contestant !== contestant || x.share !== undefined);
  clue.sentCount = (clue.sentCount ?? 0) + 1;
  clue.sent.push({ n: clue.sentCount, contestant, player: player.id, text: said, files, ...(sorted && { order: sorted }), ...(picks && { option }), ...(num !== undefined && { num }), ms: Math.max(0, Math.round(at - clue.sentFrom)) });
}
/** Points for playing with a wager. The host may say that a wrong answer doesn't lose it. */
const kept = (game, points) => (game.clue.value === null && game.clue.kind === 'final' && wagerStep(game)?.safe ? Math.max(0, points) : points);
/** What the question that's up is worth to someone: its points, or in the final maybe their own wager. */
const stake = (game, id) => game.clue.value ?? game.final?.wagers[id] ?? 0;
/** The shares of that the host can give: the usual ones, and what the final's maker thought of. */
const shares = (game) => [...new Set([1, 0.5, 0, -0.5, -1, ...(game.clue.kind === 'final' ? paid(game) : [])])];
const paid = (game) => (source(game).pays ?? []).map((x) => x / 100);
/** `share` of the points: 1, 0.5 (second place, or half right), 0, -0.5 or -1. Marking again corrects it. */
export function markSent(game, n, share) {
  const clue = current(game, 'sending', 'question', 'answer');
  const entry = clue.sent?.find((x) => x.n === n);
  if (!entry || !shares(game).includes(share)) throw problem("That can't be marked.", 409);
  for (const id of [entry.contestant, ...(entry.along ?? [])]) if (entry.points && contestants(game).some((x) => x.id === id)) addScore(game, id, -entry.points);
  Object.assign(entry, { share, points: kept(game, Math.round(stake(game, entry.contestant) * share * (share ? factor(game, entry.player, share > 0 ? 'win' : 'lose') : 1))) || 0, along: broughtAlong(game, entry.contestant) });
  for (const id of [entry.contestant, ...entry.along]) if (contestants(game).some((x) => x.id === id)) addScore(game, id, entry.points);
  const best = clue.sent.find((x) => x.share === 1);
  if (best) game.turn = best.contestant;
  say(game, `${nameOf(game, entry.contestant)}: ${entry.points > 0 ? '+' : ''}${entry.points}`);
}

/** `presses` is [{ player, at }], first press first. The first one answers. */
export function award(game, presses, at) {
  const clue = current(game, 'open');
  const [first] = presses;
  Object.assign(clue, { stage: 'buzzed', buzz: { player: first.player, contestant: contestantOf(game, playerById(game, first.player)) } });
  clue.order = presses.map((p) => ({ player: p.player, ms: Math.max(0, Math.round(p.at - clue.openAt)) }));
  delete clue.last;
  delete clue.byHand;
  holdTimer(clue, at);
  setMedia(game, 'pause', at);
}
/** The host lets someone answer, or makes them, without the buzzers. */
export function callOn(game, id, at) {
  const clue = current(game, 'question', 'open');
  const player = playerById(game, id);
  if (!clue.asks || clue.daily || clue.reply || clue.talk || !player || contestantOf(game, player) === null) throw problem("They can't answer now.", 409);
  Object.assign(clue, { stage: 'buzzed', buzz: { player: id, contestant: contestantOf(game, player) }, order: [] });
  delete clue.last;
  delete clue.byHand;
  holdTimer(clue, at);
  setMedia(game, 'pause', at);
}

// After a buzz: picking an option or a spot. clue.pick is the option that's picked now, clue.tried the wrong ones before it, and
// clue.spots is [{ player, contestant, x, y, n, right? }], x and y from 0 to 1 on the slide and `n` the slide.

const answering = (game, player, after) => {
  const { clue } = game;
  if (clue?.stage !== 'buzzed' || clue.after !== after || clue.buzz.player !== player.id) throw problem('It isn’t your turn to answer.', 409);
  return clue;
};
/** Right or wrong at once, if the board knows. After an undo it's up to the host. */
export function pickOption(game, player, n, at) {
  const clue = answering(game, player, 'choice');
  const options = optionsOf(game);
  if (!Number.isInteger(n) || !options[n] || clue.tried?.includes(n)) throw problem('Pick one of the options.');
  clue.pick = n;
  if (!clue.byHand && options.some((x) => x.right)) judge(game, options[n].right === true, at);
}
/** They can move it until the host has judged. */
export function pointAt(game, player, x, y) {
  const clue = answering(game, player, 'spot');
  if (clue.side !== 'question' || ![x, y].every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) throw problem('Click somewhere on the slide.');
  clue.spots = [...(clue.spots ?? []).filter((s) => s.player !== player.id || s.right !== undefined), { player: player.id, contestant: clue.buzz.contestant, x, y, n: clue.n ?? 0 }];
}

const addScore = (game, id, points) => {
  game.scores[id] = (game.scores[id] ?? 0) + points;
  const { got } = entry(game);
  got[id] = (got[id] ?? 0) + points;
};
/** What's kept about the question that's up, for the results: game.log is [{ seq, name, value, got: { contestant: points } }]. Seq 0 is all that happened between questions. */
function entry(game) {
  const { clue } = game;
  const seq = clue?.seq ?? 0;
  let it = (game.log ??= []).find((x) => x.seq === seq);
  if (!it) game.log.push(it = { seq, name: seq ? clueName(game) : '', value: clue?.value ?? null, got: {} });
  return it;
}
/** What someone's gimmicks do to points they win ('win') or lose ('lose') on this question. */
function factor(game, player, way) {
  const mine = (game.hands?.[player] ?? []).flatMap(({ card }) => cardOf(game, card)?.does.filter((x) => x.always) ?? []);
  const used = (game.clue.boosts ?? []).filter((x) => x.player === player);
  return [...mine, ...used].filter((x) => x.type === way).reduce((all, x) => all * x.n, 1);
}

/** Whoever was brought along shares the points. */
const broughtAlong = (game, contestant) => [...new Set((game.clue.boosts ?? []).filter((x) => x.type === 'join' && x.contestant === contestant).map((x) => x.target))].filter((id) => id !== contestant && contestants(game).some((x) => x.id === id));

/** Right: they score and choose next. Wrong: they lose the points, and the others get another go. */
export function judge(game, right, at) {
  const clue = current(game, 'buzzed');
  const { contestant, player } = clue.buzz;
  const worth = stake(game, contestant);
  // A wager is lost whatever the setting says: that's what wagering is
  const points = right ? Math.round(worth * factor(game, player, 'win')) : game.settings.penalty || clue.value === null || clue.daily ? kept(game, 0 - Math.round(worth * factor(game, player, 'lose'))) : 0;
  const along = broughtAlong(game, contestant);
  for (const id of [contestant, ...along]) addScore(game, id, points);
  clue.last = { buzz: clue.buzz, order: clue.order, out: [...clue.out], turn: game.turn, n: clue.n, step: clue.step, pick: clue.pick };
  clue.result = { player, contestant, right, points, along };
  Object.assign(clue, { buzz: null, timer: null });
  for (const s of clue.spots ?? []) if (s.player === player && s.right === undefined) s.right = right;
  if (right) {
    game.turn = contestant;
    return reveal(game, at);
  }
  if (clue.pick !== undefined) { clue.tried = [...(clue.tried ?? []), clue.pick]; delete clue.pick; }
  // A Daily Double is theirs alone
  clue.out = [...new Set([...clue.out, contestant, ...along, ...(clue.daily ? contestants(game).map((x) => x.id) : [])])];
  clue.stage = 'question';
  if (contestants(game).every((x) => isOut(game, x.id))) return;
  setMedia(game, 'play', at);
  openBuzzers(game, at);
}
/** Takes the last right or wrong back, as long as nobody has buzzed since. They're answering again, and the host judges. */
export function undo(game, at) {
  const clue = current(game, 'question', 'open', 'answer');
  const { last, result } = clue;
  if (!last || !result || !playerById(game, last.buzz.player)) throw problem('There’s nothing to take back.', 409);
  const back = [result.contestant, ...result.along];
  for (const id of back) if (contestants(game).some((x) => x.id === id)) addScore(game, id, -result.points);
  game.turn = contestants(game).some((x) => x.id === last.turn) ? last.turn : null;
  if (clue.side === 'answer') { clue.side = 'question'; turnTo(game, last.n, at); clue.step = last.step; }
  if (last.pick !== undefined && !result.right) clue.tried = clue.tried.filter((x) => x !== last.pick);
  Object.assign(clue, { stage: 'buzzed', buzz: last.buzz, order: last.order, out: clue.daily ? last.out : clue.out.filter((id) => last.out.includes(id) || !back.includes(id)), openAt: null, timer: null, result: null, pick: last.pick, byHand: true });
  const spot = clue.spots?.findLast((s) => s.player === result.player);
  if (spot) delete spot.right;
  delete clue.last;
  setMedia(game, 'pause', at);
}
export function reveal(game, at) {
  const clue = current(game, 'question', 'open', 'sending', 'buzzed', 'locked');
  // Nothing on the answer slide: the question stays up, instead of an empty slide
  const bare = slides(game, 'answer').every(isEmptySlide);
  Object.assign(clue, { stage: 'answer', buzz: null, openAt: null, timer: null, timeUp: false });
  if (!bare) { clue.side = 'answer'; turnTo(game, 0, at); }
  if (clue.sent?.length && !clue.sent.some((x) => x.share !== undefined)) {
    if (clue.reply === 'pick') markPicks(game);
    else if (NUMBERS.includes(clue.reply) && targetOf(game) !== null) markNumbers(game);
  }
}
/** Back to the board. `played: false` puts the clue back, for one picked by mistake. */
export function close(game, played = true) {
  const clue = current(game);
  if (played && !clue.kind) game.used.push(key(clue.c, clue.r));
  if (!played) game.log = game.log?.filter((x) => x.seq !== clue.seq || Object.values(x.got).some(Boolean));
  leaveFinal(game);
  Object.assign(game, { phase: 'board', clue: null });
}
export function restore(game, c, r) {
  if (game.phase === 'clue') throw problem('Go back to the board first.', 409);
  game.used = game.used.filter((k) => k !== key(c, r));
}
/** Points by hand during a question: any number of `points`, or a `share` of what it's worth, for second place or a half right answer. */
export function give(game, id, { share, points = null }) {
  const clue = current(game);
  if (!contestants(game).some((x) => x.id === id) || (points === null ? !clue.asks || !shares(game).includes(share) : !Number.isInteger(points) || Math.abs(points) > 1_000_000)) throw problem("Those points can't be given.");
  points ??= kept(game, Math.round(stake(game, id) * share));
  addScore(game, id, points);
  clue.given = true;
  say(game, `${nameOf(game, id)} ${points < 0 ? 'loses' : 'gets'} ${Math.abs(points)}`);
}

// The final: its steps from first to last. game.final is { part, wagers, answers, marks }: `part` is the step it's at, the wagers
// last until the next step that asks for them, and the answers and marks are those of the question that's up, or was last.

export function startFinal(game) {
  onBoard(game);
  const steps = stepsToPlay(game.board.final);
  if (!steps.length) throw problem('This board has no final question.', 409);
  if (game.final && !steps[game.final.part]) throw problem('The final question has been played.', 409);
  game.final ??= { part: 0, wagers: {}, answers: {}, marks: {} };
  putPart(game);
}
function putPart(game) {
  const { part } = game.final;
  const step = stepsToPlay(game.board.final)[part];
  if (step.type === 'question') Object.assign(game.final, { answers: {}, marks: {} });
  put(game, { kind: 'final', type: step.type, part, ...(step.type === 'wager' && { stage: 'wager' }), ...(step.type === 'question' && step.worth === 'points' && { value: step.value }) });
  if (step.type !== 'question') return;
  // Written answers and orders come in as they're made, until the host says stop. The rest goes as it does on the board
  const sorts = step.reply === 'order' && itemsOf(step).length > 1;
  if (sorts) { game.clue.reply = 'order'; mix(game); } else if (!['write', 'order'].includes(step.reply)) ask(game, step.reply);
}
/** On to the final's next step. */
export function onward(game) {
  const clue = current(game);
  if (clue.kind !== 'final' || ['loading', 'buzzed'].includes(clue.stage)) throw problem("That can't be done right now.", 409);
  if (!stepsToPlay(game.board.final)[clue.part + 1]) throw problem('That was the last part.', 409);
  game.final.part = clue.part + 1;
  if (stepsToPlay(game.board.final)[game.final.part].type === 'wager') Object.assign(game.final, { wagers: {}, barred: [] });
  putPart(game);
}
/** Going to the board or the scores: a step that has been played isn't played again, and one without points is. */
function leaveFinal(game) {
  const { clue, final } = game;
  if (clue?.kind !== 'final') return;
  const played = clue.stage === 'answer' || clue.given || clue.result || Object.keys(final.marks).length > 0 || clue.sent?.some((x) => x.share !== undefined);
  if (played) final.part = clue.part + 1;
  else if (clue.part === 0) game.final = null;
}
const wagerStep = ({ board, clue, final }) => stepsToPlay(board.final).slice(0, (clue?.part ?? final?.part ?? 0) + 1).findLast((x) => x.type === 'wager');
function mostWager(game, id) {
  const { cap, limit } = wagerStep(game) ?? { cap: 0, limit: 'cap' };
  const has = Math.max(0, game.scores[id] ?? 0);
  if (limit === 'none') return 0;
  if (limit === 'any') return BOARD.cap;
  return limit === 'have' ? has : limit === 'more' ? Math.max(cap, has) : cap;
}
const leastWager = (game, id) => Math.min(wagerStep(game)?.least ?? 0, mostWager(game, id));
const finalist = (game, player) => { const id = contestantOf(game, player); if (id === null || game.clue?.kind !== 'final') throw problem("There's no final question right now.", 409); return id; };
export function wager(game, player, n) {
  const id = finalist(game, player);
  current(game, 'wager');
  const { limit, fixed } = wagerStep(game);
  if (limit === 'none' || game.final.barred?.includes(id)) throw problem('The host decides your wager.', 409);
  if (fixed && game.final.wagers[id] !== undefined) throw problem('Your wager is in, and can’t be changed.', 409);
  if (!Number.isInteger(n) || n < leastWager(game, id) || n > mostWager(game, id)) throw problem(`Wager a whole number from ${leastWager(game, id)} to ${mostWager(game, id)}.`);
  game.final.wagers[id] = n;
}
// What the host can change while the final is on. The rules go in the game's own copy of the board.

/** `changes` to the wager step that's up: any of least, cap, limit, fixed and safe. Wagers that no longer fit are moved to the nearest that does. */
export function wagerRules(game, changes) {
  if (current(game, 'wager').daily) throw problem("That can't be done right now.", 409);
  const step = wagerStep(game);
  const { fixed, safe, ...rest } = cleanWager({ ...step, ...changes });
  Object.assign(step, rest, { fixed, safe });
  if (step.limit !== 'none') for (const [id, n] of Object.entries(game.final.wagers)) game.final.wagers[id] = Math.min(mostWager(game, id), Math.max(leastWager(game, id), n));
  say(game, 'The host changed the wager rules');
}
/** The host sets someone's wager, or everyone's without an `id`, whatever the limits. `n` null takes it away. If they've been marked, their points follow. */
export function setWager(game, id, n) {
  const clue = current(game);
  if (clue.kind !== 'final' || clue.type === 'slides' || clue.value != null || ['loading', 'buzzed'].includes(clue.stage)) throw problem("That can't be done right now.", 409);
  if (n !== null && !(Number.isInteger(n) && n >= 0 && n <= BOARD.cap)) throw problem(`Wager a whole number from 0 to ${BOARD.cap}.`);
  const ids = contestants(game).map((x) => x.id).filter((x) => id === null || x === id);
  if (!ids.length) throw problem("They aren't in this game.");
  if (clue.result && ids.some((x) => x === clue.result.contestant)) throw problem('They’ve been marked already. Take that back first, or change their score.', 409);
  for (const x of ids) {
    if (n === null) delete game.final.wagers[x]; else game.final.wagers[x] = n;
    if (game.final.marks[x]) mark(game, x, game.final.marks[x].share);
    for (const y of clue.sent ?? []) if (y.contestant === x && y.share !== undefined) markSent(game, y.n, y.share);
  }
}
/** Someone who's barred can't wager themselves. They still answer, for whatever the host gives them. */
export function barWager(game, id, barred) {
  if (current(game, 'wager').daily || !contestants(game).some((x) => x.id === id)) throw problem("That can't be done right now.", 409);
  game.final.barred = [...(game.final.barred ?? []).filter((x) => x !== id), ...(barred ? [id] : [])];
  if (barred) delete game.final.wagers[id];
}
/** What the final question that's up is played for: `points`, or null for everyone's own wager. */
export function setWorth(game, points) {
  const clue = current(game, 'question', 'open', 'sending', 'writing', 'locked');
  if (clue.kind !== 'final' || clue.type !== 'question') throw problem("That can't be done right now.", 409);
  if (clue.result || clue.given || Object.keys(game.final.marks).length || clue.sent?.some((x) => x.share !== undefined)) throw problem('Someone has points for this one already.', 409);
  if (points !== null && !(Number.isInteger(points) && points >= 0 && points <= BOARD.value)) throw problem(`Points are whole numbers from 0 to ${BOARD.value}.`);
  clue.value = points;
  say(game, points === null ? 'This one is for your wagers' : `This one is for ${points} points`);
}
export function write(game, player, text) {
  const id = finalist(game, player);
  current(game, 'writing');
  game.final.answers[id] = game.clue.mixed ? cleanOrder(game, text) : String(text ?? '').slice(0, LIMITS.answer);
}
export function lockFinal(game, locked) {
  const clue = current(game, 'writing', 'locked');
  if (clue.kind !== 'final' || (!locked && Object.keys(game.final.marks).length)) throw problem("That can't be done right now.", 409);
  Object.assign(clue, { stage: locked ? 'locked' : 'writing', timer: null, timeUp: false });
}
/** `share` of what it's worth to them: 1 right, 0.5 half, 0 nothing, -0.5 loses half, -1 wrong. Marking again corrects it. */
export function mark(game, id, share) {
  current(game, 'locked', 'answer');
  if (game.clue.kind !== 'final' || game.clue.asks || !shares(game).includes(share) || !contestants(game).some((x) => x.id === id)) throw problem("That can't be done right now.", 409);
  const points = kept(game, Math.round(stake(game, id) * share)) || 0;
  addScore(game, id, points - (game.final.marks[id]?.points ?? 0));
  game.final.marks[id] = { share, points };
}

const PLACES = [1, 0.5, 0];
/** What each contestant has sent, their last if it's more: [{ id, n?, order? }] */
function sentLast(game) {
  if (!game.clue.asks) return contestants(game).filter(({ id }) => game.final.answers[id]?.length).map(({ id }) => ({ id, order: game.final.answers[id] }));
  return contestants(game).flatMap(({ id }) => { const x = game.clue.sent?.findLast((y) => y.contestant === id); return x ? [{ id, n: x.n, order: x.order }] : []; });
}
/**
 * Marks by place, 0 for first. In the final its maker says what each place gets, and the last of those goes for the rest too.
 * On the board: first gets full points and second half. Whoever has no place comes after those who do.
 */
function giveOut(game, placed, places = PLACES) {
  const pays = game.clue.kind === 'final' ? paid(game) : places;
  const share = (id) => pays[placed.get(id) ?? placed.size] ?? pays.at(-1);
  if (!game.clue.asks) for (const { id } of contestants(game)) mark(game, id, share(id));
  else {
    for (const { id, n } of sentLast(game)) markSent(game, n, game.clue.kind ? share(id) : placed.has(id) ? share(id) : 0);
    game.turn = [...placed].sort((a, b) => a[1] - b[1])[0][0];
  }
}
const MARKABLE = ['sending', 'question', 'locked', 'answer'];
/** By how close everyone's order is to the right one. A tie shares the better place. */
export function markByCloseness(game) {
  const clue = current(game, ...MARKABLE);
  if (!clue.mixed || source(game).judged) throw problem("That can't be done right now.", 409);
  const right = rightOrder(game);
  const close = sentLast(game).map((x) => ({ ...x, ...compareOrder(x.order, right) }));
  if (!close.length) throw problem('Nobody has sent an order yet.', 409);
  const beats = (a, b) => a.off < b.off || (a.off === b.off && a.hits > b.hits);
  close.sort((a, b) => (beats(a, b) ? -1 : beats(b, a) ? 1 : (a.n ?? 0) - (b.n ?? 0)));
  giveOut(game, new Map(close.map((x) => [x.id, close.filter((y) => beats(y, x)).length])));
  say(game, 'Marked by who came closest');
}
/** Everyone's pick, once the right one is known. A wrong pick costs nothing, except a wager. */
function markPicks(game) {
  const options = optionsOf(game);
  const right = (n) => (game.clue.rightIs === undefined ? options[n].right === true : n === game.clue.rightIs);
  if (!options.some((_, n) => right(n))) return;
  const all = sentLast(game).map(({ n }) => game.clue.sent.find((x) => x.n === n));
  for (const x of all) markSent(game, x.n, right(x.option) ? 1 : game.clue.value === null ? -1 : 0);
  say(game, `${all.filter((x) => right(x.option)).length} of ${all.length} got it`);
}
/** For options without a right one ticked: the host says which it is, before or after showing the answer. */
export function rightOption(game, n) {
  const clue = current(game, 'question', 'sending', 'answer');
  if (clue.reply !== 'pick' || !optionsOf(game)[n]) throw problem("That can't be done right now.", 409);
  clue.rightIs = n;
  if (clue.stage === 'answer' && clue.sent.length) markPicks(game);
}
const targetOf = (game) => game.clue.target ?? source(game).target ?? null;
/**
 * By how close everyone's number is. On a board only the closest scores, and in the final its maker says what each place gets.
 * With 'under' whoever went over has no place, even if that's everyone. `target` is for when the board doesn't have the number.
 */
export function markNumbers(game, target = null) {
  const clue = current(game, 'question', 'sending', 'answer');
  if (!NUMBERS.includes(clue.reply)) throw problem("That can't be done right now.", 409);
  if (target !== null && !Number.isFinite(target)) throw problem('That isn’t a number.');
  if (target !== null) clue.target = target;
  const right = targetOf(game);
  if (right === null) throw problem('What’s the right number?', 409);
  const all = sentLast(game).map((x) => ({ ...x, num: clue.sent.find((y) => y.n === x.n).num }));
  if (!all.length) throw problem('Nobody has sent a number yet.', 409);
  const off = (x) => Math.abs(x.num - right);
  const near = all.filter((x) => clue.reply === 'near' || x.num <= right);
  if (!near.length) {
    for (const x of all) markSent(game, x.n, clue.kind === 'final' ? paid(game).at(-1) : 0);
    return say(game, 'Everyone went over');
  }
  near.sort((a, b) => off(a) - off(b) || a.n - b.n);
  const placed = new Map(near.map((x) => [x.id, near.filter((y) => off(y) < off(x)).length]));
  giveOut(game, placed, [1, 0]);
  say(game, `Closest: ${near.filter((x) => placed.get(x.id) === 0).map((x) => nameOf(game, x.id)).join(' & ')}`);
}
/** The host says who did best: `ids` from first place on. */
export function markPlaces(game, ids) {
  const clue = current(game, ...MARKABLE);
  if (clue.asks ? !clue.sent?.length : clue.type !== 'question' || !['locked', 'answer'].includes(clue.stage)) throw problem("That can't be done right now.", 409);
  const sent = new Set(sentLast(game).map((x) => x.id));
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length || !ids.every((id) => sent.has(id))) throw problem('Pick who comes first.');
  giveOut(game, new Map(ids.map((id, place) => [id, place])));
  say(game, `${nameOf(game, ids[0])} comes first${ids[1] ? `, ${nameOf(game, ids[1])} second` : ''}`);
}

// Gimmicks: game.hands is player → [{ card, left }], `left` null for a card that never runs out

const cardOf = (game, id) => game.board.cards?.find((x) => x.id === id);
const hand = (game, player) => (game.hands ??= {})[player.id] ??= [];
const handOut = (game, player, card) => { hand(game, player).push({ card: card.id, left: card.uses || null }); };
function deal(game, player, random = Math.random) {
  const cards = game.board.cards ?? [];
  for (const card of cards.filter((x) => x.deal === 'all')) handOut(game, player, card);
  for (const kind of ['class', 'item']) {
    const pool = cards.filter((x) => x.deal === 'random' && x.kind === kind);
    if (pool.length) handOut(game, player, pool[Math.floor(random() * pool.length)]);
  }
}
/** One of each kind, for keeps once the game has started. */
export function chooseCard(game, player, id) {
  const card = cardOf(game, id);
  if (card?.deal !== 'choose') throw problem("That can't be chosen.");
  const same = (x) => { const other = cardOf(game, x.card); return other?.deal === 'choose' && other.kind === card.kind; };
  if (game.phase !== 'lobby' && hand(game, player).some(same)) throw problem('You have chosen already.', 409);
  game.hands[player.id] = hand(game, player).filter((x) => !same(x));
  handOut(game, player, card);
}
/** The host adds a card or one more use, or takes it away. */
export function giveCard(game, id, cardId, add) {
  const [player, card] = [playerById(game, id), cardOf(game, cardId)];
  if (!player || !card) throw problem("That can't be given.");
  const had = hand(game, player).find((x) => x.card === cardId);
  if (!add) game.hands[id] = hand(game, player).filter((x) => x !== had);
  else if (!had) handOut(game, player, card);
  else if (had.left !== null) had.left += 1;
  say(game, add ? `${player.name} gets ${card.name}` : `${player.name} loses ${card.name}`);
}
export function useCard(game, player, cardId, targetId = null) {
  const [card, held] = [cardOf(game, cardId), hand(game, player).find((x) => x.card === cardId)];
  if (!card || !held || held.left === 0 || !isUsable(card)) throw problem("You can't use that.", 409);
  if (!['board', 'clue'].includes(game.phase)) throw problem('Wait for the game to start.', 409);
  const { clue } = game;
  if (needsClue(card) && (!clue?.asks || clue.stage === 'answer')) throw problem('Use that while a question is up.', 409);
  const me = contestantOf(game, player);
  if (me === null) throw problem('Join a team first.', 409);
  const target = targetId === null ? null : playerById(game, targetId);
  if (needsTarget(card) && (!target || contestantOf(game, target) === null || contestantOf(game, target) === me)) throw problem('Pick someone else for that.');
  const them = needsTarget(card) ? contestantOf(game, target) : null;
  for (const { type, n } of card.does.filter((x) => !x.always)) {
    if (type === 'points') addScore(game, me, n);
    else if (type === 'take') { addScore(game, them, -n); addScore(game, me, n); }
    else if (type === 'block') { if (clue.buzz?.contestant !== them) clue.blocked = [...new Set([...(clue.blocked ?? []), them])]; }
    else if (type === 'again') { clue.out = clue.out.filter((x) => x !== me); clue.blocked = (clue.blocked ?? []).filter((x) => x !== me); }
    else if (EFFECTS[type].clue) clue.boosts = [...(clue.boosts ?? []), { type, n, player: player.id, contestant: me, target: them }];
  }
  if (held.left !== null) held.left -= 1;
  say(game, `${player.name} uses ${card.name}${them === null ? '' : ` on ${target.name}`}`, 'card');
}
export const flip = (game, random = Math.random) => say(game, random() < 0.5 ? 'Heads' : 'Tails', 'roll');
/** A whole number from `from` to `to`, both included. */
export function roll(game, from, to, random = Math.random) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to <= from || to > 1_000_000) throw problem('Roll up to a whole number from 1 to 1000000.');
  say(game, `${from + Math.floor(random() * (to - from + 1))} (${from} to ${to})`, 'roll');
}
export function drawPlayer(game, random = Math.random) {
  if (!game.players.length) throw problem('Nobody is here yet.');
  say(game, game.players[Math.floor(random() * game.players.length)].name, 'roll');
}

export function setScore(game, id, score) {
  if (!contestants(game).some((x) => x.id === id)) throw problem("They aren't in this game.");
  if (!Number.isInteger(score) || Math.abs(score) > 10_000_000) throw problem('A score is a whole number.');
  addScore(game, id, score - (game.scores[id] ?? 0));
}
export function setTurn(game, id) {
  if (id !== null && !contestants(game).some((x) => x.id === id)) throw problem("They aren't in this game.");
  game.turn = id;
}

const place = (media, at) => (media.playing ? media.pos + Math.max(0, at - media.at) / 1000 : media.pos);
/** What's playing is a position and the moment it was there, so every page can work out where to be. */
export function setMedia(game, action, at, pos) {
  const { media } = game.clue ?? {};
  if (!media) return;
  const now = place(media, at);
  if (action === 'play') Object.assign(media, media.playing ? {} : { playing: true, at });
  else if (action === 'pause') Object.assign(media, { playing: false, pos: now, at });
  else if (action === 'restart') Object.assign(media, { playing: true, pos: media.from ? Math.max(0, ...Object.values(media.from)) : slideOf(game).media.start ?? 0, at });
  else if (action === 'skip') Object.assign(media, { pos: Math.max(0, now + (Number.isFinite(pos) ? pos : 0)), at });
  else throw problem('Unknown action.');
}

/** A slide as it's shown now: without the host's notes and the parts still to come. While it loads, players don't get its words. */
function shown(game, wordless) {
  const slide = slideOf(game);
  if (slide.layout !== 'free') return wordless ? { ...slide, text: '' } : slide;
  const { notes, ...rest } = atStep(slide, game.clue.step ?? 0);
  return wordless ? { ...rest, objs: rest.objs.filter((o) => o.media) } : rest;
}
/**
 * What one person may see. Only the host gets answers and names of clues that aren't open. While a clue loads, the others get
 * its picture or video to load, but not its words.
 */
/** Wagers and written answers belong to whoever made them, until the host marks them. */
function finalView(game, host, me) {
  const { wagers, answers, marks, barred = [] } = game.final;
  const { limit, fixed = false, safe = false } = wagerStep(game) ?? {};
  return {
    fixed, safe, open: limit !== 'none' && !barred.includes(me), barred: host ? barred : [],
    wagered: Object.keys(wagers), answered: Object.keys(answers).filter((id) => Array.isArray(answers[id]) || answers[id].trim()), least: me === null ? 0 : leastWager(game, me), most: me === null ? 0 : mostWager(game, me),
    sheets: Object.fromEntries(contestants(game).filter((x) => host || x.id === me || marks[x.id]).map(({ id }) => [id, { wager: wagers[id] ?? null, ...(Array.isArray(answers[id]) ? { answer: '', order: answers[id] } : { answer: answers[id] ?? '' }), ...marks[id] }])),
  };
}
/** The answer in words, for the host. An advanced slide often repeats the question, so only what's new on it counts. */
function crib(game) {
  const lines = (side) => slides(game, side).flatMap((x) => slideWords(x).split('\n').map((t) => ({ t, same: t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), free: x.layout === 'free' })));
  const asked = new Set(lines('question').map((x) => x.same));
  return lines('answer').filter((x) => x.t.trim() && !(x.free && asked.has(x.same))).map((x) => x.t).join('\n');
}
/** What was sent in: each to whoever sent it (or their team) and the host, and to everyone once it's marked or the answer is out. */
function sentView(clue, host, me) {
  if (!clue?.sent) return {};
  const open = host || clue.stage === 'answer';
  return { sent: clue.sent.filter((x) => open || x.contestant === me || x.share !== undefined), sentBy: [...new Set(clue.sent.map((x) => x.contestant))] };
}
/** The things to sort. Players get them when they can start: once it's opened, or in the final once its last slide is up. */
function orderView(game, host) {
  const { clue } = game;
  if (!clue?.mixed) return {};
  const items = itemsOf(source(game));
  const started = !clue.asks
    ? ['locked', 'answer'].includes(clue.stage) || (clue.stage === 'writing' && ((clue.n ?? 0) >= slides(game, 'question').length - 1 || Object.keys(game.final.answers).length > 0))
    : clue.sentFrom !== undefined;
  return { mixed: undefined, items: host || started ? clue.mixed.map((i, id) => ({ id, ...items[i] })) : null, ...((host || clue.stage === 'answer') && !source(game).judged && { right: rightOrder(game) }) };
}
/** The options, once everything on the question's slides is in, or the buzzers have been open. Which one is right comes out with the answer. */
function choiceView(game, host) {
  const { clue } = game;
  if (!hasOptions(clue)) return {};
  const seen = clue.stage !== 'loading' && (clue.stage !== 'question' || clue.openedOnce || nextIs(game) === null);
  const tell = host || clue.stage === 'answer';
  const isRight = (x, id) => (clue.rightIs === undefined ? x.right === true : id === clue.rightIs);
  return { rightIs: undefined, options: host || seen ? optionsOf(game).map((x, id) => ({ id, name: x.name, file: x.file, ...(tell && isRight(x, id) && { right: true }) })) : null };
}
/** How the question that's up is called in lists. */
function clueName(game) {
  const { clue, board } = game;
  if (!clue.kind) return `${grid(game)[clue.c].name || `Category ${clue.c + 1}`} for ${grid(game)[clue.c].clues[clue.r].value}${clue.daily ? ', Daily Double' : ''}`;
  return clue.kind === 'final' ? (clue.type === 'question' && source(game).name) || board.final.name || 'Final question' : '';
}
/** What's kept after a game: who had how much, and what each question gave them. Without anything that says who someone is, apart from the name they chose. */
export function results(game) {
  const list = contestants(game).map((x) => ({ id: x.id, name: x.name, score: game.scores[x.id] ?? 0, ...(game.settings.teams && { members: game.players.filter((p) => p.team === x.id).map((p) => p.name) }) })).sort((a, b) => b.score - a.score);
  const got = (x) => Object.fromEntries(Object.entries(x.got).filter(([id, n]) => n && list.some((y) => y.id === id)));
  return { title: game.board.title, teams: game.settings.teams, list, questions: (game.log ?? []).filter((x) => x.seq || Object.keys(got(x)).length).map((x) => ({ name: x.name, got: got(x) })) };
}
export function view(game, { host = false, you = null, online = () => true } = {}) {
  const { clue, board } = game;
  const player = you && playerById(game, you);
  const hands = game.hands ?? {};
  const waiting = clue?.stage === 'wager';
  return {
    code: game.code, trial: game.trial, title: game.board.title, phase: game.phase, settings: game.settings, host, you, turn: game.turn, scores: game.scores,
    players: game.players.map((p) => ({ id: p.id, name: p.name, face: p.face ?? null, color: p.color, team: p.team, online: online(p),
      badges: (hands[p.id] ?? []).map((x) => cardOf(game, x.card)).filter((x) => x?.kind === 'class').map((x) => x.name), ...(host && { hand: hands[p.id] ?? [] }) })),
    teams: game.settings.teams ? game.teams : [],
    board: game.phase === 'lobby' && !host ? null : grid(game).map((category, c) => ({
      name: category.name, file: category.file, color: category.color ?? c,
      clues: category.clues.map((x, r) => ({ value: x.value, used: game.used.includes(key(c, r)), empty: !isPlayable(x) })),
    })),
    round: game.round, rounds: board.rounds.map((_, n) => roundName(board, n)), news: game.news ?? null,
    cards: board.cards ?? [], hand: player ? hands[you] ?? [] : [],
    has: { intro: Boolean(board.intro), final: stepsToPlay(board.final).length > (game.final?.part ?? 0), begun: (game.final?.part ?? 0) > 0 },
    final: game.final && board.final ? finalView(game, host, player ? contestantOf(game, player) : null) : null,
    clue: clue && {
      ...clue, last: undefined, category: clue.kind ? { cover: board.title, intro: 'Before we start', final: (clue.type === 'question' && source(game).name) || board.final?.name || 'Final question' }[clue.kind] : grid(game)[clue.c].name, categoryFile: clue.kind ? undefined : grid(game)[clue.c].file, timeLeft: undefined, target: (host || clue.stage === 'answer') && NUMBERS.includes(clue.reply) ? targetOf(game) ?? undefined : undefined, ...(clue.daily && { daily: { ...clue.daily, most: waiting && clue.daily.contestant !== null ? mostDaily(game, clue.daily.contestant) : null } }), ...sentView(clue, host, player ? contestantOf(game, player) : null), ...orderView(game, host), ...choiceView(game, host),
      slide: waiting ? null : shown(game, clue.stage === 'loading' && !host),
      // Pictures of the question's later slides, so they're there at once. Their names give nothing away
      hue: clue.kind ? undefined : grid(game)[clue.c].color ?? clue.c,
      preload: clue.side === 'question' && !waiting ? questionMedia(game).filter((m) => m.kind === 'image').map((m) => m.file) : [],
      ...(host && { canUndo: Boolean(clue.last && ['question', 'open', 'answer'].includes(clue.stage)), canList: !waiting && itemsOf(source(game)).length > 1, judged: Boolean(source(game).judged), time: source(game).time, wager: waiting ? wagerStep(game) : undefined, parts: clue.kind === 'final' ? stepsToPlay(board.final).length : undefined, nextPart: clue.kind === 'final' ? stepsToPlay(board.final)[clue.part + 1]?.type : undefined, pays: clue.kind === 'final' ? paid(game) : undefined, answers: waiting ? [] : slides(game, 'answer'), crib: waiting ? '' : crib(game), notes: waiting ? '' : slideOf(game).notes ?? '', next: waiting ? null : nextIs(game), coming: waiting ? null : coming(game), n: clue.n ?? 0, count: waiting ? 0 : slides(game).length }),
    },
  };
}
