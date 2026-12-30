// One slide, the same in the editor's preview, on the host's page and for players. Sizes are relative to the slide itself.
import { h } from './dom.js';
import { makeFree } from './free.js';

const YOUTUBE = 'https://www.youtube-nocookie.com';
const LONGEST_LOAD = 4500;
const quiet = new URLSearchParams(location.search).has('test'); // the player in a practice game, next to the host who has the sound
let volume = quiet ? 0 : Number(localStorage.getItem('volume') ?? 0.8);
const showing = new Set();
export const getVolume = () => volume;
export function setVolume(value) {
  volume = value;
  if (!quiet) localStorage.setItem('volume', value);
  for (const slide of showing) slide.volume();
}

const once = (el, event) => new Promise((done) => { el.addEventListener(event, done, { once: true }); });
const textSize = (text) => { const n = text.length + (text.split('\n').length - 1) * 25; return n <= 40 ? 'xl' : n <= 110 ? 'l' : n <= 240 ? 'm' : n <= 700 ? 's' : 'xs'; };
/** A long list of short lines goes in columns, so all of it is on the slide at once. */
function setColumns(text, words) {
  const lines = words.trim().split('\n');
  const columns = lines.length > 15 && lines.every((x) => x.length <= 28) ? (lines.length <= 44 ? 2 : 3) : 1;
  text.style.columnCount = columns > 1 ? columns : '';
  if (columns > 1) text.dataset.size = lines.length <= 30 ? 's' : 'xs';
}

/**
 * `controls` shows the player's own buttons, for the editor. Otherwise `follow` keeps it where everyone else is.
 * Returns { el, ready, update, follow, destroy }.
 */
export function makeSlide(slide, { controls = false } = {}) {
  if (slide.layout === 'free') return makeFree(slide, (media) => makeMedia(media, controls));
  const text = h('div.slide-text');
  const setText = (words) => { text.textContent = words; text.dataset.size = textSize(words); if (!slide.media) setColumns(text, words); el.classList.toggle('no-text', !words.trim()); };
  const el = h('div.slide', { class: `layout-${slide.layout}` });
  const player = slide.media && makeMedia(slide.media, controls);
  setText(slide.text);
  if (player) el.append(h('div.slide-media', { class: `kind-${slide.media.sound ? 'audio' : slide.media.kind}` }, player.el));
  else if (slide.layout !== 'text') el.classList.add('no-media');
  el.append(text);
  return {
    el, follow: player?.follow ?? (() => {}), ready: player?.ready ?? Promise.resolve(),
    update: (next) => setText(next.text),
    destroy() { player?.destroy(); el.remove(); },
  };
}

/** One picture, sound or video. Returns { el, ready, follow, destroy }. */
function makeMedia(media, controls) {
  const player = makePlayer(media, controls);
  let wanted = null;
  let timer;
  /** `media` is { playing, pos, at }, on the clock `now` reads: at the moment `at`, everyone is at `pos` seconds. */
  function follow(media, now) {
    if (!player.play) return;
    wanted = media;
    clearTimeout(timer);
    if (!media) return;
    const wait = media.at - now();
    if (media.playing && wait > 0) { player.hold(media.pos); timer = setTimeout(() => follow(wanted, now), wait); return; }
    if (!media.playing) { player.pause(media.pos); return; }
    player.play(media.pos + (now() - media.at) / 1000);
    timer = setTimeout(() => follow(wanted, now), 1000);
  }
  showing.add(player);
  return {
    el: player.el, follow,
    ready: Promise.race([player.ready, new Promise((done) => { setTimeout(done, LONGEST_LOAD); })]),
    destroy() { clearTimeout(timer); showing.delete(player); player.destroy?.(); },
  };
}

const bars = () => h('div.record', { 'aria-hidden': 'true' }, Array.from({ length: 7 }, () => h('span')));
function makePlayer(media, controls) {
  if (media.kind === 'youtube') return youTube(media, controls);
  const src = `/media/${media.file}`;
  if (media.kind === 'image') {
    const img = h('img', { src, alt: '', draggable: false });
    return { el: img, ready: img.decode().catch(() => {}), volume() {} };
  }
  const isVideo = media.kind === 'video' && !media.sound;
  const av = h(isVideo ? 'video' : 'audio', { src, preload: 'auto', controls, playsInline: true });
  av.volume = volume;
  const blocked = h('button.unblock', { hidden: true, onclick() { blocked.hidden = true; av.play().catch(() => {}); } }, 'Tap to turn on sound');
  const el = h('div.av', {}, isVideo ? av : [bars(), av], blocked);
  const seek = (to) => { if (Math.abs(av.currentTime - to) > 0.3 && !(av.duration <= to)) av.currentTime = to; };
  return {
    el,
    ready: Promise.race([once(av, 'canplaythrough'), once(av, 'error')]),
    hold(pos) { av.pause(); seek(pos); },
    play(pos) {
      if (av.duration <= pos) return;
      seek(pos);
      if (!av.paused) { blocked.hidden = true; el.classList.add('playing'); return; }
      av.play().then(() => { blocked.hidden = true; el.classList.add('playing'); }, (error) => { if (error.name === 'NotAllowedError') blocked.hidden = false; });
    },
    pause(pos) { av.pause(); seek(pos); blocked.hidden = true; el.classList.remove('playing'); },
    volume() { av.volume = volume; },
    destroy() { av.pause(); av.removeAttribute('src'); av.load(); },
  };
}

