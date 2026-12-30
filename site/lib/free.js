// Draws slides from the advanced editor (shared/free.js): in games, in previews and in the editor itself. Everything is sized in
// `--u`, a 1280th of the slide's width, so it looks the same at any size.
import { FONTS, GRADIENTS, SHEET, startOf } from '/shared/free.js';
import { h } from './dom.js';

const SVG = 'http://www.w3.org/2000/svg';
const units = (n) => `calc(${n} * var(--u))`;
const across = (n) => `${(n / SHEET.w) * 100}%`;
const down = (n) => `${(n / SHEET.h) * 100}%`;
const fileOf = (media) => `/media/${media.file}`;

function drawing(w, hh, ...paths) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${hh}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  for (const attributes of paths) {
    const path = document.createElementNS(SVG, 'path');
    for (const [name, value] of Object.entries(attributes)) if (value !== null) path.setAttribute(name, value);
    svg.append(path);
  }
  return svg;
}
function outline(shape, w, hh, sw) {
  const p = sw / 2;
  const [l, t, r, b, cx, cy] = [p, p, Math.max(p, w - p), Math.max(p, hh - p), w / 2, hh / 2];
  const poly = (points) => `M${points.map((q) => q.join(' ')).join('L')}Z`;
  const q = Math.min(w, hh) * 0.16;
  const rounded = (bottom) => `M${l + q} ${t}H${r - q}Q${r} ${t} ${r} ${t + q}V${bottom - q}Q${r} ${bottom} ${r - q} ${bottom}`;
  const corner = (bottom) => `H${l + q}Q${l} ${bottom} ${l} ${bottom - q}V${t + q}Q${l} ${t} ${l + q} ${t}Z`;
  const [rx, ry] = [(r - l) / 2, (b - t) / 2];
  switch (shape) {
    case 'round': return rounded(b) + corner(b);
    case 'ellipse': return `M${l} ${cy}A${rx} ${ry} 0 1 1 ${r} ${cy}A${rx} ${ry} 0 1 1 ${l} ${cy}Z`;
    case 'triangle': return poly([[cx, t], [r, b], [l, b]]);
    case 'diamond': return poly([[cx, t], [r, cy], [cx, b], [l, cy]]);
    case 'star': return poly(Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5; const k = i % 2 ? 0.42 : 1; return [cx + Math.cos(a) * k * rx, cy + Math.sin(a) * k * ry]; }));
    case 'bubble': { const e = b - hh * 0.2; return `${rounded(e)}H${w * 0.42}L${w * 0.2} ${b}V${e}${corner(e)}`; }
    case 'arrow': return poly([[l, hh * 0.28], [w * 0.62, hh * 0.28], [w * 0.62, t], [r, cy], [w * 0.62, b], [w * 0.62, hh * 0.72], [l, hh * 0.72]]);
    default: return poly([[l, t], [r, t], [r, b], [l, b]]);
  }
}

// Text. Each run is a span that carries what's special about it in data-f, so that the editor can read it back after typing.

export function drawWords(el, paras) {
  el.replaceChildren(...(paras.length ? paras : [{ list: false, runs: [] }]).map((p) => h('div.free-line', { class: p.off ? 'off' : '', 'data-list': p.list ? '1' : null, 'data-align': p.align ?? null, 'data-step': p.step ? String(p.step) : null }, p.runs.map(({ t, ...f }) => {
    if (!Object.keys(f).length) return t;
    const span = h('span', { 'data-f': JSON.stringify(f) }, t);
    const s = span.style;
    if ('b' in f) s.fontWeight = f.b ? 800 : 400;
    if ('i' in f) s.fontStyle = f.i ? 'italic' : 'normal';
    if ('u' in f || 's' in f) s.textDecoration = [f.u && 'underline', f.s && 'line-through'].filter(Boolean).join(' ') || 'none';
    if (f.size) s.fontSize = units(f.size);
    if (f.color) s.color = f.color;
    if (f.font) s.fontFamily = FONTS[f.font].css;
    return span;
  }), p.runs.length ? null : h('br'))));
}
function lettering(s, o) {
  s.fontFamily = FONTS[o.font].css;
  s.fontSize = units(o.size);
  s.color = o.color;
}

