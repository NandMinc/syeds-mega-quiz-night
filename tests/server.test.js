// The real server, over real connections.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { createApp } from '../server/app.js';
import { readConfig } from '../server/config.js';
import * as rules from '../server/game.js';
import { makeMedia, sniff } from '../server/media.js';
import { makeRooms } from '../server/rooms.js';
import { Store } from '../server/store.js';
import { emptyBoard } from '../shared/board.js';

const PNG = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(200, 7)]);
let dir; let store; let media; let rooms; let server; let site; let config; let cookie; let other;
const listen = async (port = 0) => { server = createApp({ config, store, media, rooms }); server.listen(port, '127.0.0.1'); await once(server, 'listening'); };

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'quiz-'));
  store = new Store(join(dir, 'quiz.db'));
  config = { origin: '', secure: false, google: null, allowedEmails: new Set(['a@x.com', 'b@x.com']), devLogin: false, quota: 5000 };
  media = makeMedia(join(dir, 'media'), store, config.quota);
  rooms = makeRooms({ store });
  // The address goes into the server's headers, so a free port has to be found first
  await listen();
  const { port } = server.address();
  await new Promise((done) => { server.close(done); });
  config.origin = `http://127.0.0.1:${port}`;
  await listen(port);
  site = config.origin;
  cookie = `session=${store.signIn('1', 'a@x.com')}`;
  other = `session=${store.signIn('2', 'b@x.com')}`;
});
after(() => { rooms.stop(); server.close(); server.closeAllConnections(); store.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });

const call = async (path, { method = 'GET', body, as = cookie, origin = site } = {}) => {
  const r = await fetch(site + path, { method, headers: { cookie: as, ...(method === 'GET' ? {} : { origin }) }, body: body instanceof Buffer ? body : body && JSON.stringify(body) });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
};
async function makeBoard() {
  const { id } = await call('/api/boards', { method: 'POST', body: {} });
  const { board, version } = await call(`/api/boards/${id}`);
  for (const c of board.rounds[0].categories) for (const x of c.clues) { x.question.text = 'Question?'; x.answer.text = 'Hidden!'; }
  assert.equal((await call(`/api/boards/${id}`, { method: 'PUT', body: { board, version } })).status, 200);
  return id;
}
/** A page, with `lag` ms each way. Knows the server's clock exactly, as they share a computer. */
async function page(code, { role = 'player', name, lag = 0, as = '', origin = site } = {}) {
  const ws = new WebSocket(`${site.replace('http', 'ws')}/live?code=${code}&role=${role}`, { headers: { cookie: as, origin } });
  const me = { ws, state: null, heard: [], send: (t, more = {}) => setTimeout(() => ws.send(JSON.stringify({ t, ...more })), lag) };
  ws.on('message', (data) => setTimeout(() => {
    const m = JSON.parse(data);
    if (m.t === 'ping') return me.send('pong', { n: m.n });
    if (m.t === 'state') me.state = m.state; else me.heard.push(m);
    if (m.t === 'state' && m.state.clue?.stage === 'loading') me.send('ready', { seq: m.state.clue.seq });
  }, lag));
  me.until = async (test, what = test) => { for (let i = 0; i < 300; i++) { if (me.state && test(me.state)) return me.state; await sleep(10); } assert.fail(`${name ?? role} never saw: ${what}`); };
  await once(ws, 'open');
  if (name) { me.send('join', { key: `key-of-${name}-`.padEnd(30, 'x'), name }); await me.until((s) => s.you); }
  if (role === 'host') await me.until((s) => s);
  return me;
}
const now = () => performance.timeOrigin + performance.now();
const newGame = async () => (await call('/api/games', { method: 'POST', body: { board: await makeBoard() } })).code;

