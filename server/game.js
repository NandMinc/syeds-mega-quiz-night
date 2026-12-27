// The rules of a game, as plain functions on one plain object: no sockets, no timers, no clock (rooms.js has those).
// Whoever answers and scores is a "contestant": a team when teams are on, or else a player.
import { isPlayable, mediaOf, slidesOf } from '../shared/board.js';
import { problem } from './problem.js';

export const LIMITS = { players: 40, teams: 8, name: 20 };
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
  };
}

const grid = (game) => game.board.rounds[game.round].categories;
const key = (c, r) => `${c}-${r}`;
export const playerById = (game, id) => game.players.find((p) => p.id === id);
export const contestantOf = (game, player) => (game.settings.teams ? player.team : player.id);
const contestants = (game) => (game.settings.teams ? game.teams : game.players);
/** May this player buzz, going by who they are and who has had a go? */
export const canBuzz = (game, player) => Boolean(game.clue) && contestantOf(game, player) !== null && !game.clue.out.includes(contestantOf(game, player));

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
  return player;
}
export function removePlayer(game, id) {
  game.players = game.players.filter((p) => p.id !== id);
  delete game.scores[id];
  if (game.turn === id) game.turn = null;
  if (game.clue?.buzz?.player === id) Object.assign(game.clue, { buzz: null, stage: 'question' });
}
export const rename = (game, player, name) => { player.name = freeName(game.players, cleanName(name), player); };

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
}
export function finish(game) { Object.assign(game, { phase: 'over', clue: null }); }
export function resume(game) {
  if (game.phase !== 'over') throw problem("The game isn't over.", 409);
  game.phase = 'board';
}

/** Puts a clue up. It stays hidden ('loading') until `show`, so that everyone's pictures and videos can load first. */
export function pick(game, c, r) {
  if (game.phase !== 'board') throw problem('Go back to the board first.', 409);
  const clue = grid(game)[c]?.clues[r];
  if (!clue) throw problem("That clue doesn't exist.");
  if (game.used.includes(key(c, r))) throw problem('That one has been played.', 409);
  if (!isPlayable(clue)) throw problem('That clue has no question.', 409);
  game.phase = 'clue';
  game.clue = { seq: ++game.seq, c, r, value: clue.value, stage: 'loading', side: 'question', n: 0, step: 0, showAt: null, openAt: null, out: [], buzz: null, order: [], result: null, media: null };
}
const current = (game, ...stages) => {
  if (!game.clue) throw problem('No clue is open.', 409);
  if (stages.length && !stages.includes(game.clue.stage)) throw problem("That can't be done right now.", 409);
  return game.clue;
};
const slides = (game, side = game.clue.side) => slidesOf(grid(game)[game.clue.c].clues[game.clue.r], side);
/** The slide that's up. Games saved before a side could have several slides have no `n` or `step`. */
export const slideOf = (game) => slides(game)[game.clue.n ?? 0];
export const questionMedia = (game) => slides(game, 'question').flatMap(mediaOf);
const plays = (media) => ['audio', 'video', 'youtube'].includes(media?.kind);
/** What starts by itself. On an advanced slide everything shares one clock, and `from` says where on it each step came in. */
function playFrom(slide, at) {
  if (slide.layout === 'free') return playsAt(slide, 0) ? { playing: true, pos: 0, at, from: {} } : null;
  return plays(slide.media) ? { playing: true, pos: slide.media.start ?? 0, at } : null;
}
const playsAt = (slide, step) => slide.objs.some((o) => o.step === step && plays(o.media));
/** The next click's parts of the slide that's up, or undefined. */
const nextStep = (game) => {
  const slide = slideOf(game);
  if (slide.layout !== 'free') return undefined;
  return slide.objs.map((o) => o.step).filter((step) => step > (game.clue.step ?? 0)).sort((a, b) => a - b)[0];
};
/** What the host's next click does: 'part', 'slide' or null. */
const nextIs = (game) => (nextStep(game) !== undefined ? 'part' : (game.clue.n ?? 0) + 1 < slides(game).length ? 'slide' : null);

function turnTo(game, n, at) { Object.assign(game.clue, { n, step: 0 }); game.clue.media = playFrom(slideOf(game), at); }
/** Brings in the slide's next part, or else the next slide of the question or the answer. */
export function next(game, at) {
  const clue = current(game, 'question', 'open', 'answer');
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
  const clue = current(game, 'question', 'open', 'answer');
  if (!clue.step && !clue.n) throw problem('This is the first slide.', 409);
  turnTo(game, clue.step ? clue.n : clue.n - 1, at);
}

