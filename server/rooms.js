// Running games: who is connected, keeping pages in step, and deciding who buzzed first.
//
// Buzzing is fair to slow connections. Every page works out the server's time (site/lib/live.js) and says when its button was
// pressed. The first press to arrive opens a short wait, long enough for an earlier press on a slower line, and then the earliest
// one wins. A page can't claim any time it likes: no earlier than its own measured delay allows, and never later than now.
import { createHash, randomInt, randomUUID } from 'node:crypto';
import * as rules from './game.js';
import { problem } from './problem.js';

const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ'; // no vowels, so no words
export const TIMING = {
  lead: 200, // things that happen "at the same moment" are set this far ahead, so everyone hears of them in time
  loading: 6000, // the longest to wait for slow pictures and videos
  minWait: 40, maxWait: 300, // for presses still on their way
  slack: 40, // how much a delay may vary from what was measured
  late: 350, // how long after a countdown answers still count
  early: 500, // pressing too soon locks your buzzer for this long
  ping: 2500,
  forget: 12 * 3600_000, // a game nobody has touched
  trial: 60_000, // a practice game nobody has open: long enough for a reload
};
const LIMITS = { games: 100, pages: 100, perSecond: 40, picture: 5e6, pictures: 60e6, perQuestion: 12, face: 2e6, faces: 60e6, perPlayer: 15 }; // pictures and faces: bytes in a whole game
const hash = (secret) => createHash('sha256').update(secret).digest('hex');
/** Counts up steadily, unlike Date.now(), which jumps when the computer's clock is corrected. */
const steady = () => performance.timeOrigin + performance.now();

