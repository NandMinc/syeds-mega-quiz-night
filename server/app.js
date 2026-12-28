// The web side: pages, sign-in, the API for boards and uploads, and the WebSocket that games run over.
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { cleanBoard, emptyBoard, isPlayable, stepsToPlay } from '../shared/board.js';
import * as google from './google.js';
import { fetchPublic } from './link.js';
import { problem } from './problem.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const MAX_BOARDS = 200;
const MAX_BOARD = 4e6;
const MAX_DECK = 300e6; // a Google Slides file, which only passes through
const MAX_MEMBERS = 100; // if the invite link gets around, the uploads still can't fill the disk
const MAX_MESSAGE = 16_384; // bytes, with room for the longest answer in any alphabet: past this the connection drops
const SHARED = new Set(['/shared/board.js', '/shared/cards.js', '/shared/free.js']); // the only files outside site/ that pages may load
const files = new Map(); // path → { stamp, body, tag }

async function load(path) {
  const { mtimeMs, size } = await stat(path);
  const stamp = `${mtimeMs} ${size}`;
  if (files.get(path)?.stamp !== stamp) {
    const body = await readFile(path);
    files.set(path, { stamp, body, tag: `"${createHash('sha256').update(body).digest('base64url').slice(0, 22)}"` });
  }
  return files.get(path);
}
async function readJson(request, most = 1e6) {
  const parts = [];
  let size = 0;
  for await (const part of request) {
    size += part.length;
    if (size > most) throw problem('Too much data.', 413);
    parts.push(part);
  }
  try {
    const value = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch { /* refused below */ }
  throw problem("That isn't JSON.");
}
const readCookie = (request, name) => new RegExp(`(?:^|;\\s*)${name}=([\\w.-]+)`).exec(request.headers.cookie ?? '')?.[1] ?? '';
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function createApp({ config, store, media, rooms }) {
  const socket = config.origin.replace(/^http/, 'ws'); // older Safari doesn't count it as 'self'
  const fetching = new Set(); // people the server is getting something for
  async function oneAtATime(user, work) {
    if (fetching.has(user)) throw problem('Wait for your other link to finish.', 429);
    fetching.add(user);
    try { return await work(); } finally { fetching.delete(user); }
  }
  const HEADERS = {
    'Content-Security-Policy': `default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' ${socket}; frame-src 'self' https://www.youtube-nocookie.com; object-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'`,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin', // YouTube refuses to play without knowing the site
  };
  const redirectUri = `${config.origin}/auth/google/callback`;
  const setCookie = (name, value, seconds) => `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; SameSite=Lax${config.secure ? '; Secure' : ''}`;
  const isAdmin = (email) => (config.devLogin && email === 'dev@localhost') || config.allowedEmails.has(email);
  /** Looked up each time, so taking someone off the list works at once. */
  function person(request) {
    const user = store.userBySession(readCookie(request, 'session'));
    if (!user) return null;
    const admin = isAdmin(user.email);
    return admin || user.allowed === 1 ? { id: user.id, email: user.email, admin } : null;
  }
  const inviteLink = () => `${config.origin}/invite/${store.invite()}`;
  const isInvited = (request) => same(readCookie(request, 'invite'), store.invite());

  async function api(request, response, path, json) {
    const { method } = request;
    if (method !== 'GET' && request.headers.origin !== config.origin) throw problem('Not from this site.', 403);
    const is = (m, pattern) => (method === m ? pattern.exec(path) : null);
    let match;

    if (is('GET', /^\/api\/me$/)) {
      const me = person(request);
      return json({ user: me?.email ?? null, google: config.google !== null, dev: config.devLogin, admin: me?.admin || undefined, invited: (!me && isInvited(request)) || undefined });
    }
    if ((match = is('GET', /^\/api\/games\/([A-Za-z]{4})$/))) return json(rooms.about(match[1]));

    if ((match = is('POST', /^\/api\/games\/([A-Za-z]{4})\/picture$/))) return json(await rooms.picture(match[1], request.headers['x-player'], request, media), 201);
    if ((match = is('POST', /^\/api\/games\/([A-Za-z]{4})\/face$/))) return json(await rooms.face(match[1], request.headers['x-player'], request, media), 201);

    const user = person(request);
    if (!user) throw problem('Sign in first.', 401);
    if (/^\/api\/(people|invite)(\/|$)/.test(path)) {
      if (!user.admin) throw problem('Only the site’s admins can do that.', 403);
      if (is('GET', /^\/api\/people$/)) return json({ link: inviteLink(), people: store.members().filter((m) => !isAdmin(m.email)) });
      if (is('POST', /^\/api\/invite$/)) { store.newInvite(); return json({ link: inviteLink() }); }
      if ((match = is('PUT', /^\/api\/people\/([\w-]{16})$/))) {
        const [, id] = match;
        const { allowed } = await readJson(request);
        if (typeof allowed !== 'boolean') throw problem('Say whether they may make boards.');
        if (!store.setMember(id, allowed)) throw problem('That person is gone.', 404);
        if (!allowed) for (const { code } of rooms.hostedBy(id, true)) rooms.end(code, id); // a host's page stays connected otherwise
        return json({});
      }
      throw problem('Not found.', 404);
    }
    if (is('GET', /^\/api\/boards$/)) {
      return json({
        games: rooms.hostedBy(user.id),
        boards: store.boards(user.id).map(({ id, title, changed, games, board }) => {
          const [{ categories }] = board.rounds;
          const all = board.rounds.flatMap((r) => r.categories.flatMap((c) => c.clues));
          return { id, title, changed, games, categories: categories.map((c) => c.name), colors: categories.map((c, n) => c.color ?? n), rows: categories[0].clues.length, filled: categories.map((c) => c.clues.map(isPlayable)), boards: board.rounds.length, written: all.filter(isPlayable).length, questions: all.length, final: stepsToPlay(board.final).length > 0 };
        }),
      });
    }
    if (is('POST', /^\/api\/boards$/)) {
      if (store.countBoards(user.id) >= MAX_BOARDS) throw problem(`You have ${MAX_BOARDS} boards. Delete one first.`, 409);
      const { copy } = await readJson(request);
      let board = emptyBoard();
      if (copy !== undefined) {
        board = store.board(user.id, String(copy))?.board;
        if (!board) throw problem('That board is gone.', 404);
        board.title = `${board.title.slice(0, 73)} (copy)`;
      }
      return json({ id: store.addBoard(user.id, board) }, 201);
    }
    if ((match = /^\/api\/boards\/([\w-]{16})$/.exec(path))) {
      const [, id] = match;
      if (method === 'GET') {
        const found = store.board(user.id, id);
        if (!found) throw problem('That board is gone.', 404);
        return json(found);
      }
      if (method === 'PUT') {
        const body = await readJson(request, MAX_BOARD);
        const version = store.saveBoard(user.id, id, Number(body.version), cleanBoard(body.board));
        if (version === null) throw store.board(user.id, id) ? problem('This board was changed in another tab or on another device.', 409) : problem('That board is gone.', 404);
        return json({ version });
      }
      if (method === 'DELETE') {
        if (!store.deleteBoard(user.id, id)) throw problem('That board is gone.', 404);
        return json({});
      }
    }
    if ((match = is('GET', /^\/api\/boards\/([\w-]{16})\/results$/))) return json({ results: store.results(user.id, match[1]) });
    if ((match = is('DELETE', /^\/api\/results\/([\w-]{36})$/))) {
      if (!store.deleteResult(user.id, match[1])) throw problem('That game is gone.', 404);
      return json({});
    }
    if (is('POST', /^\/api\/media$/)) return json(await media.save(user.id, request), 201);
    if (is('POST', /^\/api\/media\/link$/)) {
      const { url } = await readJson(request);
      return json(await oneAtATime(user.id, async () => media.save(user.id, await fetchPublic(url))), 201);
    }
    if ((match = is('GET', /^\/api\/google-slides\/([\w-]{20,100})$/))) {
      return oneAtATime(user.id, async () => {
        const deck = await fetchPublic(`https://docs.google.com/presentation/d/${match[1]}/export/pptx`, (host) => host === 'docs.google.com' || host.endsWith('.googleusercontent.com'));
        if (!/presentationml/.test(deck.headers['content-type'] ?? '')) { deck.destroy(); throw problem('Google didn’t give those slides. Share them so that anyone with the link can view, or download them as PowerPoint and drop the file here.'); }
        response.writeHead(200, { ...HEADERS, 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' });
        let size = 0;
        await pipeline(deck, async function* (chunks) { for await (const chunk of chunks) { size += chunk.length; if (size > MAX_DECK) throw new Error('too big'); yield chunk; } }, response, { signal: AbortSignal.timeout(300_000) }).catch(() => {});
      });
    }
    if (is('POST', /^\/api\/games$/)) {
      const { board: id, trial } = await readJson(request);
      const found = store.board(user.id, String(id));
      if (!found) throw problem('That board is gone.', 404);
      if (!found.board.rounds.some((r) => r.categories.some((c) => c.clues.some(isPlayable)))) throw problem('Write at least one question first.');
      return json({ code: rooms.create(user.id, found.board, found.id, trial === true) }, 201);
    }
    if ((match = is('DELETE', /^\/api\/games\/([A-Za-z]{4})$/))) { rooms.end(match[1], user.id); return json({}); }
    throw problem('Not found.', 404);
  }

  async function auth(request, response, url) {
    const go = (to, ...cookies) => response.writeHead(302, { ...HEADERS, Location: to, 'Cache-Control': 'no-store', ...(cookies.length ? { 'Set-Cookie': cookies } : {}) }).end();
    const enter = (subject, email) => {
      const refuse = (why) => go(`/?problem=${why}`, setCookie('login', '', 0));
      if (!isAdmin(email)) {
        const membership = store.membership(subject);
        if (membership === 0) return refuse('removed');
        if (membership === null) {
          if (!isInvited(request)) return refuse('not-invited');
          if (store.countMembers() >= MAX_MEMBERS) return refuse('full');
          store.addMember(subject, email);
        }
      }
      return go('/', setCookie('session', store.signIn(subject, email), 60 * 24 * 3600), setCookie('login', '', 0), setCookie('invite', '', 0));
    };
    if (request.method === 'POST' && url.pathname === '/auth/logout') {
      if (request.headers.origin !== config.origin) throw problem('Not from this site.', 403);
      store.signOut(readCookie(request, 'session'));
      return response.writeHead(204, { ...HEADERS, 'Set-Cookie': setCookie('session', '', 0) }).end();
    }
    if (request.method !== 'GET') throw problem('Not allowed.', 405);
    if (url.pathname === '/auth/dev' && config.devLogin) return enter('dev', 'dev@localhost');
    if (url.pathname === '/auth/google' && config.google) {
      const login = google.startLogin(config.google, redirectUri);
      return go(login.url, setCookie('login', `${login.state}.${login.verifier}`, 600));
    }
    if (url.pathname === '/auth/google/callback' && config.google) {
      const [state = '', verifier = ''] = readCookie(request, 'login').split('.');
      const code = url.searchParams.get('code');
      if (!code || !state || !same(state, url.searchParams.get('state') ?? '')) return go('/?problem=sign-in', setCookie('login', '', 0));
      try {
        const { subject, email } = await google.finishLogin(config.google, redirectUri, code, verifier);
        return enter(subject, email);
      } catch (error) {
        console.error(error.message);
        return go('/?problem=sign-in', setCookie('login', '', 0));
      }
    }
    throw problem('Not found.', 404);
  }

  const server = createServer(async (request, response) => {
    const send = (status, body, type, extra) => response.writeHead(status, { ...HEADERS, 'Cache-Control': 'no-cache', 'Content-Type': type, ...extra }).end(body);
    const json = (value, status = 200) => send(status, JSON.stringify(value), 'application/json', { 'Cache-Control': 'no-store' });
    try {
      const url = new URL(request.url, config.origin);
      const path = url.pathname;
      if (path === '/healthz') return send(200, 'ok', 'text/plain');
      if (path.startsWith('/api/')) return await api(request, response, path, json);
      if (path.startsWith('/auth/')) return await auth(request, response, url);
      if (request.method !== 'GET' && request.method !== 'HEAD') throw problem('Not allowed.', 405);
      if (path.startsWith('/media/')) return await media.send(path.slice(7), request, response, HEADERS);

      const invite = /^\/invite\/([\w-]{1,64})$/.exec(path);
      // Kept in a cookie until they're back from Google. An old link clears it, so the page can say so.
      if (invite) response.setHeader('Set-Cookie', same(invite[1], store.invite()) ? setCookie('invite', invite[1], 3600) : setCookie('invite', '', 0));
      const page = path === '/' || invite || /^\/([A-Za-z]{4}|host\/[A-Za-z]{4}|edit\/[\w-]{16})$/.test(path);
      const folder = SHARED.has(path) ? ROOT : join(ROOT, 'site');
      const file = join(folder, page ? 'index.html' : normalize(decodeURIComponent(path)));
      if (!file.startsWith(folder + (folder.endsWith(sep) ? '' : sep)) || !TYPES[extname(file)]) throw problem('Not found.', 404);
      const { body, tag } = await load(file);
      const had = (request.headers['if-none-match'] ?? '').split(',').map((t) => t.trim().replace(/^W\//, ''));
      if (had.includes(tag)) return response.writeHead(304, { ...HEADERS, 'Cache-Control': 'no-cache', ETag: tag }).end();
      return send(200, body, TYPES[extname(file)], { ETag: tag });
    } catch (error) {
      if (response.headersSent) return response.destroy();
      if (error.code === 'ENOENT' || error.code === 'EISDIR' || error instanceof URIError) return json({ error: 'Not found.' }, 404);
      if (!error.expected) console.error(error);
      if (error.status === 413 || error.status === 415) response.setHeader('Connection', 'close'); // the rest of an upload isn't wanted
      return json({ error: error.expected ? error.message : 'Something went wrong on the server.' }, error.expected ? error.status : 500);
    }
  });

  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE, perMessageDeflate: false });
  server.on('upgrade', (request, raw, head) => {
    raw.on('error', () => raw.destroy());
    const url = new URL(request.url, config.origin);
    // Browsers always say which site opens a WebSocket, and cookies go along, so other sites have to be kept out here
    if (url.pathname !== '/live' || request.headers.origin !== config.origin) return raw.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    sockets.handleUpgrade(request, raw, head, (ws) => {
      const send = (message) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message)); };
      ws.on('error', () => ws.terminate());
      raw.setNoDelay(true);
      let page;
      try {
        const wantsHost = url.searchParams.get('role') === 'host';
        const user = wantsHost ? person(request) : null;
        if (wantsHost && !user) throw problem('Sign in first.', 401);
        page = rooms.connect(url.searchParams.get('code'), { host: user?.id ?? null, send, end: () => ws.close() });
      } catch (error) {
        if (!error.expected) console.error(error);
        send({ t: 'refused', message: error.expected ? error.message : 'Something went wrong on the server.' });
        return ws.close();
      }
      ws.on('message', (data, binary) => {
        let message = null;
        if (!binary) try { message = JSON.parse(data.toString()); } catch { /* refused as null */ }
        page.receive(message);
      });
      ws.on('close', page.gone);
    });
  });
  server.on('close', () => sockets.close());
  return server;
}