describe('links the server fetches', () => {
  it('needs a board maker, and never leads into the home network', async () => {
    const link = (url, as) => call('/api/media/link', { method: 'POST', body: { url }, as });
    assert.equal((await link('https://example.com/a.mp3', '')).status, 401);
    assert.equal((await call(`/api/google-slides/${'a'.repeat(44)}`, { as: '' })).status, 401);
    for (const url of ['https://10.0.0.188/', 'https://127.0.0.1/', 'http://example.com/', 'nothing', undefined]) assert.equal((await link(url)).status, 400, url);
    assert.equal((await call('/api/google-slides/..%2f..%2fetc')).status, 404);
  });
});
describe('a whole game', () => {
  it('runs from the rules, over two boards, to a final question', async () => {
    const id = await makeBoard();
    const { board, version } = await call(`/api/boards/${id}`);
    const words = (text) => ({ layout: 'text', text, media: null });
    Object.assign(board, { intro: [words('The rules')], rounds: [board.rounds[0], structuredClone(board.rounds[0])], final: { name: '', cap: 300, question: words('The last one'), answer: words('Done') },
      cards: [{ id: 'gift', name: 'Gift', text: '', kind: 'item', deal: 'all', uses: 1, does: [{ type: 'points', n: 70 }] }] });
    await call(`/api/boards/${id}`, { method: 'PUT', body: { board, version } });
    const listed = (await call('/api/boards')).boards.find((b) => b.id === id);
    assert.deepEqual([listed.boards, listed.questions, listed.written, listed.final], [2, 50, 50, true]);
    const { code } = await call('/api/games', { method: 'POST', body: { board: id } });
    const host = await page(code, { role: 'host', as: cookie });
    const ann = await page(code, { name: 'Ann' });
    const bob = await page(code, { name: 'Bob' });
    host.send('start');
    await ann.until((s) => s.clue?.stage === 'info', 'the rules');
    host.send('close');
    await ann.until((s) => s.phase === 'board');
    ann.send('card', { card: 'gift' });
    await bob.until((s) => s.news?.text === 'Ann uses Gift', 'the news');
    host.send('round', { n: 1 });
    await bob.until((s) => s.round === 1);
    bob.send('mark', { id: bob.state.you, share: 1 }); // a player isn't the host
    host.send('final');
    await ann.until((s) => s.clue?.stage === 'wager');
    ann.send('wager', { n: 300 });
    await host.until((s) => s.final?.wagered.length === 1);
    assert.equal(bob.state.final.sheets[ann.state.you], undefined);
    host.send('onward');
    await ann.until((s) => s.clue?.stage === 'writing');
    const long = 'ポケモン\n'.repeat(400); // 2000 characters, over 5 KB on the way
    ann.send('write', { text: long });
    await host.until((s) => s.final.sheets[ann.state.you].answer === long, 'the long list');
    ann.send('write', { text: 'mine' });
    await host.until((s) => s.final.sheets[ann.state.you].answer === 'mine');
    host.send('lockFinal', { locked: true });
    host.send('mark', { id: ann.state.you, share: 1 });
    await bob.until((s) => s.scores[ann.state.you] === 370, 'the score');
    for (const p of [host, ann, bob]) p.ws.close();
  });
});
describe('pictures from players', () => {
  it('only come in for a question that asks for one, from someone in the game, and are really pictures', async () => {
    const id = await makeBoard();
    const { board, version } = await call(`/api/boards/${id}`);
    board.rounds[0].categories[0].clues[0].reply = 'image';
    await call(`/api/boards/${id}`, { method: 'PUT', body: { board, version } });
    const { code } = await call('/api/games', { method: 'POST', body: { board: id } });
    const host = await page(code, { role: 'host', as: cookie });
    const ann = await page(code, { name: 'Ann' });
    const bob = await page(code, { name: 'Bob' });
    const keyOf = (name) => `key-of-${name}-`.padEnd(30, 'x');
    const picture = async (key, body = PNG) => { const r = await fetch(`${site}/api/games/${code}/picture`, { method: 'POST', headers: { origin: site, ...(key && { 'x-player': key }) }, body }); return { status: r.status, ...(await r.json()) }; };
    assert.equal((await picture(keyOf('Ann'))).status, 409); // no question yet
    host.send('start');
    await host.until((s) => s.phase === 'board');
    host.send('pick', { c: 0, r: 0 });
    await host.until((s) => s.clue?.stage === 'question');
    host.send('open');
    await ann.until((s) => s.clue?.stage === 'sending');
    assert.equal((await picture(null)).status, 403);
    assert.equal((await picture('someone-else-entirely-1234567'.padEnd(30, 'x'))).status, 403);
    assert.equal((await picture(keyOf('Ann'), Buffer.concat([Buffer.from('ID3'), Buffer.alloc(200)]))).status, 415);
    assert.equal((await picture(keyOf('Ann'), Buffer.from('<svg onload="alert(1)">'.repeat(9)))).status, 415);
    assert.equal((await picture(keyOf('Ann'), Buffer.alloc(6000, 1))).status, 413); // the host's space
    const [mine, theirs] = await Promise.all([picture(keyOf('Ann')), picture(keyOf('Bob'))]); // at the same time
    assert.deepEqual([mine.status, theirs.status], [201, 201]);
    bob.send('send', { text: 'stolen', files: [mine.file] });
    await sleep(100);
    assert.match(bob.heard.at(-1).message, /again/);
    ann.send('send', { text: 'here', files: [mine.file] });
    const { clue } = await host.until((s) => s.clue.sent.length === 1, 'the answer');
    assert.deepEqual([clue.sent[0].text, clue.sent[0].files], ['here', [mine.file]]);
    await bob.until((s) => s.clue.sentBy.length === 1);
    assert.equal(JSON.stringify(bob.state).includes(mine.file), false);
    host.send('markSent', { n: clue.sent[0].n, share: 0.5 });
    await bob.until((s) => s.clue.sent[0]?.files[0] === mine.file, 'the marked answer');
    assert.equal((await picture(keyOf('Ann'))).status, 409); // done with this one
    for (const p of [host, ann, bob]) p.ws.close();
  });
});
describe('a player’s own picture', () => {
  it('is seen by everyone, stays through a reload, and goes when they or the host take it off', async () => {
    const code = await newGame();
    const host = await page(code, { role: 'host', as: cookie });
    const ann = await page(code, { name: 'Ann' });
    const bob = await page(code, { name: 'Bob' });
    const keyOf = (name) => `key-of-${name}-`.padEnd(30, 'x');
    const send = async (key, body = PNG, origin = site) => { const r = await fetch(`${site}/api/games/${code}/face`, { method: 'POST', headers: { origin, ...(key && { 'x-player': key }) }, body }); return { status: r.status, ...(await r.json()) }; };
    const faceOf = (s, p) => s.players.find((x) => x.id === p.state.you).face;
    assert.equal((await send(null)).status, 403);
    assert.equal((await send('someone-else-entirely-1234567'.padEnd(30, 'x'))).status, 403);
    assert.equal((await send(keyOf('Ann'), PNG, 'https://elsewhere.example')).status, 403);
    assert.equal((await send(keyOf('Ann'), Buffer.from('<svg onload="alert(1)">'.repeat(9)))).status, 415);
    assert.equal((await send(keyOf('Ann'), Buffer.concat([Buffer.from('ID3'), Buffer.alloc(200)]))).status, 415);
    assert.equal((await send(keyOf('Ann'), Buffer.alloc(2e6 + 1, 1))).status, 413);
    const { status, file } = await send(keyOf('Ann'));
    assert.equal(status, 201);
    await bob.until((s) => faceOf(s, ann) === file, 'the picture');
    await host.until((s) => faceOf(s, ann) === file);
    assert.equal(faceOf(bob.state, bob), null);
    assert.equal((await fetch(`${site}/media/${file}`)).status, 200);
    ann.ws.close();
    const again = await page(code, { name: 'Ann' });
    assert.equal(faceOf(again.state, again), file);

    bob.send('noFace', { player: again.state.you }); // only takes off their own
    await sleep(100);
    assert.equal(faceOf(bob.state, again), file);
    host.send('noFace', { player: again.state.you });
    await bob.until((s) => faceOf(s, again) === null, 'no picture');
    await send(keyOf('Bob'));
    await host.until((s) => faceOf(s, bob));
    bob.send('noFace');
    await host.until((s) => faceOf(s, bob) === null);

    const tries = [];
    for (let i = 0; i < 15; i++) tries.push((await send(keyOf('Bob'), PNG.subarray(0, 70))).status);
    assert.deepEqual([tries[13], tries[14]], [201, 429]); // one before these
    for (const p of [host, again, bob]) p.ws.close();
  });
  it('is kept as long as the game uses it', () => {
    const store = new Store(':memory:');
    const user = store.userBySession(store.signIn('x', 'x@example.com')).id;
    const game = rules.newGame({ code: 'BCDF', host: user, board: emptyBoard('Test') });
    const player = rules.addPlayer(game, 'secret', 'Ann');
    rules.setFace(player, 'face-in-use.webp');
    store.addMedia(user, 'face-in-use.webp', 10);
    store.addMedia(user, 'face-replaced.webp', 10);
    store.saveGame(game.code, game);
    assert.deepEqual(store.unusedMedia(Date.now() + 1), ['face-replaced.webp']);
  });
});
describe('buzzing', () => {
  it('goes to whoever pressed first, not whoever’s press arrived first', async () => {
    const code = await newGame();
    const host = await page(code, { role: 'host', as: cookie });
    const near = await page(code, { name: 'Near' });
    const far = await page(code, { name: 'Far', lag: 90 });
    host.send('start');
    await sleep(300); // both delays have been measured
    host.send('pick', { c: 0, r: 0 });
    await host.until((s) => s.clue?.stage === 'question');
    host.send('open');
    const { clue } = await far.until((s) => s.clue?.stage === 'open');
    await sleep(Math.max(0, clue.openAt - now()) + 20);
    far.send('buzz', { at: now() });
    await sleep(40);
    near.send('buzz', { at: now() }); // 40 ms later, but it gets there 50 ms sooner
    const s = await host.until((x) => x.clue?.stage === 'buzzed');
    assert.equal(s.players.find((p) => p.id === s.clue.buzz.player).name, 'Far');
    assert.equal(s.clue.order.length, 2);
    for (const p of [host, near, far]) p.ws.close();
  });
  it('doesn’t believe impossible times, and locks out those who press too soon', async () => {
    const code = await newGame();
    const host = await page(code, { role: 'host', as: cookie });
    const [honest, cheat] = [await page(code, { name: 'Honest' }), await page(code, { name: 'Cheat' })];
    host.send('start');
    await sleep(100);
    host.send('pick', { c: 0, r: 0 });
    await honest.until((s) => s.clue?.showAt && s.clue.showAt < now(), 'the clue');
    cheat.send('buzz', { at: now() });
    await sleep(30);
    assert.equal(cheat.heard.at(-1).t, 'early');
    host.send('open');
    const { clue } = await honest.until((s) => s.clue?.stage === 'open');
    await sleep(Math.max(0, clue.openAt - now()) + 400);
    honest.send('buzz', { at: now() }); // both together: with timers this coarse, a pause could outlast the wait for late presses
    cheat.send('buzz', { at: clue.openAt + 1 }); // "I pressed 400 ms ago"
    const s = await host.until((x) => x.clue?.stage === 'buzzed');
    const { ms } = s.clue.order.find((o) => s.players.find((p) => p.id === o.player).name === 'Cheat') ?? {};
    assert.ok(ms > 300, `the claimed time was cut to what's possible: ${ms}`);
    for (const p of [host, honest, cheat]) p.ws.close();
  });
});