export function makeRooms({ store = null, now = steady, timing = TIMING } = {}) {
  const rooms = new Map();

  function open(game) {
    const room = { game, pages: new Set(), used: Date.now(), presses: [], pressTimer: null, loadTimer: null, clockTimer: null, saveTimer: null, trialTimer: null, locked: new Map(), pictures: new Map(), pictureBytes: 0, faces: new Map(), faceBytes: 0 };
    rooms.set(game.code, room);
    return room;
  }
  function get(code) {
    const room = rooms.get(String(code ?? '').toUpperCase());
    if (!room) throw problem("There's no game with that code.", 404);
    return room;
  }
  const save = (room) => {
    room.used = Date.now();
    if (!store || room.game.trial || room.saveTimer) return;
    room.saveTimer = setTimeout(() => { room.saveTimer = null; store.saveGame(room.game.code, room.game); }, 500);
  };
  const online = (room) => { const ids = new Set([...room.pages].map((p) => p.player)); return (player) => ids.has(player.id); };
  function update(room, only = null) {
    const isOnline = online(room);
    for (const page of only ? [only] : room.pages) page.send({ t: 'state', state: rules.view(room.game, { host: page.host, you: page.player, online: isOnline }) });
  }
  const changed = (room) => { runClock(room); save(room); update(room); };
  /** Ends the countdown a little late, as what was pressed or sent in the last moment is still on its way. */
  function runClock(room) {
    clearTimeout(room.clockTimer);
    const { game } = room;
    if (!game.clue?.timer) return;
    room.clockTimer = setTimeout(() => {
      if (!game.clue?.timer) return;
      if (room.pressTimer || game.clue.timer.ends + timing.late > now() + 5) return runClock(room);
      rules.timeUp(game);
      changed(room);
    }, Math.max(room.pressTimer ? 50 : 0, game.clue.timer.ends + timing.late - now()));
  }

  // Showing a clue

  function pick(room, c, r) {
    rules.pick(room.game, c, r);
    load(room);
  }
  /** Gives pages time to load a slide's files, if it was just put up. */
  function load(room) {
    if (room.game.clue?.stage !== 'loading') return;
    for (const page of room.pages) page.ready = null;
    clearTimeout(room.loadTimer);
    room.loadTimer = setTimeout(() => showNow(room), rules.questionMedia(room.game).length ? timing.loading : 0);
  }
  function showNow(room) {
    clearTimeout(room.loadTimer);
    room.loadTimer = null;
    if (room.game.clue?.stage !== 'loading') return;
    rules.show(room.game, now() + timing.lead);
    changed(room);
  }

  // Buzzing

  function stopPresses(room) {
    clearTimeout(room.pressTimer);
    Object.assign(room, { pressTimer: null, presses: [] });
  }
  function press(room, page, claimed) {
    const { game } = room;
    const player = rules.playerById(game, page.player);
    const { clue } = game;
    if (!player || !clue || !['question', 'open'].includes(clue.stage) || !rules.canBuzz(game, player)) return;
    const arrived = now();
    const earliest = arrived - Math.min(page.delay ?? 0, 400) - timing.slack;
    const at = Math.min(arrived, Math.max(earliest, Number.isFinite(claimed) ? claimed : arrived));
    if (at < (room.locked.get(player.id) ?? 0)) return;
    if (clue.stage !== 'open' || at < clue.openAt) {
      if (arrived < (clue.showAt ?? Infinity)) return; // nothing to buzz for yet
      room.locked.set(player.id, arrived + timing.early);
      return page.send({ t: 'early', until: arrived + timing.early });
    }
    if (room.presses.some((p) => p.player === player.id)) return;
    room.presses.push({ player: player.id, at });
    if (room.pressTimer) return;
    // Someone else's press may be earlier and still on its way
    const others = [...room.pages].filter((p) => p.player && p.player !== player.id && p.delay && rules.playerById(game, p.player) && rules.canBuzz(game, rules.playerById(game, p.player)));
    const wait = Math.min(timing.maxWait, Math.max(timing.minWait, ...others.map((p) => p.delay)));
    room.pressTimer = setTimeout(() => {
      const presses = room.presses.filter((p) => rules.playerById(game, p.player)).sort((a, b) => a.at - b.at);
      stopPresses(room);
      if (game.clue !== clue || clue.stage !== 'open' || !presses.length) return;
      rules.award(game, presses, now());
      changed(room);
    }, wait);
  }

  // What the host can do

  const soon = () => now() + timing.lead;
  const hostActions = {
    settings: (room, m) => rules.setSettings(room.game, m.changes),
    addTeam: (room) => rules.addTeam(room.game),
    renameTeam: (room, m) => rules.renameTeam(room.game, m.team, m.name),
    removeTeam: (room, m) => rules.removeTeam(room.game, m.team),
    moveTo: (room, m) => rules.setTeam(room.game, somebody(room, m.player), m.team),
    shuffle: (room) => rules.shuffleTeams(room.game),
    kick(room, m) {
      const { id } = somebody(room, m.player);
      rules.removePlayer(room.game, id);
      for (const page of room.pages) if (page.player === id) { page.player = null; page.send({ t: 'kicked' }); }
    },
    noFace: (room, m) => rules.setFace(somebody(room, m.player), null),
    start: (room) => { rules.start(room.game); load(room); },
    intro: (room) => { rules.intro(room.game); load(room); },
    round: (room, m) => rules.setRound(room.game, m.n),
    final: (room) => { rules.startFinal(room.game); load(room); },
    onward: (room) => { rules.onward(room.game); load(room); },
    undo: (room) => rules.undo(room.game, soon()),
    lockFinal: (room, m) => rules.lockFinal(room.game, m.locked === true),
    reply: (room, m) => rules.setReply(room.game, m.kind),
    markSent: (room, m) => rules.markSent(room.game, m.n, m.share),
    markPlaces: (room, m) => rules.markPlaces(room.game, m.ids),
    markByCloseness: (room) => rules.markByCloseness(room.game),
    mark: (room, m) => rules.mark(room.game, m.id, m.share),
    give: (room, m) => rules.give(room.game, m.id, { share: m.share, points: m.points }),
    call: (room, m) => rules.callOn(room.game, m.player, now()),
    giveCard: (room, m) => rules.giveCard(room.game, m.player, m.card, m.add === true),
    flip: (room) => rules.flip(room.game),
    roll: (room, m) => rules.roll(room.game, m.from, m.to),
    drawPlayer: (room) => rules.drawPlayer(room.game),
    timer: (room, m) => rules.setTimer(room.game, m.seconds ?? null, soon()),
    wagerRules: (room, m) => rules.wagerRules(room.game, m.changes),
    setWager: (room, m) => rules.setWager(room.game, m.id ?? null, m.n ?? null),
    barWager: (room, m) => rules.barWager(room.game, m.id, m.barred === true),
    setWorth: (room, m) => rules.setWorth(room.game, m.points ?? null),
    dailyFor: (room, m) => rules.dailyFor(room.game, m.id),
    dailyWager: (room, m) => rules.dailyWager(room.game, null, m.n),
    dailyGo: (room) => { rules.dailyGo(room.game); load(room); },
    rightOption: (room, m) => rules.rightOption(room.game, m.n),
    markNumbers: (room, m) => rules.markNumbers(room.game, m.target ?? null),
    finish: (room) => { rules.finish(room.game); keep(room); },
    resume: (room) => rules.resume(room.game),
    pick: (room, m) => pick(room, m.c, m.r),
    open: (room) => rules.openBuzzers(room.game, soon()),
    lock: (room) => rules.closeBuzzers(room.game),
    judge: (room, m) => rules.judge(room.game, m.right === true, soon()),
    reveal: (room) => rules.reveal(room.game, soon()),
    next: (room) => rules.next(room.game, soon()),
    back: (room) => rules.back(room.game, soon()),
    close: (room, m) => rules.close(room.game, m.played !== false),
    restore: (room, m) => rules.restore(room.game, m.c, m.r),
    score: (room, m) => rules.setScore(room.game, m.id, m.score),
    turn: (room, m) => rules.setTurn(room.game, m.id ?? null),
    media: (room, m) => rules.setMedia(room.game, m.action, m.action === 'pause' ? now() : soon(), m.pos),
  };
  const keepsPresses = new Set(['noFace', 'settings', 'timer', 'renameTeam', 'score', 'setWager', 'turn', 'media', 'next', 'back', 'give', 'giveCard', 'flip', 'roll', 'drawPlayer']);
  function somebody(room, id) {
    const player = rules.playerById(room.game, id);
    if (!player) throw problem("They aren't in this game.");
    return player;
  }

  function join(room, page, { key, name }) {
    if (typeof key !== 'string' || !/^[\w-]{20,60}$/.test(key)) throw problem('Your browser sent a broken key. Reload the page.');
    let player = room.game.players.find((p) => p.secret === hash(key));
    if (!player && !name) return page.send({ t: 'who' }); // new here: ask for a name
    player ??= rules.addPlayer(room.game, hash(key), name);
    page.player = player.id;
    changed(room);
  }

  /** Only pictures this player uploaded for this very question. */
  function sendIn(room, player, { text, files = [], order, option }) {
    if (!Array.isArray(files) || files.some((x) => { const p = room.pictures.get(x); return p?.player !== player.id || p.seq !== room.game.clue?.seq; })) throw problem('Add your pictures again.');
    rules.sendIn(room.game, player, { text, files: [...new Set(files)], order, option }, now());
  }

  /** Players have no account, so for uploads their key says who they are. */
  function byKey(room, key) {
    const player = typeof key === 'string' && room.game.players.find((p) => p.secret === hash(key));
    if (!player) throw problem('Join the game first.', 403);
    return player;
  }
  function sizeOf(request, most) {
    const size = Number(request.headers['content-length']);
    if (!(size > 0)) throw problem('That file is empty or broken.', 411);
    if (size > most) throw problem(`That picture is too big. The most is ${most / 1e6} MB.`, 413);
    return size;
  }

  function receive(room, page, m) {
    switch (m.t) {
      case 'sync': return page.send({ t: 'sync', c: m.c, s: now() });
      case 'pong': {
        if (m.n !== page.ping?.n) return;
        page.delays = [...page.delays, now() - page.ping.at].slice(-6);
        page.delay = [...page.delays].sort((a, b) => a - b)[page.delays.length >> 1];
        page.ping = null;
        return;
      }
      case 'ready':
        if (m.seq !== room.game.clue?.seq || room.game.clue.stage !== 'loading') return;
        page.ready = m.seq;
        if ([...room.pages].every((p) => (!p.player && !p.host) || p.ready === m.seq)) showNow(room);
        return;
      default:
    }
    if (page.host) {
      if (!Object.hasOwn(hostActions, m.t)) throw problem('Unknown action.');
      if (!keepsPresses.has(m.t)) stopPresses(room);
      hostActions[m.t](room, m);
      return changed(room);
    }
    if (m.t === 'join') return join(room, page, m);
    const player = page.player && rules.playerById(room.game, page.player);
    if (!player) return;
    if (m.t === 'buzz') return press(room, page, m.at);
    if (m.t === 'rename') rules.rename(room.game, player, m.name);
    else if (m.t === 'noFace') rules.setFace(player, null);
    else if (m.t === 'wager' && room.game.clue?.daily) rules.dailyWager(room.game, player, m.n);
    else if (m.t === 'wager') rules.wager(room.game, player, m.n);
    else if (m.t === 'write') rules.write(room.game, player, m.order ?? m.text);
    else if (m.t === 'send') sendIn(room, player, m);
    else if (m.t === 'option') rules.pickOption(room.game, player, m.n, soon());
    else if (m.t === 'spot') rules.pointAt(room.game, player, m.x, m.y);
    else if (m.t === 'choose') rules.chooseCard(room.game, player, m.card);
    else if (m.t === 'card') rules.useCard(room.game, player, m.card, m.target ?? null);
    else if (m.t === 'team' && room.game.phase === 'lobby') rules.setTeam(room.game, player, m.team);
    else return;
    changed(room);
  }

  function ping(room) {
    for (const page of room.pages) {
      if (page.ping && now() - page.ping.at > timing.ping * 6) { page.end(); continue; } // gone without saying so
      if (page.ping) continue;
      page.ping = { n: randomInt(1e9), at: now() };
      page.send({ t: 'ping', n: page.ping.n });
    }
  }
  const pinger = setInterval(() => { for (const room of rooms.values()) ping(room); }, timing.ping);

  /** Keeps the results with the board. Finishing again, after going back to the board, replaces them. */
  function keep(room) {
    const { game } = room;
    if (!store || game.trial || !game.from || !game.log?.length) return;
    game.kept ??= randomUUID();
    store.keepResult(game.host, game.from, game.kept, rules.results(game));
  }

  /** A practice game goes away once nobody has it open. */
  function leave(room) {
    clearTimeout(room.trialTimer);
    if (room.game.trial && room.pages.size === 0) room.trialTimer = setTimeout(() => { if (room.pages.size === 0) drop(room); }, timing.trial);
  }

  function drop(room) {
    if (['board', 'clue'].includes(room.game.phase)) keep(room);
    for (const timer of ['pressTimer', 'loadTimer', 'clockTimer', 'saveTimer', 'trialTimer']) clearTimeout(room[timer]);
    rooms.delete(room.game.code);
    store?.deleteGame(room.game.code);
    for (const page of [...room.pages]) { page.send({ t: 'closed' }); page.end(); }
  }

  for (const game of store?.games() ?? []) {
    const room = open(rules.upgrade(game));
    runClock(room);
    if (game.clue?.stage === 'loading') room.loadTimer = setTimeout(() => showNow(room), timing.loading);
  }

  return {
    /** `from` is the id of the board it's a copy of. `trial`: only for practice, so it isn't listed or kept, and there's one at a time. */
    create(host, board, from = null, trial = false) {
      if (trial) for (const room of [...rooms.values()]) if (room.game.trial && room.game.host === host) drop(room);
      if (rooms.size >= LIMITS.games) throw problem('Too many games are running. Try again later.', 503);
      let code;
      do code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (rooms.has(code));
      const room = open({ ...rules.newGame({ code, host, board }), from, ...(trial && { trial }) });
      save(room);
      leave(room);
      return code;
    },
    /** What someone who only has the code may know. */
    about: (code) => { const { game } = get(code); return { code: game.code, title: game.board.title, phase: game.phase, players: game.players.length }; },
    hostedBy: (user, trials = false) => [...rooms.values()].filter((r) => r.game.host === user && (trials || !r.game.trial)).map(({ game }) => ({ code: game.code, title: game.board.title, phase: game.phase, players: game.players.length })),
    end(code, user) {
      const room = get(code);
      if (room.game.host !== user) throw problem('Only the host can do that.', 403);
      drop(room);
    },

    /** Saves a picture a player wants to send in. It counts for the host. */
    async picture(code, key, request, media) {
      const room = get(code);
      const player = byKey(room, key);
      if (room.game.clue?.reply !== 'image' || !rules.canSend(room.game, player)) throw problem("You can't send pictures now.", 409);
      const { seq } = room.game.clue;
      const size = sizeOf(request, LIMITS.picture);
      if ([...room.pictures.values()].filter((p) => p.player === player.id && p.seq === seq).length >= LIMITS.perQuestion || room.pictureBytes + size > LIMITS.pictures) throw problem('That’s too many pictures.', 429);
      room.pictureBytes += size;
      try {
        const { file } = await media.save(room.game.host, request, { who: `${room.game.code} ${player.id}`, most: LIMITS.picture, only: 'image' });
        room.pictures.set(file, { player: player.id, seq });
        return { file };
      } catch (error) { room.pictureBytes -= size; throw error; }
    },

    /** Saves a player's own picture, the one beside their name, and shows it to everyone. It counts for the host. */
    async face(code, key, request, media) {
      const room = get(code);
      const player = byKey(room, key);
      const size = sizeOf(request, LIMITS.face);
      const before = room.faces.get(player.id) ?? 0;
      if (before >= LIMITS.perPlayer || room.faceBytes + size > LIMITS.faces) throw problem('That’s too many pictures.', 429);
      room.faces.set(player.id, before + 1);
      room.faceBytes += size;
      try {
        const { file } = await media.save(room.game.host, request, { who: `${room.game.code} ${player.id}`, most: LIMITS.face, only: 'image' });
        if (rooms.get(room.game.code) !== room || !room.game.players.includes(player)) throw problem('You’re not in this game any more.', 409); // while it was uploading
        rules.setFace(player, file);
        changed(room);
        return { file };
      } catch (error) { room.faceBytes -= size; room.faces.set(player.id, room.faces.get(player.id) - 1); throw error; }
    },

    /** Connects a page. Returns { receive, gone }. `send` gets objects and `end` closes the connection. */
    connect(code, { host = null, send, end }) {
      const room = get(code);
      if (host !== null && room.game.host !== host) throw problem("You aren't hosting this game.", 403);
      if (room.pages.size >= LIMITS.pages) throw problem('Too many people have this game open.', 503);
      const page = { host: host !== null, player: null, send, end, ping: null, delays: [], delay: null, ready: null, second: 0, count: 0 };
      room.pages.add(page);
      if (page.host) update(room, page);
      ping(room);
      return {
        receive(message) {
          const second = Math.floor(now() / 1000);
          if (second !== page.second) Object.assign(page, { second, count: 0 });
          if (++page.count > LIMITS.perSecond) return;
          try {
            if (message === null || typeof message !== 'object') throw problem('Unknown message.');
            receive(room, page, message);
          } catch (error) {
            if (!error.expected) console.error(error);
            page.send({ t: 'error', message: error.expected ? error.message : 'Something went wrong on the server.' });
          }
        },
        gone() {
          if (!room.pages.delete(page) || !rooms.has(room.game.code)) return;
          room.used = Date.now();
          leave(room);
          if (page.player) update(room);
          const waiting = [...room.pages].filter((p) => p.player || p.host);
          if (room.game.clue?.stage === 'loading' && waiting.length && waiting.every((p) => p.ready === room.game.clue.seq)) showNow(room);
        },
      };
    },
    sweep() { for (const room of [...rooms.values()]) if (room.pages.size === 0 && Date.now() - room.used > timing.forget) drop(room); },
    /** Shutting down: games are kept, and pages reconnect by themselves once the server is back. */
    stop() {
      clearInterval(pinger);
      for (const room of rooms.values()) {
        for (const timer of ['pressTimer', 'loadTimer', 'clockTimer', 'saveTimer', 'trialTimer']) clearTimeout(room[timer]);
        if (!room.game.trial) store?.saveGame(room.game.code, room.game);
        for (const page of [...room.pages]) page.end();
      }
      rooms.clear();
    },
  };
}
