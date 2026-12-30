// Sending a picture, sound or video to the server.
import { readYouTube } from '/shared/board.js';
import { api } from './dom.js';

export const ACCEPT = { image: 'image/png,image/jpeg,image/gif,image/webp,image/avif', audio: 'audio/*,.mp3,.wav,.ogg,.m4a,.flac', video: 'video/mp4,video/webm' };
const MAX_MB = 50;

/** Media from a YouTube link, or from a link to a file, which the server fetches and keeps. */
export async function fromLink(text) {
  const found = readYouTube(text);
  if (found) return { kind: 'youtube', ...found, end: 0 };
  const { kind, file } = await api('/api/media/link', { method: 'POST', body: { url: text.trim() } });
  return { kind, file };
}

/** The picture that was copied last, for a Paste button. The browser may ask first. */
export async function copiedPicture(clipboard = navigator.clipboard) {
  if (!clipboard?.read) throw new Error('Your browser doesn’t let a button paste. Click the name and press Ctrl+V instead.');
  const things = await clipboard.read().catch((error) => { throw new Error(error.name === 'NotAllowedError' ? 'Your browser didn’t let the site paste. Allow it, or click the name and press Ctrl+V.' : 'The clipboard couldn’t be read. Copy the picture again.'); });
  for (const thing of things) { const type = thing.types.find((x) => x.startsWith('image/') && ACCEPT.image.includes(x)); if (type) return thing.getType(type); }
  throw new Error('There’s no picture on the clipboard. Copy one first.');
}

const openPicture = (blob) => createImageBitmap(blob).catch(() => { throw new Error('Your browser can’t open that picture. Try a screenshot, PNG or JPG.'); });
async function post(path, key, body) {
  const response = await fetch(path, { method: 'POST', headers: { 'X-Player': key }, body });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error ?? 'The picture didn’t get through.');
  return result.file;
}

const FACE = 256; // pixels, wide and high
const MAX_GIF = 2e6;
/** A player's own picture: the middle square, small. A GIF that isn't too big stays as it is, so it keeps moving. */
export async function shrinkFace(blob) {
  const bitmap = await openPicture(blob);
  if (blob.type === 'image/gif' && blob.size <= MAX_GIF) { bitmap.close(); return blob; }
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = Object.assign(document.createElement('canvas'), { width: FACE, height: FACE });
  const pen = canvas.getContext('2d');
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, FACE, FACE);
  bitmap.close();
  return new Promise((done) => { canvas.toBlob(done, 'image/webp', 0.86); }); // a PNG where the browser can't make WebP
}
export const sendFace = (code, key, blob) => post(`/api/games/${code}/face`, key, blob);

/**
 * A picture a player sends in, for a question that asks for one. It's redrawn smaller first, which is quicker and leaves out what a
 * photo says about where it was taken. Resolves to the file's name.
 */
export async function sendPicture(code, key, blob) {
  const bitmap = await openPicture(blob);
  const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(bitmap.width * scale)), height: Math.max(1, Math.round(bitmap.height * scale)) });
  const pen = canvas.getContext('2d');
  pen.fillStyle = '#fff'; // a JPG can't be see-through
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const body = await new Promise((done) => { canvas.toBlob(done, 'image/jpeg', 0.86); });
  return post(`/api/games/${code}/picture`, key, body);
}

export const WAITS = [1, 2, 4, 8, 15, 20]; // seconds before each new try
/** Whether sending again may help: no reply, one from the network in between, or an earlier try the server hasn't given up on yet. */
export const mayPass = (status, said) => status === 0 || status === 429 || status >= 500 || (status !== 201 && !said);

function sendOnce(file, progress, signal) {
  return new Promise((done) => {
    const request = new XMLHttpRequest(); // fetch can't tell how far an upload is
    const stop = () => request.abort();
    const end = (result) => { signal?.removeEventListener('abort', stop); done(result); };
    request.open('POST', '/api/media');
    request.upload.onprogress = (e) => { if (e.lengthComputable) progress(Math.round((e.loaded / e.total) * 100)); };
    request.onload = () => {
      let result = {};
      try { result = JSON.parse(request.responseText) ?? {}; } catch { /* a page from the network in between */ }
      end({ status: request.status, result });
    };
    request.onerror = () => end({ status: 0, result: {} });
    request.onabort = () => end(null);
    signal?.addEventListener('abort', stop);
    if (signal?.aborted) end(null); else request.send(file);
  });
}
const pause = (seconds, signal) => new Promise((done) => {
  const timer = setTimeout(done, seconds * 1000);
  signal?.addEventListener('abort', () => { clearTimeout(timer); done(); }, { once: true });
});

/**
 * Resolves to { kind, file }, or to null when stopped through `signal`. `progress` gets a percentage. An upload that gets cut off is
 * sent again a few times; `again` is called before each wait.
 */
export async function upload(file, { progress = () => {}, again = () => {}, signal } = {}) {
  if (file.size > MAX_MB * 1e6) throw new Error(`That file is too big. The most is ${MAX_MB} MB.`);
  for (let tries = 0; ; tries++) {
    const got = await sendOnce(file, progress, signal);
    if (!got || signal?.aborted) return null;
    const { status, result } = got;
    if (status === 201 && result.file) return { kind: result.kind, file: result.file };
    if (tries >= WAITS.length || !mayPass(status, result.error)) throw new Error(result.error ?? (status ? `The upload didn’t work (${status}).` : 'The upload didn’t work. Check your connection.'));
    again();
    await pause(WAITS[tries], signal);
    if (signal?.aborted) return null;
  }
}