export function show(game, at) {
  const clue = current(game, 'loading');
  Object.assign(clue, { stage: 'question', showAt: at, media: playFrom(slideOf(game), at) });
  if (game.settings.autoOpen) openBuzzers(game, at);
}
export function openBuzzers(game, at) {
  Object.assign(current(game, 'question'), { stage: 'open', openAt: at, order: [] });
}
export function closeBuzzers(game) { Object.assign(current(game, 'open'), { stage: 'question', openAt: null }); }

/** `presses` is [{ player, at }], first press first. The first one answers. */
export function award(game, presses, at) {
  const clue = current(game, 'open');
  const [first] = presses;
  Object.assign(clue, { stage: 'buzzed', buzz: { player: first.player, contestant: contestantOf(game, playerById(game, first.player)) } });
  clue.order = presses.map((p) => ({ player: p.player, ms: Math.max(0, Math.round(p.at - clue.openAt)) }));
  setMedia(game, 'pause', at);
}

/** Right: they score and choose next. Wrong: they lose the points, and the others get another go. */
export function judge(game, right, at) {
  const clue = current(game, 'buzzed');
  const { contestant, player } = clue.buzz;
  const points = right ? clue.value : game.settings.penalty ? -clue.value : 0;
  game.scores[contestant] = (game.scores[contestant] ?? 0) + points;
  clue.result = { player, contestant, right, points };
  clue.buzz = null;
  if (right) {
    game.turn = contestant;
    return reveal(game, at);
  }
  clue.out.push(contestant);
  clue.stage = 'question';
  if (contestants(game).every((x) => clue.out.includes(x.id))) return;
  setMedia(game, 'play', at);
  openBuzzers(game, at);
}
export function reveal(game, at) {
  const clue = current(game, 'question', 'open', 'buzzed');
  Object.assign(clue, { stage: 'answer', side: 'answer', buzz: null, openAt: null });
  turnTo(game, 0, at);
}
/** Back to the board. `played: false` puts the clue back, for one picked by mistake. */
export function close(game, played = true) {
  const clue = current(game);
  if (played) game.used.push(key(clue.c, clue.r));
  Object.assign(game, { phase: 'board', clue: null });
}
export function restore(game, c, r) {
  if (game.phase === 'clue') throw problem('Go back to the board first.', 409);
  game.used = game.used.filter((k) => k !== key(c, r));
}
export function setScore(game, id, score) {
  if (!contestants(game).some((x) => x.id === id)) throw problem("They aren't in this game.");
  if (!Number.isInteger(score) || Math.abs(score) > 10_000_000) throw problem('A score is a whole number.');
  game.scores[id] = score;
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
  const { notes, ...rest } = slide;
  return { ...rest, objs: slide.objs.filter((o) => o.step <= (game.clue.step ?? 0) && (!wordless || o.media)) };
}
/**
 * What one person may see. Only the host gets answers and names of clues that aren't open. While a clue loads, the others get
 * its picture or video to load, but not its words.
 */
export function view(game, { host = false, you = null, online = () => true } = {}) {
  const { clue } = game;
  return {
    code: game.code, title: game.board.title, phase: game.phase, settings: game.settings, host, you, turn: game.turn, scores: game.scores,
    players: game.players.map((p) => ({ id: p.id, name: p.name, color: p.color, team: p.team, online: online(p) })),
    teams: game.settings.teams ? game.teams : [],
    board: game.phase === 'lobby' && !host ? null : grid(game).map((category, c) => ({
      name: category.name,
      clues: category.clues.map((x, r) => ({ value: x.value, used: game.used.includes(key(c, r)), empty: !isPlayable(x) })),
    })),
    clue: clue && {
      ...clue, category: grid(game)[clue.c].name,
      slide: shown(game, clue.stage === 'loading' && !host),
      // Pictures of the question's later slides, so they're there at once. Their names give nothing away
      preload: clue.side === 'question' ? questionMedia(game).filter((m) => m.kind === 'image').map((m) => m.file) : [],
      ...(host && { answers: slides(game, 'answer'), notes: slideOf(game).notes ?? '', next: nextIs(game), n: clue.n ?? 0, count: slides(game).length }),
    },
  };
}