describe('a game', () => {
  it('shows a clue to everyone at the same set moment, and hides answers', async () => {
    const code = await newGame();
    const host = await page(code, { role: 'host', as: cookie });
    const players = [await page(code, { name: 'A' }), await page(code, { name: 'B', lag: 50 })];
    host.send('start');
    host.send('pick', { c: 1, r: 1 });
    const seen = await Promise.all(players.map((p) => p.until((s) => s.clue?.stage === 'question')));
    assert.equal(seen[0].clue.showAt, seen[1].clue.showAt);
    assert.ok(seen.every((s) => !JSON.stringify(s).includes('Hidden!')));
    players[0].send('reveal'); // only the host can
    await sleep(60);
    assert.equal(host.state.clue.stage, 'question');
    for (const p of [host, ...players]) p.ws.close();
  });
  it('keeps your seat when you reconnect, and survives a restart of the server', async () => {
    const code = await newGame();
    const host = await page(code, { role: 'host', as: cookie });
    const a = await page(code, { name: 'Ann' });
    host.send('start');
    host.send('score', { id: a.state.you, score: 700 });
    await a.until((s) => s.scores[s.you] === 700);
    const { you } = a.state;
    const closed = once(a.ws, 'close');
    const { port } = server.address();
    rooms.stop();
    server.close(); server.closeAllConnections();
    await closed;
    rooms = makeRooms({ store });
    await listen(port);
    const again = await page(code, { name: 'Ann' });
    assert.deepEqual([again.state.you, again.state.scores[you], again.state.phase], [you, 700, 'board']);
    again.ws.close();
  });
  it('lets only its host host it, and only from this site', async () => {
    const code = await newGame();
    for (const as of ['', other]) {
      const ws = new WebSocket(`${site.replace('http', 'ws')}/live?code=${code}&role=host`, { headers: { cookie: as, origin: site } });
      const [data] = await once(ws, 'message');
      assert.equal(JSON.parse(data).t, 'refused');
    }
    const ws = new WebSocket(`${site.replace('http', 'ws')}/live?code=${code}&role=host`, { headers: { cookie, origin: 'https://evil.example' } });
    const [error] = await once(ws, 'error');
    assert.match(error.message, /403/);
    assert.equal((await call(`/api/games/${code}`, { method: 'DELETE', as: other })).status, 403);
  });
  it('shrugs off nonsense', async () => {
    const code = await newGame();
    const p = await page(code, { name: 'Odd' });
    for (const text of ['nope', 'null', '[]', '{"t":"constructor"}', '{"t":"join","key":5}', '{"t":"buzz","at":"x"}']) p.ws.send(text);
    p.send('rename', { name: 'Still here' });
    await p.until((s) => s.players[0].name === 'Still here');
    p.ws.close();
  });
});

