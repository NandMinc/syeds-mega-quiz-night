// Uploads: what kind of file it really is, saving it, and sending it back (in parts, which video and Safari need).
import { randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, mkdirSync } from 'node:fs';
import { rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { FILE } from '../shared/board.js';
import { problem } from './problem.js';

export const MAX_FILE = 50e6; // Cloudflare's own limit is 100 MB
const TYPES = {
  png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac',
  mp4: 'video/mp4', webm: 'video/webm',
};

/** The extension for a file's first bytes, or null. Its name and claimed type aren't trusted, and SVG isn't allowed: it can hold scripts. */
export function sniff(bytes) {
  const at = (from, text) => bytes.subarray(from, from + text.length).toString('latin1') === text;
  if (at(0, '\x89PNG\r\n\x1a\n')) return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (at(0, 'GIF8')) return 'gif';
  if (at(0, 'RIFF')) return at(8, 'WEBP') ? 'webp' : at(8, 'WAVE') ? 'wav' : null;
  if (at(4, 'ftyp')) return at(8, 'avif') || at(8, 'avis') ? 'avif' : at(8, 'M4A') || at(8, 'M4B') ? 'm4a' : at(8, 'heic') || at(8, 'heix') || at(8, 'mif1') || at(8, 'qt') ? null : 'mp4';
  if (at(0, 'ID3') || (bytes[0] === 0xff && (bytes[1] & 0xe6) === 0xe2)) return 'mp3';
  if (at(0, 'OggS')) return 'ogg';
  if (at(0, 'fLaC')) return 'flac';
  if (at(0, '\x1a\x45\xdf\xa3')) return bytes.includes('webm') ? 'webm' : null;
  return null;
}
const kindOf = (extension) => TYPES[extension].split('/')[0];

export function makeMedia(dir, store, quota) {
  const parts = join(dir, 'unfinished');
  mkdirSync(parts, { recursive: true });
  const busy = new Set(); // one upload at a time per person
  let unusedSince = new Map(); // file → when it was first seen unused
  const coming = new Map(); // person → bytes on their way, as players' pictures count for their host, and the quota can't be raced

  return {
    /** `who` sends it, if that isn't its owner. `most` is the largest it may be, and `only` the kind it has to be. */
    async save(user, request, { who = user, most = MAX_FILE, only = null } = {}) {
      if (busy.has(who)) throw problem('Wait for your other upload to finish.', 429);
      busy.add(who);
      const onTheWay = coming.get(user) ?? 0;
      let reserved = 0;
      const part = join(parts, randomBytes(12).toString('hex'));
      let out;
      try {
        const room = Math.min(most, quota - store.mediaBytes(user) - onTheWay);
        const tooBig = () => problem(room < most ? (who === user ? 'Your upload space is full. Delete boards you no longer need.' : 'The host’s upload space is full.') : `That file is too big. The most is ${most / 1e6} MB.`, 413);
        if (Number(request.headers['content-length']) > room || room <= 0) throw tooBig();
        reserved = Number(request.headers['content-length']) || room;
        coming.set(user, onTheWay + reserved);
        let [size, extension] = [0, null];
        let start = Buffer.alloc(0);
        out = createWriteStream(part);
        const failed = new Promise((_, reject) => { out.on('error', reject); });
        failed.catch(() => {});
        for await (const chunk of request) {
          size += chunk.length;
          if (size > room) throw tooBig();
          if (!extension) {
            start = Buffer.concat([start, chunk]);
            if (start.length >= 64) {
              extension = sniff(start);
              if (!extension) throw problem('That kind of file doesn’t work here. Use PNG, JPG, GIF, WebP, MP3, WAV, OGG, M4A, MP4 or WebM.', 415);
              if (only && kindOf(extension) !== only) throw problem('Only pictures can be sent in.', 415);
            }
          }
          if (!out.write(chunk)) await Promise.race([new Promise((done) => { out.once('drain', done); }), failed]);
        }
        if (!extension) throw problem('That file is empty or broken.');
        await Promise.race([new Promise((done) => { out.end(done); }), failed]);
        const file = `${randomBytes(16).toString('base64url')}.${extension}`;
        await rename(part, join(dir, file));
        store.addMedia(user, file, size);
        return { kind: kindOf(extension), file };
      } finally {
        busy.delete(who);
        if (reserved) { const left = coming.get(user) - reserved; if (left > 0) coming.set(user, left); else coming.delete(user); }
        if (out && !out.closed) await new Promise((done) => { out.once('close', done); out.destroy(); });
        await rm(part, { force: true });
      }
    },

    /** Anyone may load a file, as players have no account, but its name can't be guessed. */
    async send(file, request, response, headers) {
      const type = FILE.test(file) && TYPES[file.split('.')[1]];
      if (!type) throw problem('Not found.', 404);
      const path = join(dir, file);
      const { size } = await stat(path).catch(() => { throw problem('Not found.', 404); });
      const all = { ...headers, 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=31536000, immutable' };
      const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? '') ?? [];
      let [start, end] = [0, size - 1];
      if (from || to) {
        start = from ? Number(from) : Math.max(0, size - Number(to));
        if (from && to) end = Math.min(end, Number(to));
        if (start > end) return response.writeHead(416, { ...all, 'Content-Range': `bytes */${size}` }).end();
        all['Content-Range'] = `bytes ${start}-${end}/${size}`;
      }
      response.writeHead(from || to ? 206 : 200, { ...all, 'Content-Length': end - start + 1 });
      if (request.method === 'HEAD') return response.end();
      const stream = createReadStream(path, { start, end });
      stream.on('error', () => response.destroy());
      response.on('close', () => stream.destroy());
      stream.pipe(response);
    },

    /**
     * Removes uploads nothing has used for a day. What was taken off a board today can still come back with undo, however old it is.
     * A restart starts the day again.
     */
    async tidy(now = Date.now()) {
      const unused = store.unusedMedia(now + 1);
      unusedSince = new Map(unused.map((file) => [file, unusedSince.get(file) ?? now]));
      for (const [file, since] of unusedSince) {
        if (now - since < 24 * 3600_000) continue;
        unusedSince.delete(file);
        await rm(join(dir, file), { force: true });
        store.forgetMedia(file);
      }
    },
  };
}
