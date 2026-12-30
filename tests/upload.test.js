// Sending a file again when it's cut off on the way.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { it } from 'node:test';

registerHooks({ resolve: (name, context, next) => next(name.startsWith('/shared/') ? new URL(`..${name}`, import.meta.url).href : name, context) });
const { copiedPicture, upload, WAITS } = await import('../site/lib/upload.js');

const GOOD = [201, '{"kind":"image","file":"a.png"}'];
/** Uploads against these replies, one per try, without waiting. Gives { result or error, tries }. */
async function run(t, replies, options) {
  let tries = 0;
  t.mock.method(globalThis, 'setTimeout', (done) => { queueMicrotask(done); });
  globalThis.XMLHttpRequest = class {
    upload = {};
    open() {}
    abort() { this.onabort(); }
    send() { const [status, text] = replies[Math.min(tries++, replies.length - 1)]; Object.assign(this, { status, responseText: text }); queueMicrotask(() => (status ? this.onload() : this.onerror())); }
  };
  try { return { result: await upload({ size: 10 }, options), tries }; } catch (error) { return { error: error.message, tries }; } finally { delete globalThis.XMLHttpRequest; }
}
it('an upload that is cut off, or meets an earlier one, is sent again', async (t) => {
  let waits = 0;
  assert.deepEqual(await run(t, [[502, '<html>Bad gateway</html>'], [429, '{"error":"Wait for your other upload to finish."}'], [0, ''], GOOD], { again: () => { waits++; } }), { result: { kind: 'image', file: 'a.png' }, tries: 4 });
  assert.equal(waits, 3);
});
it('it gives up in the end, and at once on a file that will never do', async (t) => {
  assert.deepEqual(await run(t, [[502, '<html>']]), { error: 'The upload didn’t work (502).', tries: WAITS.length + 1 });
  assert.deepEqual(await run(t, [[415, '{"error":"That kind of file doesn’t work here."}']]), { error: 'That kind of file doesn’t work here.', tries: 1 });
});
it('stopping it stops the tries too', async (t) => {
  const stop = new AbortController();
  assert.deepEqual(await run(t, [[502, '']], { signal: stop.signal, again: () => stop.abort() }), { result: null, tries: 1 });
});

it('a Paste button finds the copied picture, and says what’s wrong when there’s none', async () => {
  const thing = (...types) => ({ types, getType: async (type) => type });
  const board = (...things) => ({ read: async () => things });
  assert.equal(await copiedPicture(board(thing('text/plain'), thing('text/html', 'image/png'))), 'image/png');
  await assert.rejects(copiedPicture(board(thing('text/plain'), thing('image/svg+xml'))), /no picture/);
  await assert.rejects(copiedPicture({ read: async () => { throw Object.assign(new Error('no'), { name: 'NotAllowedError' }); } }), /Allow it/);
  await assert.rejects(copiedPicture({}), /Ctrl\+V/);
});