describe('boards', () => {
  it('are private, and need signing in', async () => {
    const id = await makeBoard();
    assert.equal((await call(`/api/boards/${id}`, { as: other })).status, 404);
    assert.equal((await call(`/api/boards/${id}`, { method: 'DELETE', as: other })).status, 404);
    assert.equal((await call('/api/games', { method: 'POST', body: { board: id }, as: other })).status, 404);
    assert.equal((await call('/api/boards', { as: '' })).status, 401);
    assert.equal((await call('/api/boards', { method: 'POST', body: {}, origin: 'https://evil.example' })).status, 403);
    config.allowedEmails.delete('b@x.com'); // off the list: out at once
    assert.equal((await call('/api/boards', { as: other })).status, 401);
    config.allowedEmails.add('b@x.com');
  });
  it('don’t overwrite changes from another tab', async () => {
    const id = await makeBoard();
    const { board, version } = await call(`/api/boards/${id}`);
    assert.equal((await call(`/api/boards/${id}`, { method: 'PUT', body: { board, version } })).status, 200);
    assert.equal((await call(`/api/boards/${id}`, { method: 'PUT', body: { board, version } })).status, 409);
  });
});

describe('the invite link', () => {
  const realFetch = globalThis.fetch;
  /** Signs in through the site's real addresses, with a stand-in for Google's answer. Returns where it led, and the session. */
  async function signIn(who, invite = '') {
    config.google = { clientId: 'client', clientSecret: 'secret' };
    const claims = { iss: 'https://accounts.google.com', aud: 'client', exp: Date.now() / 1000 + 60, sub: who, email: `${who}@y.com`, email_verified: true };
    const token = `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.x`;
    globalThis.fetch = (url, options) => (String(url).startsWith('https://oauth2.googleapis.com/') ? Promise.resolve(Response.json({ id_token: token })) : realFetch(url, options));
    try {
      const jar = (r) => r.headers.getSetCookie().map((c) => c.split(';')[0]);
      const opened = invite ? jar(await fetch(invite)) : [];
      const start = await fetch(`${site}/auth/google`, { redirect: 'manual' });
      const state = new URL(start.headers.get('location')).searchParams.get('state');
      const back = await fetch(`${site}/auth/google/callback?code=1&state=${state}`, { redirect: 'manual', headers: { cookie: [...opened, ...jar(start)].join('; ') } });
      return { to: back.headers.get('location'), session: jar(back).find((c) => c.startsWith('session=')) ?? '' };
    } finally { globalThis.fetch = realFetch; config.google = null; }
  }
  const link = async () => (await call('/api/people')).link;
  const find = async (who) => (await call('/api/people')).people.find((p) => p.email === `${who}@y.com`);

  it('lets people in, who can then come back without it', async () => {
    assert.deepEqual(await signIn('stranger'), { to: '/?problem=not-invited', session: '' });
    assert.equal(await find('stranger'), undefined);
    const first = await signIn('friend', await link());
    assert.equal(first.to, '/');
    assert.deepEqual(await call('/api/me', { as: first.session }), { status: 200, user: 'friend@y.com', google: false, dev: false });
    assert.equal((await call('/api/boards', { method: 'POST', body: {}, as: first.session })).status, 201);
    assert.equal((await signIn('friend')).to, '/');
    assert.equal((await find('friend')).boards, 1);
  });
  it('stops working when replaced, without putting anyone out', async () => {
    const old = await link();
    const { session } = await signIn('early', old);
    assert.notEqual((await call('/api/invite', { method: 'POST', body: {} })).link, old);
    assert.equal((await signIn('late', old)).to, '/?problem=not-invited');
    assert.equal((await call('/api/boards', { as: session })).status, 200);
  });
  it('doesn’t let someone back in who was removed, until an admin does', async () => {
    const { session } = await signIn('rude', await link());
    const { id } = await find('rude');
    const { id: board } = await call('/api/boards', { method: 'POST', body: { }, as: session });
    const made = await call(`/api/boards/${board}`, { as: session });
    made.board.rounds[0].categories[0].clues[0].question.text = 'Q';
    await call(`/api/boards/${board}`, { method: 'PUT', body: made, as: session });
    const { code } = await call('/api/games', { method: 'POST', body: { board }, as: session });
    assert.equal((await call(`/api/games/${code}`)).status, 200);
    assert.equal((await call(`/api/people/${id}`, { method: 'PUT', body: { allowed: false } })).status, 200);
    assert.equal((await call('/api/boards', { as: session })).status, 401);
    assert.equal((await call(`/api/games/${code}`)).status, 404); // their game ended
    assert.deepEqual(await signIn('rude', await link()), { to: '/?problem=removed', session: '' });
    await call(`/api/people/${id}`, { method: 'PUT', body: { allowed: true } });
    assert.equal((await call('/api/boards', { as: session })).boards.length, 1);
  });
  it('is only for admins to see and change', async () => {
    const { session } = await signIn('curious', await link());
    const { id } = await find('curious');
    for (const as of [session, '']) {
      const refused = as ? 403 : 401;
      assert.equal((await call('/api/people', { as })).status, refused);
      assert.equal((await call('/api/invite', { method: 'POST', body: {}, as })).status, refused);
      assert.equal((await call(`/api/people/${id}`, { method: 'PUT', body: { allowed: true }, as })).status, refused);
    }
    assert.equal((await call('/api/me')).admin, true);
  });
  it('tells the page whether it still works', async () => {
    const opened = async (url) => call('/api/me', { as: (await fetch(url)).headers.getSetCookie()[0].split(';')[0] });
    assert.equal((await opened(await link())).invited, true);
    assert.equal((await opened(`${site}/invite/wrong`)).invited, undefined);
  });
});