const icon = (path) => drawing(24, 24, { d: path });
const ICONS = { image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01', video: 'M4 6h11v12H4zM15 11l5-3v8l-5-3', youtube: 'M7 5v14l11-7z', audio: 'M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M19 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0' };
const EMPTY = { image: 'Add a picture', video: 'Add a video', audio: 'Add a sound' };
const nameOf = (media) => (media.sound || media.kind === 'audio' ? 'Sound' : media.kind === 'youtube' ? 'YouTube video' : 'Video');

/**
 * A sheet that `draw(slide)` fills, changing only what's different. `still` shows a sign where a sound or video goes, and
 * `editing` also shows places that are still empty. Otherwise `play(media)` makes the player for one.
 */
export function makeSheet({ still = false, editing = false, play = null } = {}) {
  const el = h('div.slide.free');
  const nodes = new Map(); // id → { el, drawn, player }
  const loading = [];
  let before = false; // drawn once already, so what's new comes in

  function fill(node, o) {
    const { el: box } = node;
    if (o.type === 'box') {
      const sw = o.stroke ? o.sw : 0;
      const words = node.words ??= h('div.free-words');
      const shape = o.fill || o.stroke ? drawing(o.w, o.h, { d: outline(o.shape, o.w, o.h, sw), fill: o.fill ?? 'none', stroke: o.stroke, 'stroke-width': sw, 'stroke-dasharray': o.dash ? `${sw * 2.5} ${sw * 1.5}` : null }) : null;
      box.querySelector('svg')?.remove();
      if (shape) box.prepend(shape);
      if (!words.parentNode) box.append(words);
      if (!words.isContentEditable) drawWords(words, o.paras);
      lettering(words.style, o);
      Object.assign(words.style, { fontWeight: o.bold ? 800 : 400, fontStyle: o.italic ? 'italic' : '', textDecoration: o.underline ? 'underline' : '', textAlign: o.align, lineHeight: o.lead });
      box.dataset.place = o.valign;
      box.classList.toggle('free-blank', editing && !shape && !words.textContent.trim());
    } else if (o.type === 'line') {
      const [y, tip, wing] = [o.h / 2, o.sw * 3.5, o.sw * 2.05];
      box.replaceChildren(drawing(o.w, o.h, { d: `M${o.head === 'both' ? tip : 0} ${y}H${o.head ? o.w - tip : o.w}`, stroke: o.stroke, 'stroke-width': o.sw, 'stroke-dasharray': o.dash ? `${o.sw * 3} ${o.sw * 2}` : null },
        { d: `${o.head ? `M${o.w} ${y}l${-tip} ${-wing}v${wing * 2}z` : ''}${o.head === 'both' ? `M0 ${y}l${tip} ${-wing}v${wing * 2}z` : ''}`, fill: o.stroke }));
    } else if (o.type === 'table') {
      if (box.querySelector('[contenteditable]')) return;
      const table = h('div.free-table', {}, o.cells.flatMap((row, r) => row.map((t, c) => { const cell = h('div.free-cell', { 'data-r': r, 'data-c': c }, t); if (r === 0 && o.headRow && o.fill) cell.style.background = o.fill; return cell; })));
      lettering(table.style, o);
      table.style.gridTemplate = `repeat(${o.cells.length}, 1fr) / repeat(${o.cells[0].length}, minmax(0, 1fr))`;
      table.style.setProperty('--rule', o.stroke);
      box.replaceChildren(table);
    } else if (!o.media) box.replaceChildren(...(editing ? [h('div.free-empty', {}, icon(ICONS[o.type]), h('span', {}, EMPTY[o.type]), h('small', {}, 'Double-click, drop or paste'))] : []));
    else if (o.type === 'image') {
      let img = box.querySelector('img');
      if (img?.getAttribute('src') !== fileOf(o.media)) {
        img = h('img', { src: fileOf(o.media), alt: '', draggable: false });
        box.replaceChildren(h('div.free-frame', {}, img));
        loading.push(img.decode().catch(() => {}));
      }
      const at = `${o.px}% ${o.py}%`;
      Object.assign(img.style, { objectFit: o.fit, objectPosition: at, transformOrigin: at, transform: `scale(${o.flipX ? -o.zoom : o.zoom}, ${o.flipY ? -o.zoom : o.zoom})`, filter: `brightness(${o.bright}) blur(${units(o.blur)}) grayscale(${o.gray ? 1 : 0})` });
      Object.assign(img.parentNode.style, { borderRadius: o.mask === 'circle' ? '50%' : o.mask === 'round' ? units(40) : '', border: o.stroke ? `${units(o.sw)} solid ${o.stroke}` : '' });
    } else {
      const now = JSON.stringify(o.media);
      if (node.media === now) return;
      node.media = now;
      node.player?.destroy();
      if (still || editing) { node.player = null; box.replaceChildren(h('div.free-sign', { class: o.type }, icon(ICONS[o.media.sound ? 'audio' : o.media.kind]), h('span', {}, nameOf(o.media)))); return; }
      node.player = play(o.media);
      loading.push(node.player.ready);
      box.replaceChildren(h('div.slide-media', { class: `kind-${o.media.sound ? 'audio' : o.media.kind}` }, node.player.el));
    }
  }
  return {
    el, nodes,
    draw(slide) {
      el.style.background = slide.bgMedia ? `center / ${slide.bgFit === 'fill' ? '100% 100%' : 'cover'} url("${fileOf(slide.bgMedia)}")` : GRADIENTS[slide.bg] ?? slide.bg;
      for (const [id, node] of nodes) if (!slide.objs.some((o) => o.id === id)) { node.player?.destroy(); node.el.remove(); nodes.delete(id); }
      slide.objs.forEach((o, i) => {
        let node = nodes.get(o.id);
        if (!node) nodes.set(o.id, node = { el: h(`div.free-obj.free-${o.type}`, { 'data-id': o.id, class: before && play ? 'free-coming' : '' }) });
        node.starts = startOf(o);
        node.start = o.media?.start ?? 0;
        Object.assign(node.el.style, { left: across(o.x), top: down(o.y), width: across(o.w), height: down(o.h), opacity: o.opacity, transform: o.r ? `rotate(${o.r}deg)` : '', filter: o.shadow ? `drop-shadow(0 ${units(8)} ${units(10)} #0009)` : '' });
        const { x, y, r, opacity, step, ...look } = o;
        const drawn = JSON.stringify(look);
        if (node.drawn !== drawn) { node.drawn = drawn; fill(node, o); }
        // Moving a video in the page would start it again, so only what's out of order moves
        if (el.children[i] !== node.el) el.insertBefore(node.el, el.children[i] ?? null);
      });
      before = true;
    },
    ready: () => Promise.all(loading),
    destroy() { for (const node of nodes.values()) node.player?.destroy(); el.remove(); },
  };
}

/** The same as makeSlide (slide.js), for a slide from the advanced editor. */
export function makeFree(slide, play) {
  const sheet = makeSheet({ play });
  sheet.draw(slide);
  return {
    el: sheet.el,
    ready: sheet.ready(), // the server waits 6 seconds at most (rooms.js)
    update: sheet.draw,
    /** Everything shares one clock. Something that came in at a later click started at `from` on it. */
    follow(media, now) {
      for (const { player, starts, start } of sheet.nodes.values()) {
        if (!player) continue;
        if (!media || (starts > 0 && media.from?.[starts] === undefined)) { player.follow(media && { playing: false, pos: start, at: media.at }, now); continue; }
        const since = media.pos - (media.from?.[starts] ?? 0);
        player.follow({ playing: media.playing, pos: start + Math.max(0, since), at: media.playing && since < 0 ? media.at - since * 1000 : media.at }, now);
      }
    },
    destroy: sheet.destroy,
  };
}