/** YouTube's own player, driven by messages so that none of its scripts run on this site. */
function youTube(media, controls) {
  const query = new URLSearchParams({ enablejsapi: 1, origin: location.origin, playsinline: 1, rel: 0, controls: controls ? 1 : 0, disablekb: controls ? 0 : 1, start: media.start, ...(media.end ? { end: media.end } : {}) });
  const frame = h('iframe', { src: `${YOUTUBE}/embed/${media.id}?${query}`, allow: 'autoplay; encrypted-media; picture-in-picture', title: 'Video', referrerPolicy: 'strict-origin-when-cross-origin' });
  // Only heard: the player is never seen. If the browser wants a tap on it first, the tap goes through it, onto a label of ours
  const el = h('div.av', { class: [controls ? '' : 'follows', media.sound ? 'only-sound' : ''].join(' ') }, media.sound && bars(), frame);
  const button = media.sound && h('button.unblock', { type: 'button', onclick: toggle });
  if (button) el.append(button);
  let loaded = false;
  const post = (data) => { if (loaded) frame.contentWindow?.postMessage(JSON.stringify(data), YOUTUBE); };
  const command = (func, ...args) => post({ event: 'command', func, args });
  const [ENDED, PLAYING, BUFFERING] = [0, 1, 3];
  let known = { state: -1, time: 0, at: 0 };
  let stuckSince = null;
  let ready;
  const isReady = new Promise((done) => { ready = done; });
  const needsTap = (on) => { el.classList.toggle('needs-tap', on); label(); };
  function label() {
    if (!button) return;
    const [stuck, on] = [el.classList.contains('needs-tap'), known.state === PLAYING || known.state === BUFFERING];
    button.hidden = !controls && !stuck;
    button.textContent = stuck ? 'Tap to turn on sound' : on ? 'Pause' : 'Play';
    el.classList.toggle('playing', known.state === PLAYING);
  }
  /** Play and pause in a preview, where nobody else is to be followed. */
  let patience;
  function toggle() {
    clearTimeout(patience);
    if (known.state === PLAYING || known.state === BUFFERING) return command('pauseVideo');
    if (known.state === ENDED) command('seekTo', media.start, true);
    command('playVideo');
    patience = setTimeout(() => { if (known.state !== PLAYING && known.state !== BUFFERING) needsTap(true); }, 3000);
  }
  function hear({ source, origin, data }) {
    if (source !== frame.contentWindow || origin !== YOUTUBE) return;
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (m.event === 'onReady' || m.event === 'initialDelivery') { command('setVolume', volume * 100); ready(); }
    if (m.info && typeof m.info === 'object') {
      if ('playerState' in m.info) { known.state = m.info.playerState; if (known.state === PLAYING) needsTap(false); else label(); }
      if ('currentTime' in m.info) Object.assign(known, { time: m.info.currentTime, at: performance.now() });
    }
  }
  addEventListener('message', hear);
  frame.addEventListener('load', () => { loaded = true; post({ event: 'listening', id: 1, channel: 'widget' }); });
  label();
  return {
    el, ready: isReady,
    hold() {},
    play(pos) {
      if (controls || known.state === ENDED || (media.end && pos >= media.end)) return;
      const here = known.time + (known.state === PLAYING ? (performance.now() - known.at) / 1000 : 0);
      if (Math.abs(here - pos) > 0.75) command('seekTo', pos, true);
      if (known.state === PLAYING) { stuckSince = null; needsTap(false); return; }
      command('playVideo');
      if (known.state === BUFFERING) { stuckSince = null; return; } // only slow
      // Some browsers only let a video start from a tap on the video itself
      stuckSince ??= performance.now();
      if (performance.now() - stuckSince > 3000) needsTap(true);
    },
    pause(pos) {
      stuckSince = null;
      command('pauseVideo');
      if (Math.abs(known.time - pos) > 1) command('seekTo', pos, true);
    },
    volume() { command('setVolume', volume * 100); },
    destroy() { clearTimeout(patience); removeEventListener('message', hear); },
  };
}