describe('uploads', () => {
  it('are saved, served in parts, and limited', async () => {
    const saved = await call('/api/media', { method: 'POST', body: PNG });
    assert.deepEqual([saved.status, saved.kind], [201, 'image']);
    const url = `${site}/media/${saved.file}`;
    const whole = await fetch(url);
    assert.deepEqual([whole.status, whole.headers.get('content-type'), Buffer.from(await whole.arrayBuffer()).equals(PNG)], [200, 'image/png', true]);
    const part = await fetch(url, { headers: { range: 'bytes=8-11' } });
    assert.deepEqual([part.status, part.headers.get('content-range'), (await part.arrayBuffer()).byteLength], [206, `bytes 8-11/${PNG.length}`, 4]);
    assert.equal((await fetch(url, { headers: { range: 'bytes=9999-' } })).status, 416);
    assert.equal((await call('/api/media', { method: 'POST', body: Buffer.alloc(6000, 1) })).status, 413);
    assert.equal((await call('/api/media', { method: 'POST', body: Buffer.from('<svg onload="alert(1)">'.repeat(9)) })).status, 415);
    assert.equal((await call('/api/media', { method: 'POST', body: PNG, as: '' })).status, 401);
    for (const path of ['/media/..%2fquiz.db', '/media/nope.png', '/server/app.js', '/..%2fserver%2fapp.js', '/shared/../package.json']) assert.equal((await fetch(site + path)).status, 404, path);
  });
  it('go away a day after nothing uses them', async () => {
    const { file } = await call('/api/media', { method: 'POST', body: PNG });
    const kept = await call('/api/media', { method: 'POST', body: PNG });
    const id = await makeBoard();
    const { board, version } = await call(`/api/boards/${id}`);
    board.rounds[0].categories[0].clues[0].question = { layout: 'image', text: '', media: { kind: 'image', file: kept.file } };
    await call(`/api/boards/${id}`, { method: 'PUT', body: { board, version } });
    await media.tidy();
    assert.equal((await fetch(`${site}/media/${file}`)).status, 200); // still new
    await media.tidy(Date.now() + 25 * 3600_000);
    assert.deepEqual([(await fetch(`${site}/media/${file}`)).status, (await fetch(`${site}/media/${kept.file}`)).status], [404, 200]);
    // Taken off the board now, an old picture still has a day, so undo can bring it back
    board.rounds[0].categories[0].clues[0].question = { layout: 'text', text: '', media: null };
    await call(`/api/boards/${id}`, { method: 'PUT', body: { board, version: version + 1 } });
    await media.tidy(Date.now() + 26 * 3600_000);
    await media.tidy(Date.now() + 49 * 3600_000);
    assert.equal((await fetch(`${site}/media/${kept.file}`)).status, 200);
    await media.tidy(Date.now() + 51 * 3600_000);
    assert.equal((await fetch(`${site}/media/${kept.file}`)).status, 404);
  });
  it('are known by their contents', () => {
    const head = (text) => Buffer.concat([Buffer.from(text, 'latin1'), Buffer.alloc(60)]);
    for (const [text, is] of [['\xff\xd8\xff\xe0', 'jpg'], ['GIF89a', 'gif'], ['RIFF0000WEBP', 'webp'], ['RIFF0000WAVE', 'wav'], ['ID3', 'mp3'], ['\xff\xfb\x90', 'mp3'], ['OggS', 'ogg'], ['0000ftypisom', 'mp4'], ['0000ftypM4A ', 'm4a'], ['0000ftypheic', null], ['\x1aE\xdf\xa3....webm', 'webm'], ['MZ', null], ['<html>', null]]) assert.equal(sniff(head(text)), is, text);
  });
});

it('refuses to start with unsafe settings', () => {
  const google = { GOOGLE_CLIENT_ID: 'x', GOOGLE_CLIENT_SECRET: 'y' };
  assert.throws(() => readConfig({ PUBLIC_URL: 'https://quiz.example' }), /GOOGLE_CLIENT_ID/);
  assert.throws(() => readConfig({ PUBLIC_URL: 'https://quiz.example', ...google }), /ALLOWED_EMAILS/);
  assert.throws(() => readConfig({ PUBLIC_URL: 'https://quiz.example', ...google, ALLOWED_EMAILS: 'a@x.com', DEV_LOGIN: '1' }), /DEV_LOGIN/);
  assert.throws(() => readConfig({ PUBLIC_URL: 'http://quiz.example', ...google }), /https/);
  assert.ok(readConfig({ PUBLIC_URL: 'https://quiz.example', ...google, ALLOWED_EMAILS: 'A@x.com' }).allowedEmails.has('a@x.com'));
});
