// The advanced editor: things anywhere on a slide, and several slides per question. The simple one (editor.js) opens it.
// It works on a copy of the clue's slides, and writes it back after each change. A simple slide that isn't changed stays simple.
import { emptySlide, fitMedia, setSlides, slidesOf } from '/shared/board.js';
import { atStep, BG, FONTS, GRADIENTS, MOST, parasOf, SHAPES, SHEET, stepsOf, usualAlign, wordsOf } from '/shared/free.js';
import { ask, h, paint, toast } from '../lib/dom.js';
import { drawWords, makeSheet } from '../lib/free.js';
import { makeSlide } from '../lib/slide.js';
import { ACCEPT, fromLink, upload } from '../lib/upload.js';
import { between, numberLines, readWords, restyle, selectWords, splice, stillTogether, withAbove } from '../lib/words.js';

const { w: W, h: H } = SHEET;
const SIZES = [12, 14, 18, 24, 28, 32, 36, 40, 48, 56, 64, 72, 80, 96, 120, 160];
const COLORS = ['#ffffff', '#bdb3dc', '#655b82', '#1b1430', '#2a2147', '#000000', '#ffc233', '#ff8a6b', '#f0324b', '#ff9ac0', '#dd97ff', '#9dadff', '#5cc8ff', '#48d9ac', '#34c77b', '#a5dc55'];
const THEMES = [
  { name: 'Quiz night', bg: BG, color: '#ffffff', head: 'title', body: 'text' }, { name: 'Paper', bg: '#f3f0fb', color: '#1b1430', head: 'title', body: 'text' },
  { name: 'Gold', bg: '#ffc233', color: '#1b1430', head: 'title', body: 'text' }, { name: 'Ocean', bg: 'ocean', color: '#ffffff', head: 'plain', body: 'plain' },
  { name: 'Sunset', bg: 'sunset', color: '#ffffff', head: 'title', body: 'plain' }, { name: 'Classic', bg: '#ffffff', color: '#1b1430', head: 'serif', body: 'serif' },
];
const ALIGN = { left: ['Align left', 'Ctrl+Shift+L'], center: ['Centre', 'Ctrl+Shift+E'], right: ['Align right', 'Ctrl+Shift+R'], justify: ['Justify', 'Ctrl+Shift+J'] };
const PLACES = { top: 'Top', middle: 'Middle', bottom: 'Bottom' };
const ICONS = {
  undo: 'M9 7 4 12l5 5M4 12h10a6 6 0 0 1 6 6', redo: 'm15 7 5 5-5 5M20 12H10a6 6 0 0 0-6 6', text: 'M5 6V4h14v2M12 4v16M9 20h6',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01', shape: 'M4 4h10v10H4zM20 15a5 5 0 1 1-10 0 5 5 0 0 1 10 0', line: 'M5 19 19 5M12 5h7v7',
  video: 'M4 6h11v12H4zM15 11l5-3v8l-5-3', sound: 'M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M19 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0',
  table: 'M4 5h16v14H4zM4 10h16M4 14.5h16M10 5v14', left: 'M4 6h16M4 10h10M4 14h16M4 18h10', center: 'M4 6h16M7 10h10M4 14h16M7 18h10', right: 'M4 6h16M10 10h10M4 14h16M10 18h10', justify: 'M4 6h16M4 10h16M4 14h16M4 18h16',
  top: 'M4 4h16M12 20V9M8 13l4-4 4 4', middle: 'M4 12h16M12 2v6M9 5l3 3 3-3M12 22v-6M9 19l3-3 3 3', bottom: 'M4 20h16M12 4v11M8 11l4 4 4-4', spacing: 'M11 6h9M11 12h9M11 18h9M5 5v14M2.5 7.5 5 5l2.5 2.5M2.5 16.5 5 19l2.5-2.5', plain: 'M7 5h12M13 5l-3 14M4 4l16 16',
  bin: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', layers: 'm12 4 8 4-8 4-8-4zM4 12l8 4 8-4M4 16l8 4 8-4',
  layout: 'M4 5h16v14H4zM4 10h16M12 10v9', fill: 'M5 12 12 5l7 7-7 7zM12 5V2', align: 'M4 4v16M8 7h12v4H8zM8 14h7v4H8z', list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  brush: 'M5 4h12v5H5zM17 6h3v6h-8v3M10.5 15h3v6h-3z', theme: 'M12 3a9 9 0 1 0 0 18c2 0 1-3 2-4s7 1 7-5a9 9 0 0 0-9-9M8 10h.01M12 7h.01M16 10h.01',
};
const icon = (name) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.append(document.createElementNS('http://www.w3.org/2000/svg', 'path'));
  svg.firstChild.setAttribute('d', ICONS[name]);
  return svg;
};

// What a slide holds

const uid = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('');
const clone = (x) => JSON.parse(JSON.stringify(x));
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const base = (type, x, y, w, hh, more) => ({ id: uid(), type, x, y, w, h: hh, r: 0, opacity: 1, step: 0, ...more });
const box = (x, y, w, hh, more = {}) => base('box', x, y, w, hh, { shape: 'rect', fill: null, stroke: null, sw: 4, paras: parasOf(''), font: 'text', size: 48, color: '#ffffff', bold: true, italic: false, underline: false, align: 'center', valign: 'middle', lead: 1.15, ...more });
const image = (x, y, w, hh, more = {}) => base('image', x, y, w, hh, { media: null, fit: 'cover', zoom: 1, px: 50, py: 50, bright: 1, blur: 0, mask: null, stroke: null, sw: 6, ...more });
const film = (x, y, w, hh, media = null) => base('video', x, y, w, hh, { media });
const sound = (x, y, w, hh, media = null) => base('audio', x, y, w, hh, { media });
const sheetOf = (...objs) => ({ layout: 'free', text: '', media: null, bg: BG, bgMedia: null, objs, notes: '' });
const TITLE = { font: 'title', bold: false };
const LAYOUTS = {
  title: ['Text', () => [box(90, 90, 1100, 540, { ...TITLE, size: 96 })]],
  image: ['Picture', () => [box(90, 590, 1100, 100, { size: 44 }), image(90, 40, 1100, 530, { fit: 'contain' })]],
  split: ['Text and picture', () => [box(60, 60, 550, 600, { ...TITLE, size: 72 }), image(660, 60, 560, 600)]],
  two: ['Two pictures', () => [box(90, 40, 1100, 130, { size: 52 }), image(60, 200, 560, 460), image(660, 200, 560, 460)]],
  choices: ['Four choices', () => [box(90, 40, 1100, 230, { ...TITLE, size: 64 }), ...['#ff8a6b', '#ffc83d', '#48d9ac', '#5cc8ff'].map((fill, i) => box(i % 2 ? 660 : 60, i < 2 ? 310 : 500, 560, 160, { shape: 'round', fill, color: '#1b1430', size: 40 }))]],
  video: ['Video', () => [box(90, 610, 1100, 90, { size: 40 }), film(190, 40, 900, 550)]],
  audio: ['Sound', () => [box(90, 430, 1100, 230, { size: 56 }), sound(490, 90, 300, 300)]],
  full: ['Full picture', () => [image(0, 0, W, H), box(0, 560, W, 160, { fill: '#1b1430', size: 48 })]],
};
const isMedia = (o) => 'media' in o;
/** The kinds of media that go in a place. */
const KINDS = { image: ['image'], video: ['video', 'youtube'], audio: ['audio', 'youtube', 'video'] };
const byLines = (o) => Boolean(o.paras?.some((p) => p.step));
const countLines = (o) => (o.paras ?? []).filter((p) => wordsOf([p]).trim()).length;
/** Lines come in one click after another: from click 1, or after the box itself if that comes in by a click. */
function setLines(o, together = withAbove(o.paras)) { o.paras = numberLines(o.paras, o.step, together).map((p) => (p.step > MOST.steps ? { ...p, step: MOST.steps } : p)); }
const isBlank = (o) => (o.type === 'box' ? !wordsOf(o.paras).trim() : isMedia(o) && !o.media);

/** A simple slide as an advanced one, looking about the same. */
function toFree(slide) {
  if (slide.layout === 'free') return clone(slide);
  const { layout, media } = slide;
  const text = slide.text.trim();
  const n = text.length + (text.split('\n').length - 1) * 25;
  const look = n <= 40 ? { ...TITLE, size: 102 } : n <= 110 ? { size: 66 } : n <= 240 ? { size: 48 } : { size: 34, align: 'left' };
  const paras = parasOf(text);
  if (layout === 'text' || !media) return sheetOf(box(50, 30, 1180, 660, { ...look, paras }));
  const size = layout === 'stack' ? (n <= 40 ? 77 : n <= 110 ? 51 : n <= 240 ? 38 : 28) : Math.min(77, look.size); // beside or below a picture
  // Below one, the text gets the height it needs, up to half the slide
  const tall = layout === 'stack' ? Math.min(330, Math.round(text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length * size * .5 / 1180)), 0) * size * 1.25) + 20) : 110;
  const place = !text ? [50, 30, 1180, 660] : layout === 'split' ? [665, 30, 565, 660] : [50, 30, 1180, 650 - tall];
  const thing = media.kind === 'image' ? image(...place, { fit: 'contain', media }) : media.kind === 'audio' || media.sound ? sound(...(text ? [500, 120, 280, 280] : [490, 210, 300, 300]), media) : film(...place, media);
  if (media.wait) { delete (thing.media = { ...media }).wait; thing.play = 1; }
  return clone(sheetOf(...(text ? [layout === 'split' ? box(50, 30, 565, 660, { ...look, size, paras }) : box(50, 690 - tall, 1180, tall, { ...(layout === 'stack' ? { ...look, size } : { size: 46 }), paras })] : []), thing));
}

let clip = []; // copied things, also from one question to another
let styles;
const loadStyles = () => styles ??= new Promise((done, fail) => {
  document.head.append(h('link', { rel: 'stylesheet', href: '/advanced.css', onload: done, onerror() { this.remove(); styles = null; fail(new Error('The advanced editor didn’t load. Check your connection.')); } }));
});

/** `only` is a name when there's just one row of slides, without an answer. Resolves once it's closed. `changed()` is called after each change to `clue`, and `saved` shows whether that's saved. */
export async function openAdvanced({ clue, side: startSide, n: startAt = 0, only = null, hue, title, saved, changed }) {
  await loadStyles();
  const SIDES = only ? ['question'] : ['question', 'answer'];
  const leaving = new AbortController();
  const { signal } = leaving;
  const listen = (target, type, work, capture = false) => target.addEventListener(type, work, { signal, capture });

  const originals = new Map(); // an advanced copy, as JSON → the simple slide it came from
  let doc = Object.fromEntries(SIDES.map((side) => [side, slidesOf(clue, side).map((slide) => {
    const free = toFree(slide);
    if (slide.layout !== 'free') originals.set(JSON.stringify(free), clone(slide));
    return free;
  })]));
  let last = JSON.stringify(doc);
  let [undos, redos] = [[], []];
  const cur = { side: startSide, n: startAt };
  let [sel, editing, picked, brush] = [[], null, null, null]; // `picked`: the words selected in the box being written in
  let [snapping, gridOn, zoom, scale] = [true, false, 0, 1];
  const slides = () => doc[cur.side];
  const slide = () => { cur.n = clamp(cur.n, 0, slides().length - 1); return slides()[cur.n]; };
  const find = (id) => slide().objs.find((o) => o.id === id);
  const chosen = () => sel.map(find).filter(Boolean);

  function write() {
    const now = JSON.parse(last);
    for (const side of SIDES) setSlides(clue, side, now[side].map((s) => clone(originals.get(JSON.stringify(s)) ?? s)));
    changed();
  }
  function commit() {
    const now = JSON.stringify(doc);
    if (now !== last) {
      undos = [...undos.slice(-99), { was: last, at: { ...cur } }];
      redos = [];
      last = now;
      write();
    }
    later(draw);
  }
  // Leaving a field saves it in the middle of the next click. Redrawing then would swap out the button being clicked, so it waits.
  let [pressed, waiting] = [false, false];
  const later = (work) => { if (pressed) waiting = true; else work(); };
  listen(window, 'pointerdown', () => { pressed = true; }, true);
  for (const end of ['pointerup', 'pointercancel']) listen(window, end, () => { pressed = false; if (waiting) setTimeout(() => { if (waiting && dialog.open) draw(); }); }, true);
  function travel(back) {
    endEdit();
    const [from, to] = back ? [undos, redos] : [redos, undos];
    const step = from.pop();
    if (!step) return;
    to.push({ was: last, at: { ...cur } });
    doc = JSON.parse(step.was);
    last = step.was;
    Object.assign(cur, step.at);
    sel = sel.filter(find);
    write();
    draw();
  }
  const undo = () => travel(true);
  const redo = () => travel(false);

  // The page

  const over = h('div.adv-over');
  const guides = h('div.adv-guides');
  const gridlines = h('div.adv-gridlines', { hidden: true });
  const stage = h('div.adv-stage');
  const paper = h('div.adv-paper', {}, stage, gridlines, over, guides);
  const desk = h('div.adv-desk', { tabIndex: -1 }, paper);
  const bar = h('div.adv-bar', { role: 'toolbar', 'aria-label': 'Slide tools' });
  const panel = h('aside.adv-panel', { 'aria-label': 'Options' });
  const strip = h('nav.adv-strip', { 'aria-label': 'Slides' });
  const menus = h('div.adv-menus', { role: 'menubar' });
  const busy = h('span.adv-busy', { role: 'status' });
  const notes = h('textarea', { maxLength: MOST.notes, placeholder: 'Notes for the host. Players never see these', 'aria-label': 'Host notes', oninput() { slide().notes = this.value; }, onchange: () => commit() });
  const dialog = h('dialog.adv', { oncancel: (e) => { if (e.target === dialog) e.preventDefault(); } },
    h('header', paint(hue), h('strong', {}, title), saved, busy, h('div.row', {}, h('button.button', { onclick: () => show() }, 'Show as players see it'), h('button.button.ink', { onclick: () => dialog.close() }, 'Done'))),
    menus, bar, h('div.adv-work', {}, strip, h('div.adv-middle', {}, desk, h('div.adv-notes', {}, notes)), panel));

  let [sheet, drawn] = [null, null];
  function draw() {
    waiting = false;
    drawStage(); drawOver(); drawBar(); drawPanel(); drawStrip();
    if (document.activeElement !== notes) notes.value = slide().notes;
  }
  function drawStage() {
    const s = slide();
    const name = `${cur.side} ${cur.n}`;
    if (drawn !== name) { sheet?.destroy(); sheet = makeSheet({ editing: true }); stage.replaceChildren(sheet.el); drawn = name; }
    sheet.draw(s);
  }
  const px = (n) => `${n * scale}px`;
  function drawOver() {
    const list = chosen();
    over.replaceChildren(...list.map((o) => {
      const el = h('div.adv-sel', { class: editing === o.id ? 'writing' : '', style: `left:${px(o.x)};top:${px(o.y)};width:${px(o.w)};height:${px(o.h)};transform:rotate(${o.r}deg)` });
      if (list.length > 1 || o.lock) return el;
      const grips = o.type === 'line' ? [[-1, 0], [1, 0]] : [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
      el.append(...grips.map(([hx, hy]) => h('i.adv-grip', { style: `left:${(hx + 1) * 50}%;top:${(hy + 1) * 50}%;cursor:${cursorFor(hx, hy, o.r)}`, onpointerdown: (e) => startResize(e, o.id, hx, hy) })));
      if (o.type !== 'line') el.append(h('i.adv-turn', { title: 'Turn (hold Shift for steps of 15°)', onpointerdown: (e) => startTurn(e, o.id) }));
      return el;
    }));
  }
  function cursorFor(hx, hy, r) { const a = ((((Math.atan2(hy, hx) * 180) / Math.PI + r) % 180) + 180) % 180; return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][Math.round(a / 45) % 4]; }
  function fit() {
    const room = desk.getBoundingClientRect();
    scale = zoom || Math.max(0.15, Math.min((room.width - 56) / W, (room.height - 64) / H));
    Object.assign(paper.style, { width: px(W), height: px(H) });
    gridlines.style.backgroundSize = `${px(80)} ${px(80)}`;
    drawOver();
  }

  // Choosing, moving, resizing

  const at = (e) => { const b = stage.getBoundingClientRect(); return { x: (e.clientX - b.left) / scale, y: (e.clientY - b.top) / scale }; };
  const spin = (x, y, deg) => { const a = (deg * Math.PI) / 180; return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) }; };
  const angle = (x, y) => (Math.atan2(y, x) * 180) / Math.PI;
  function bounds(list) {
    const points = list.flatMap((o) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const p = spin((a * o.w) / 2, (b * o.h) / 2, o.r); return { x: o.x + o.w / 2 + p.x, y: o.y + o.h / 2 + p.y }; }));
    const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
    const [l, r, t, b] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    return { l, r, t, b, cx: (l + r) / 2, cy: (t + b) / 2 };
  }
  const withGroup = (ids) => { const groups = new Set(ids.map((id) => find(id)?.g).filter(Boolean)); return [...new Set([...ids, ...slide().objs.filter((o) => groups.has(o.g)).map((o) => o.id)])]; };
  function choose(ids) { sel = withGroup(ids); drawOver(); drawBar(); drawPanel(); }
  function drag(move, done) {
    const until = new AbortController();
    const options = { signal: until.signal };
    const stop = (e) => { until.abort(); done(e); };
    addEventListener('pointermove', move, options);
    addEventListener('pointerup', stop, options);
    addEventListener('pointercancel', stop, options);
    signal.addEventListener('abort', () => until.abort(), options);
  }
  const live = () => { drawStage(); drawOver(); };
  const idAt = (e) => e.target.closest?.('.adv-stage .free-obj')?.dataset.id;

  listen(desk, 'pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.adv-grip, .adv-turn')) return;
    const id = idAt(e);
    if (id && id === editing) return;
    endEdit();
    const o = id && find(id);
    e.preventDefault();
    desk.focus({ preventScroll: true });
    if (brush && o) {
      for (const [k, v] of Object.entries(brush)) if (k in o || k === 'shadow' || k === 'dash') o[k] = v;
      stopBrush();
      sel = [id];
      return commit();
    }
    if (!o) { if (!e.shiftKey) choose([]); return marquee(e); }
    const had = sel.includes(id);
    if (e.shiftKey) return choose(had ? sel.filter((x) => !withGroup([id]).includes(x)) : [...sel, id]);
    if (!had) choose([id]);
    startMove(e, id, had && sel.length === 1);
  });
  listen(desk, 'dblclick', (e) => {
    const o = find(idAt(e));
    if (!o || editing) return;
    if (o.type === 'box' || o.type === 'table') startEdit(o.id, e); else if (isMedia(o) && !o.media) pickFor(o);
  });

  function startMove(e, id, again) {
    const from = at(e);
    const list = chosen().filter((x) => !x.lock);
    if (!list.length) return;
    const was = list.map(({ x, y }) => ({ x, y }));
    const b0 = bounds(list);
    const others = slide().objs.filter((x) => !sel.includes(x.id)).map((x) => bounds([x]));
    let moved = false;
    drag((ev) => {
      const p = at(ev);
      let [dx, dy] = [p.x - from.x, p.y - from.y];
      if (!moved && Math.hypot(dx, dy) * scale < 4) return;
      moved = true;
      if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      const lines = [];
      if (snapping && !ev.altKey) {
        const near = 7 / scale;
        const snap = (mine, theirs) => mine.flatMap((m) => theirs.map((to) => ({ by: to - m, to }))).filter((x) => Math.abs(x.by) < near).sort((a, b) => Math.abs(a.by) - Math.abs(b.by))[0];
        const sx = snap([b0.l + dx, b0.cx + dx, b0.r + dx], [0, W / 2, W, ...others.flatMap((b) => [b.l, b.cx, b.r])]);
        const sy = snap([b0.t + dy, b0.cy + dy, b0.b + dy], [0, H / 2, H, ...others.flatMap((b) => [b.t, b.cy, b.b])]);
        if (sx) { dx += sx.by; lines.push(h('i.adv-v', { style: `left:${px(sx.to)}` })); }
        if (sy) { dy += sy.by; lines.push(h('i.adv-h', { style: `top:${px(sy.to)}` })); }
      }
      guides.replaceChildren(...lines);
      list.forEach((x, i) => Object.assign(x, { x: Math.round(was[i].x + dx), y: Math.round(was[i].y + dy) }));
      live();
    }, (ev) => {
      guides.replaceChildren();
      const o = find(id);
      if (moved) commit(); else if (again && (o?.type === 'box' || o?.type === 'table')) startEdit(id, ev);
    });
  }
  function startResize(e, id, hx, hy) {
    e.preventDefault(); e.stopPropagation(); endEdit();
    const o = find(id);
    const [from, was, mid] = [at(e), { ...o }, { x: o.x + o.w / 2, y: o.y + o.h / 2 }];
    drag((ev) => {
      const p = at(ev);
      if (o.type === 'line') { // the other end stays where it is
        const off = spin((-hx * was.w) / 2, 0, was.r);
        const fixed = { x: mid.x + off.x, y: mid.y + off.y };
        let a = angle(p.x - fixed.x, p.y - fixed.y);
        if (ev.shiftKey) a = Math.round(a / 15) * 15;
        const long = Math.round(Math.max(20, Math.hypot(p.x - fixed.x, p.y - fixed.y)));
        const half = spin(long / 2, 0, a);
        Object.assign(o, { w: long, r: Math.round((hx > 0 ? a : a + 180) * 10) / 10, x: fixed.x + half.x - long / 2, y: fixed.y + half.y - o.h / 2 });
        return live();
      }
      const d = spin(p.x - from.x, p.y - from.y, -was.r);
      let [w, hh] = [Math.max(24, was.w + hx * d.x), Math.max(24, was.h + hy * d.y)];
      if (hx && hy && ev.shiftKey !== isMedia(o)) { const k = Math.max(w / was.w, hh / was.h); [w, hh] = [was.w * k, was.h * k]; }
      const c = spin(((w - was.w) * hx) / 2, ((hh - was.h) * hy) / 2, was.r);
      Object.assign(o, { w: Math.round(w), h: Math.round(hh), x: Math.round(mid.x + c.x - w / 2), y: Math.round(mid.y + c.y - hh / 2) });
      live();
    }, commit);
  }
  function startTurn(e, id) {
    e.preventDefault(); e.stopPropagation(); endEdit();
    const o = find(id);
    const mid = { x: o.x + o.w / 2, y: o.y + o.h / 2 };
    drag((ev) => {
      const p = at(ev);
      const a = angle(p.x - mid.x, p.y - mid.y) + 90;
      o.r = (Math.round(ev.shiftKey ? Math.round(a / 15) * 15 : [0, 90, 180, 270, -90].find((n) => Math.abs(n - a) < 3) ?? a) + 360) % 360;
      live();
    }, commit);
  }
  function marquee(e) {
    const from = at(e);
    const frame = h('div.adv-marquee');
    over.append(frame);
    let to = from;
    const area = () => ({ l: Math.min(from.x, to.x), r: Math.max(from.x, to.x), t: Math.min(from.y, to.y), b: Math.max(from.y, to.y) });
    drag((ev) => { to = at(ev); const q = area(); Object.assign(frame.style, { left: px(q.l), top: px(q.t), width: px(q.r - q.l), height: px(q.b - q.t) }); }, () => {
      frame.remove();
      const a = area();
      if (a.r - a.l < 5 && a.b - a.t < 5) return;
      choose(slide().objs.filter((o) => { const q = bounds([o]); return q.l < a.r && q.r > a.l && q.t < a.b && q.b > a.t; }).map((o) => o.id));
    });
  }

  // Writing. The browser handles typing; lines, pasting and looks go through words.js, so that nothing odd ends up in the text.

  let pause;
  const wordsEl = () => sheet.nodes.get(editing)?.words;
  let linesWere = [];
  function startEdit(id, e) {
    const o = find(id);
    if (!o || o.lock) return;
    linesWere = clone(o.paras ?? []);
    [sel, editing, picked] = [[id], id, null];
    const { el, words } = sheet.nodes.get(id);
    if (o.type === 'table') {
      const cells = [...el.querySelectorAll('.free-cell')];
      for (const cell of cells) Object.assign(cell, { contentEditable: 'plaintext-only', oninput: typed });
      const cell = document.elementsFromPoint(e?.clientX ?? 0, e?.clientY ?? 0).find((x) => cells.includes(x)) ?? cells[0];
      cell.focus({ preventScroll: true });
      getSelection().selectAllChildren(cell);
      getSelection().collapseToEnd();
    } else {
      words.contentEditable = 'true';
      words.oninput = typed;
      words.focus({ preventScroll: true });
      const spot = e && (document.caretPositionFromPoint?.(e.clientX, e.clientY) ?? document.caretRangeFromPoint?.(e.clientX, e.clientY));
      const node = spot?.offsetNode ?? spot?.startContainer;
      if (node && words.contains(node)) getSelection().collapse(node, spot.offset ?? spot.startOffset); else { const p = o.paras.length - 1; selectWords(words, { p: Math.max(0, p), c: wordsOf(o.paras.slice(-1)).length }); }
    }
    drawOver(); drawBar(); drawPanel();
  }
  function readBack() {
    const o = find(editing);
    const node = sheet.nodes.get(editing);
    if (!o || !node) return;
    if (o.type === 'table') { for (const cell of node.el.querySelectorAll('.free-cell')) o.cells[cell.dataset.r][cell.dataset.c] = cell.textContent.slice(0, MOST.cell); return; }
    o.paras = readWords(node.words).paras;
    grow(o, node);
  }
  function grow(o, node) {
    const need = Math.ceil(node.words.offsetHeight / scale);
    if (need > o.h) o.h = need;
    live();
  }
  function typed() {
    readBack();
    clearTimeout(pause);
    pause = setTimeout(() => { if (editing) commit(); }, 900); // each pause in typing is a step to undo
  }
  function endEdit() {
    if (inSize()) document.activeElement.blur(); // a size that was typed is for the words picked now
    clearTimeout(pause);
    if (!editing) return;
    readBack();
    const node = sheet.nodes.get(editing);
    const written = find(editing);
    if (written && byLines(written) && countLines(written) !== countLines({ paras: linesWere })) setLines(written, stillTogether(linesWere, written.paras));
    [editing, picked] = [null, null];
    if (node) {
      node.drawn = null; // draws it afresh from what was read
      for (const el of node.el.querySelectorAll('[contenteditable]')) { el.removeAttribute('contenteditable'); el.oninput = null; }
    }
    getSelection().removeAllRanges();
    commit();
  }
  /** Changes the text of the box being written in, and puts the cursor back. */
  function rewrite(paras, a, b = a) {
    const [o, node] = [find(editing), sheet.nodes.get(editing)];
    o.paras = paras;
    drawWords(node.words, paras);
    node.words.focus({ preventScroll: true });
    selectWords(node.words, a, b);
    picked = { a, b };
    grow(o, node);
  }
  const room = (o) => MOST.words - wordsOf(o.paras).length + (picked ? between(o.paras, picked.a, picked.b).reduce((n, r) => n + r.t.length, 0) : 0);
  function insert(text) {
    const o = find(editing);
    where();
    const lines = text.slice(0, Math.max(0, room(o))).split(/\r\n?|\n/);
    const free = Math.max(1, MOST.paras - o.paras.length + 1);
    const next = splice(o.paras, picked.a, picked.b, (lines.length > free ? [...lines.slice(0, free - 1), lines.slice(free - 1).join(' ')] : lines).join('\n'));
    rewrite(next.paras, next.at);
    typed();
  }
  /** Works out which words are selected now. */
  function where() {
    const words = wordsEl();
    const s = getSelection();
    if (!words || !s.rangeCount || !words.contains(s.anchorNode)) return;
    const r = s.getRangeAt(0);
    const [a, b] = readWords(words, [{ node: r.startContainer, offset: r.startOffset }, { node: r.endContainer, offset: r.endOffset }]).at;
    picked = { a, b };
  }
  const inSize = () => Boolean(document.activeElement?.matches('.adv-size'));
  const partial = () => Boolean(editing && picked && wordsEl() && (picked.a.p !== picked.b.p || picked.a.c !== picked.b.c));
  listen(document, 'selectionchange', (e) => { if (!editing || inSize() || e.target !== document) return; // a field's own selection comes by here too
    const [was, line] = [partial(), picked?.a.p]; where(); if (was || partial() || line !== picked?.a.p) later(drawBar); });
  listen(stage, 'beforeinput', (e) => {
    const o = find(editing);
    if (!o) return;
    if (o.type === 'table') { if (e.inputType.startsWith('insert') && e.target.textContent.length + (e.data?.length ?? 0) > MOST.cell && getSelection().isCollapsed) e.preventDefault(); return; }
    where();
    // Browsers lose looks when lines are joined, so that's done here
    if (/^delete.*(Backward|Forward)$|^deleteByCut$|^insertText$/.test(e.inputType) && e.cancelable) {
      let { a, b } = picked;
      const long = (p) => wordsOf([o.paras[p]]).length;
      if (!partial() && e.inputType.endsWith('Backward') && a.c === 0) {
        if (o.paras[a.p].list) { e.preventDefault(); rewrite(o.paras.map((p, i) => (i === a.p ? { ...p, list: false } : p)), a); return typed(); }
        if (a.p > 0) a = { p: a.p - 1, c: long(a.p - 1) };
      } else if (!partial() && e.inputType.endsWith('Forward') && b.c === long(b.p) && b.p < o.paras.length - 1) b = { p: b.p + 1, c: 0 };
      if (a.p !== b.p) {
        e.preventDefault();
        const next = splice(o.paras, a, b, (e.inputType === 'insertText' && e.data) || '');
        rewrite(next.paras, next.at);
        return typed();
      }
    }
    if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') {
      e.preventDefault();
      const { a, b } = picked;
      if (!partial() && o.paras[a.p]?.list && !wordsOf([o.paras[a.p]])) return rewrite(o.paras.map((p, i) => (i === a.p ? { ...p, list: false } : p)), a); // Enter on an empty bullet ends the list
      if (o.paras.length - (b.p - a.p) < MOST.paras) insert('\n');
    } else if (/^(format|history|insertFrom)/.test(e.inputType) || (e.inputType.startsWith('insert') && e.cancelable && room(o) < (e.data?.length ?? 1))) e.preventDefault();
  });
  listen(stage, 'dragstart', (e) => e.preventDefault());

  const textish = () => chosen().filter((o) => o.type === 'box' || o.type === 'table');
  const RUN = { bold: 'b', italic: 'i', underline: 'u', size: 'size', color: 'color', font: 'font' };
  /** Sets a look on the selected words, or else on the whole of what's chosen. */
  function style(props) {
    const keys = Object.keys(props);
    if (partial() && keys.every((k) => RUN[k])) {
      const o = find(editing);
      const { a, b } = picked;
      rewrite(restyle(o.paras, a, b, () => Object.fromEntries(keys.map((k) => [RUN[k], props[k] === o[k] ? undefined : props[k]]))), a, b);
      return commit();
    }
    if (editing && find(editing).type === 'table') endEdit();
    for (const o of textish()) {
      Object.assign(o, props);
      if (o.type !== 'box' || !keys.some((k) => RUN[k])) continue;
      const paras = o.paras.map((p) => ({ ...p, runs: restyle([p], { p: 0, c: 0 }, { p: 0, c: Infinity }, () => Object.fromEntries(keys.map((k) => [RUN[k], undefined])))[0].runs }));
      if (o.id === editing) { const at = picked?.b ?? { p: 0, c: 0 }; rewrite(paras, at); } else o.paras = paras;
    }
    commit();
  }
  /** How the chosen text looks now, going by the first of the selected words. */
  function lookNow(k) {
    const o = textish()[0];
    return (partial() ? between(o.paras, picked.a, picked.b)[0]?.[RUN[k]] : undefined) ?? o[k];
  }
  const boxes = () => chosen().filter((o) => o.type === 'box');
  /** New lines for a box, with the cursor where it was if it's being written in. */
  function put(o, paras) { if (o.id === editing) rewrite(paras, picked?.a ?? { p: 0, c: 0 }, picked?.b); else o.paras = paras; }
  /** Changes the runs of the selected words, or else of every chosen box. */
  function eachRun(work) {
    const some = partial() && picked;
    for (const o of some ? [find(editing)] : boxes()) put(o, restyle(o.paras, some ? some.a : { p: 0, c: 0 }, some ? some.b : { p: o.paras.length - 1, c: Infinity }, (r) => work(r, o)));
  }
  /** The size of the chosen text, or null if there are several. */
  function sizeNow() {
    const runs = partial() ? between(find(editing).paras, picked.a, picked.b).map((r) => r.size ?? find(editing).size)
      : textish().flatMap((o) => { const own = (o.paras ?? []).flatMap((p) => p.runs.map((r) => r.size ?? o.size)); return own.length ? own : [o.size]; });
    return new Set(runs).size === 1 ? runs[0] : null;
  }
  /** Bigger or smaller, each size by as much. */
  function resizeText(by) {
    const to = (n) => clamp(Math.round(n + by), 8, 300);
    if (partial()) eachRun((r, o) => { const n = to(r.size ?? o.size); return { size: n === o.size ? undefined : n }; });
    else {
      if (editing && find(editing).type === 'table') endEdit();
      for (const o of textish()) o.size = to(o.size);
      eachRun((r) => (r.size ? { size: to(r.size) } : {}));
    }
    commit();
  }
  /** Aligns the lines the cursor or selection is in, or else all of what's chosen. */
  function alignText(how) {
    for (const o of boxes()) {
      const some = o.id === editing && picked && (picked.a.p > 0 || picked.b.p < o.paras.length - 1);
      if (!some) o.align = how;
      put(o, o.paras.map((p, i) => {
        if (some && (i < picked.a.p || i > picked.b.p)) return p;
        const { align: _, ...line } = p;
        return how === usualAlign(o, p) ? line : { ...line, align: how };
      }));
    }
    commit();
  }
  function alignNow(o) { const p = o.paras[o.id === editing && picked ? picked.a.p : 0]; return p ? p.align ?? usualAlign(o, p) : o.align; }
  const toggle = (k) => { if (textish()[0]?.type === 'box') style({ [k]: !lookNow(k) }); };
  const struck = () => Boolean((partial() ? between(find(editing).paras, picked.a, picked.b) : boxes()[0]?.paras.flatMap((p) => p.runs) ?? [])[0]?.s);
  function strike() {
    const on = struck();
    eachRun(() => ({ s: on ? undefined : true }));
    commit();
  }
  function plain() {
    if (!partial()) for (const o of boxes()) Object.assign(o, { bold: false, italic: false, underline: false });
    eachRun(() => ({ b: undefined, i: undefined, u: undefined, s: undefined, size: undefined, color: undefined, font: undefined }));
    commit();
  }
  function bullets() {
    const o = textish()[0];
    const [from, to] = o.id === editing && picked ? [picked.a.p, picked.b.p] : [0, o.paras.length - 1];
    const on = !o.paras.slice(from, to + 1).every((p) => p.list);
    const paras = o.paras.map((p, i) => (i >= from && i <= to ? { ...p, list: on } : p));
    if (o.id === editing && picked) rewrite(paras, picked.a, picked.b); else o.paras = paras;
    commit();
  }
  function change(props, only = () => true) { if (editing && find(editing).type === 'table') endEdit(); for (const o of chosen().filter(only)) Object.assign(o, props); commit(); }

  // Adding

  function add(...objs) {
    endEdit();
    if (slide().objs.length + objs.length > MOST.objs) { toast(`A slide holds at most ${MOST.objs} things.`, true); return false; }
    slide().objs.push(...objs);
    sel = objs.map((o) => o.id);
    commit();
    return true;
  }
  const inkHere = () => slide().objs.find((o) => o.type === 'box' && !o.fill)?.color ?? THEMES.find((t) => t.bg === slide().bg)?.color ?? '#ffffff';
  function addText() { const o = box(340, 300, 600, 120, { color: inkHere() }); if (add(o)) startEdit(o.id); }
  const addShape = (shape) => add(box(490, 220, 300, 280, { shape, fill: '#ffc233', color: '#1b1430', size: 36 }));
  const addLine = (head, dash) => add(base('line', 390, 345, 500, 30, { stroke: inkHere(), sw: 8, head, dash }));
  const addTable = () => add(base('table', 190, 160, 900, 400, { cells: [['', '', ''], ['', '', ''], ['', '', ''], ['', '', '']], font: 'text', size: 32, color: inkHere(), stroke: inkHere(), fill: '#5160bd', headRow: true }));

  const choosing = (kind) => new Promise((done) => { const input = h('input', { type: 'file', accept: ACCEPT[kind], hidden: true, onchange() { input.remove(); done(input.files[0] ?? null); }, oncancel() { input.remove(); done(null); } }); dialog.append(input); input.click(); });
  /** Uploads and gives { media, s }, with the slide it was for, or null. */
  async function send(file) {
    const s = slide();
    try {
      busy.textContent = 'Uploading…';
      const media = await upload(file, { signal, progress: (n) => { busy.textContent = `Uploading, ${n}%`; } });
      if (!media || signal.aborted) return null;
      return { media, s: SIDES.some((side) => doc[side].includes(s)) ? s : slide() };
    } catch (error) { toast(error.message, true); return null; } finally { busy.textContent = ''; }
  }
  async function pickFor(o) { const file = await choosing(o.type); if (file) await takeFile(file, null, o.id, o.type); }
  const addFile = async (kind) => { const file = await choosing(kind); if (file) await takeFile(file, null, null, kind); };
  async function takeFile(file, spot = null, into = null, want = null) {
    const first = sel;
    const got = await send(file);
    if (!got) return;
    const { s } = got;
    // A video file picked as a sound is only heard
    const type = want === 'audio' && got.media.kind === 'video' ? 'audio' : got.media.kind;
    const media = fitMedia(got.media, KINDS[type]);
    const fits = (o) => o.type === type;
    let size = type === 'audio' ? [260, 260] : [800, 450];
    if (media.kind === 'image') {
      const img = new Image();
      img.src = `/media/${media.file}`;
      await img.decode().catch(() => {});
      const k = Math.min(1, 800 / (img.width || 800), 560 / (img.height || 560));
      size = [Math.max(40, Math.round((img.width || 400) * k)), Math.max(40, Math.round((img.height || 300) * k))];
      if (signal.aborted) return;
    }
    endEdit();
    const empty = (o) => fits(o) && !o.media;
    const target = s.objs.find((o) => o.id === into && fits(o)) ?? s.objs.find((o) => first.includes(o.id) && empty(o)) ?? s.objs.find(empty);
    if (target) { target.media = media; if (s === slide()) sel = [target.id]; return commit(); }
    if (s.objs.length >= MOST.objs) return toast(`A slide holds at most ${MOST.objs} things.`, true);
    const [x, y] = [Math.round((spot?.x ?? W / 2) - size[0] / 2), Math.round((spot?.y ?? H / 2) - size[1] / 2)];
    const o = { image: () => image(x, y, ...size, { media }), video: () => film(x, y, ...size, media), audio: () => sound(x, y, ...size, media) }[type]();
    s.objs.push(o);
    if (s === slide()) sel = [o.id];
    commit();
  }
  /** A video, or only the sound, from YouTube or a link to a file. */
  async function addLink(type) {
    const link = await ask(type === 'audio' ? 'Paste a link to YouTube or a sound file' : 'Paste a link to YouTube or a video file', { text: type === 'audio' ? 'Of a video, only the sound is played.' : '', yes: 'Add', input: { type: 'url', maxLength: 1000, placeholder: 'https://…' } });
    if (!link || signal.aborted) return;
    let media;
    try {
      busy.textContent = 'Getting it…';
      media = fitMedia(await fromLink(link), KINDS[type]);
      if (!media) throw new Error(type === 'audio' ? 'That link doesn’t lead to a sound.' : 'That link doesn’t lead to a video.');
    } catch (error) { return toast(error.message, true); } finally { busy.textContent = ''; }
    if (signal.aborted) return;
    const into = [...chosen(), ...slide().objs].find((o) => o.type === type && !o.media);
    if (into) { into.media = media; sel = [into.id]; commit(); } else add(type === 'audio' ? sound(510, 230, 260, 260, media) : film(240, 135, 800, 450, media));
  }
  async function backPicture() {
    const file = await choosing('image');
    const got = file && await send(file);
    if (!got) return;
    if (got.media.kind !== 'image') return toast('That isn’t a picture.', true);
    got.s.bgMedia = got.media;
    delete got.s.bgFit;
    commit();
  }
  listen(desk, 'dragover', (e) => { e.preventDefault(); desk.classList.add('dropping'); });
  listen(desk, 'dragleave', () => desk.classList.remove('dropping'));
  listen(desk, 'drop', (e) => { e.preventDefault(); desk.classList.remove('dropping'); const file = e.dataTransfer.files[0]; if (file) takeFile(file, at(e), idAt(e)); });

  /** What's written and added goes along to the new layout. Whatever has no place there stays as it is. */
  function useLayout(name) {
    endEdit();
    const s = slide();
    const next = LAYOUTS[name][1]();
    const old = [...s.objs];
    const ink = inkHere();
    for (const o of next) {
      if (o.type === 'box' && !o.fill) o.color = ink;
      const from = old.findIndex((p) => p.type === o.type && !isBlank(p));
      if (from < 0) continue;
      const [p] = old.splice(from, 1);
      if (o.type === 'box') o.paras = p.paras; else o.media = p.media;
    }
    s.objs = [...next, ...old.filter((o) => !isBlank(o) || o.fill || o.stroke)].slice(0, MOST.objs);
    sel = [];
    commit();
  }
  function useTheme(t, list = [slide()]) {
    endEdit();
    for (const s of list) {
      Object.assign(s, { bg: t.bg, bgMedia: null });
      for (const o of s.objs) {
        if ('font' in o) o.font = o.size >= 60 ? t.head : t.body;
        if ((o.type === 'box' && !o.fill) || o.type === 'table') o.color = t.color;
        if (o.type === 'line' || o.type === 'table') o.stroke = t.color;
      }
    }
    commit();
  }

  // Arranging

  function remove() { endEdit(); slide().objs = slide().objs.filter((o) => !sel.includes(o.id)); sel = []; commit(); }
  const copyThings = () => { clip = clone(chosen()); };
  function paste(list = clip) {
    const groups = {};
    const fresh = clone(list).map((o) => ({ ...o, id: uid(), x: o.x + 30, y: o.y + 30, ...(o.g ? { g: groups[o.g] ??= uid() } : {}) }));
    if (!fresh.length || !add(...fresh)) return;
    if (list === clip) clip = clone(fresh);
  }
  const duplicate = () => paste(clone(chosen()));
  function order(how) {
    const s = slide();
    const mine = s.objs.filter((o) => sel.includes(o.id));
    const rest = s.objs.filter((o) => !sel.includes(o.id));
    if (how === 'front') s.objs = [...rest, ...mine];
    else if (how === 'back') s.objs = [...mine, ...rest];
    else {
      const all = s.objs;
      const by = how === 'up' ? 1 : -1;
      const places = all.map((o, i) => (sel.includes(o.id) ? i : -1)).filter((i) => i >= 0);
      if (by > 0) places.reverse();
      for (const i of places) if (all[i + by] && !sel.includes(all[i + by].id)) [all[i], all[i + by]] = [all[i + by], all[i]];
    }
    commit();
  }
  const groupsOf = (list) => { const map = new Map(); for (const o of list) { const k = o.g ?? o.id; map.set(k, [...(map.get(k) ?? []), o]); } return [...map.values()]; };
  function align(how) {
    const units = groupsOf(chosen());
    const to = units.length > 1 ? bounds(chosen()) : { l: 0, r: W, t: 0, b: H, cx: W / 2, cy: H / 2 };
    for (const unit of units) {
      const by = to[how] - bounds(unit)[how];
      for (const o of unit) if (['l', 'cx', 'r'].includes(how)) o.x = Math.round(o.x + by); else o.y = Math.round(o.y + by);
    }
    commit();
  }
  function spread(k) {
    const c = `c${k}`;
    const units = groupsOf(chosen()).map((unit) => ({ unit, at: bounds(unit)[c] })).sort((p, q) => p.at - q.at);
    if (units.length < 3) return toast('Pick three or more things to spread out.');
    const [a, z] = [units[0].at, units.at(-1).at];
    units.forEach(({ unit, at: here }, i) => { for (const o of unit) o[k] = Math.round(o[k] + a + ((z - a) * i) / (units.length - 1) - here); });
    commit();
  }
  const group = () => { if (sel.length > 1) change({ g: uid() }); };
  const ungroup = () => change({ g: undefined });
  function startBrush() {
    const o = chosen()[0];
    if (!o) return;
    brush = Object.fromEntries(['fill', 'stroke', 'sw', 'font', 'size', 'color', 'bold', 'italic', 'underline', 'align', 'opacity', 'lead'].filter((k) => k in o).map((k) => [k, o[k]]));
    Object.assign(brush, { shadow: o.shadow, dash: o.dash });
    desk.classList.add('brushing');
    toast('Now click what should look the same.');
  }
  const stopBrush = () => { brush = null; desk.classList.remove('brushing'); };

  // Menus

  let pop = null;
  function closePop() { pop?.el.remove(); pop?.from?.setAttribute('aria-expanded', 'false'); pop = null; }
  function openPop(from, content, spot = null) {
    const again = from && pop?.from === from;
    closePop();
    if (again) return;
    const el = h('div.adv-pop', {}, content);
    dialog.append(el);
    const b = spot ? { left: spot.x, bottom: spot.y - 6 } : from.getBoundingClientRect();
    const m = el.getBoundingClientRect();
    Object.assign(el.style, { left: `${clamp(b.left, 8, Math.max(8, innerWidth - m.width - 8))}px`, top: `${clamp(b.bottom + 6, 8, Math.max(8, innerHeight - m.height - 8))}px` });
    from?.setAttribute('aria-expanded', 'true');
    pop = { el, from };
  }
  listen(window, 'pointerdown', (e) => { if (pop && !pop.el.contains(e.target) && !pop.from?.contains(e.target)) closePop(); }, true);
  // Buttons don't take the cursor out of the text, but do finish a field that's being filled in
  listen(dialog, 'mousedown', (e) => {
    if (!e.target.closest('.adv-bar, .adv-pop, .adv-menus') || e.target.closest('input')) return;
    e.preventDefault();
    if (document.activeElement.matches('input, textarea, select')) document.activeElement.blur();
  });
  /** [label, action, { key, on, off, icon, style }], or null for a line */
  const list = (items) => h('div.adv-menu', { role: 'menu' }, items.map((item) => {
    if (!item) return h('hr');
    const [label, act, { key, on, off, icon: i, style: look = '' } = {}] = item;
    return h('button', { role: 'menuitem', disabled: off, class: on ? 'on' : '', onclick() { closePop(); act(); } }, i && icon(i), h('span', { style: look }, label), key && h('kbd', {}, key));
  }));
  const tool = (label, act, { i, on, off, text, key } = {}) => h('button.adv-tool', { title: key ? `${label} (${key})` : label, 'aria-label': label, 'aria-pressed': on === undefined ? null : String(Boolean(on)), disabled: off, onclick: act }, i && icon(i), text && h('span', {}, text));
  function drop(label, content, options = {}) {
    const b = tool(label, () => openPop(b, content()), options);
    b.classList.add('more');
    b.setAttribute('aria-expanded', 'false');
    return b;
  }
  const swatch = (color, on, act, label = color) => h('button', { style: `background:${GRADIENTS[color] ?? color}`, title: label, 'aria-label': label, class: on ? 'on' : '', onclick() { act(color); closePop(); } });
  const palette = (now, act, none) => h('div.adv-palette', {}, h('div.adv-swatches', {}, COLORS.map((c) => swatch(c, c === now, act))),
    h('label', {}, 'Other colour', h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(now ?? '') ? now : '#ffc233', onchange() { act(this.value); closePop(); } })), none && h('button.button', { onclick() { act(null); closePop(); } }, none));
  function colorTool(label, now, act, { i, none, off } = {}) {
    const b = drop(label, () => palette(now, act, none), i ? { i, off } : { text: 'A', off });
    b.append(h('i.adv-ink', { style: `background:${now ?? 'transparent'}` }));
    return b;
  }
  const zoomTo = (z) => { zoom = z; fit(); drawBar(); };
  const zoomItems = () => [['Fit to window', () => zoomTo(0), { on: !zoom }], ...[0.5, 1, 1.5, 2].map((z) => [`${z * 100}%`, () => zoomTo(z), { on: zoom === z }])];
  const setBack = (bg) => { Object.assign(slide(), { bg, bgMedia: null }); commit(); };
  const backMenu = () => h('div', {}, palette(slide().bg, setBack), h('div.adv-swatches.wide', {}, Object.keys(GRADIENTS).map((g) => swatch(g, slide().bg === g, setBack, `Colour blend: ${g}`))), h('button.button', { onclick() { closePop(); backPicture(); } }, 'Use a picture'));
  const layoutMenu = () => h('div.adv-layouts', {}, Object.entries(LAYOUTS).map(([k, [name, make]]) => h('button', { onclick() { closePop(); useLayout(k); } },
    h('span.adv-mini', { 'aria-hidden': 'true' }, make().map((o) => h('i', { class: o.type, style: `left:${o.x / 12.8}%;top:${o.y / 7.2}%;width:${o.w / 12.8}%;height:${o.h / 7.2}%;${o.fill ? `background:${o.fill}` : ''}` }))), name)));
  const themeMenu = () => h('div.adv-themes', {}, THEMES.map((t) => h('button', { style: `background:${GRADIENTS[t.bg] ?? t.bg};color:${t.color};font-family:${FONTS[t.head].css}`, onclick() { closePop(); useTheme(t); } }, t.name)),
    h('button.button', { onclick() { const t = THEMES.find((x) => x.bg === slide().bg); closePop(); if (t) useTheme(t, SIDES.flatMap((side) => doc[side])); else toast('Pick a theme for this slide first.'); } }, 'Use on all slides of this question'));

  const orderItems = () => [['Bring to front', () => order('front'), { key: 'Ctrl+Shift+Up' }], ['Bring forward', () => order('up'), { key: 'Ctrl+Up' }], ['Send backward', () => order('down'), { key: 'Ctrl+Down' }], ['Send to back', () => order('back'), { key: 'Ctrl+Shift+Down' }]];
  const alignItems = () => [['Left', () => align('l')], ['Centre', () => align('cx')], ['Right', () => align('r')], null, ['Top', () => align('t')], ['Middle', () => align('cy')], ['Bottom', () => align('b')], null, ['Spread out sideways', () => spread('x'), { off: sel.length < 3 }], ['Spread out up and down', () => spread('y'), { off: sel.length < 3 }]];
  const lineItems = () => [['Line', () => addLine(null)], ['Arrow', () => addLine('end')], ['Arrow both ways', () => addLine('both')], ['Dashed line', () => addLine(null, true)]];
  const videoItems = () => [['Video file', () => addFile('video'), { icon: 'video' }], ['Video from a link', () => addLink('video'), { icon: 'video' }]];
  const soundItems = () => [['Sound file', () => addFile('audio'), { icon: 'sound' }], ['Sound from a link', () => addLink('audio'), { icon: 'sound' }]];
  const shapeItems = () => Object.entries(SHAPES).map(([k, name]) => [name, () => addShape(k)]);
  function arrangeItems() {
    const off = !sel.length;
    const locked = chosen().some((o) => o.lock);
    const dim = (items) => items.map((x) => x && [x[0], x[1], { ...x[2], off: off || x[2]?.off }]);
    return [...dim(orderItems()), null, ...dim(alignItems()), null, ['Group', group, { key: 'Ctrl+G', off: sel.length < 2 }], ['Ungroup', ungroup, { key: 'Ctrl+Shift+G', off: !chosen().some((o) => o.g) }], [locked ? 'Unlock' : 'Lock in place', () => change({ lock: !locked }), { off }]];
  }
  const all = () => choose(slide().objs.map((o) => o.id));
  const cutThings = () => { copyThings(); remove(); };
  const thingItems = () => { const off = !sel.length; return [['Cut', cutThings, { key: 'Ctrl+X', off }], ['Copy', copyThings, { key: 'Ctrl+C', off }], ['Paste', () => paste(), { key: 'Ctrl+V', off: !clip.length }], ['Duplicate', duplicate, { key: 'Ctrl+D', off }], ['Delete', remove, { key: 'Delete', off }]]; };
  const MENUS = {
    Edit: () => [['Undo', undo, { key: 'Ctrl+Z', off: !undos.length }], ['Redo', redo, { key: 'Ctrl+Y', off: !redos.length }], null, ...thingItems(), null, ['Select everything', all, { key: 'Ctrl+A' }]],
    View: () => [...zoomItems(), null, ['Grid', () => { gridOn = !gridOn; gridlines.hidden = !gridOn; }, { on: gridOn }], ['Snap to guides', () => { snapping = !snapping; }, { on: snapping }], null, ['Show as players see it', () => show()]],
    Insert: () => [['Text', addText, { icon: 'text' }], ['Picture', () => addFile('image'), { icon: 'image' }], ...videoItems(), ...soundItems(), ['Table', addTable, { icon: 'table' }], null, ...shapeItems(), null, ...lineItems()],
    Format: () => { const off = textish()[0]?.type !== 'box'; return [['Bold', () => toggle('bold'), { key: 'Ctrl+B', off }], ['Italic', () => toggle('italic'), { key: 'Ctrl+I', off }], ['Underline', () => toggle('underline'), { key: 'Ctrl+U', off }], ['Strikethrough', strike, { off }], null, ...Object.entries(ALIGN).map(([a, [name, key]]) => [name, () => alignText(a), { key, off, icon: a, on: !off && alignNow(textish()[0]) === a }]), null, ['Copy the look', startBrush, { off: sel.length !== 1 }], ['Clear formatting', plain, { key: 'Ctrl+\\', off }]]; },
    Arrange: arrangeItems,
  };
  menus.append(...Object.entries(MENUS).map(([name, items]) => { const b = h('button', { role: 'menuitem', 'aria-haspopup': 'true', onclick: () => openPop(b, list(items())), onpointerenter() { if (pop?.from && menus.contains(pop.from) && pop.from !== b) openPop(b, list(items())); } }, name); return b; }), h('span.hint', {}, 'Right-click anything for more'));
  listen(desk, 'contextmenu', (e) => {
    if (editing) return;
    e.preventDefault();
    const id = idAt(e);
    if (!id) choose([]); else if (!sel.includes(id)) choose([id]);
    openPop(null, list(id ? [...thingItems(), null, ...arrangeItems()] : [['Paste', () => paste(), { off: !clip.length }], ['Select everything', all]]), { x: e.clientX, y: e.clientY });
  });

  /** A size to type or pick. Leaving the field sets it. */
  function sizeField(off) {
    const now = off ? null : sizeNow();
    const back = () => { desk.focus({ preventScroll: true }); if (!editing) return; if (!wordsEl()) return endEdit(); wordsEl().focus({ preventScroll: true }); if (picked) selectWords(wordsEl(), picked.a, picked.b); };
    const field = h('input.adv-size', { type: 'text', inputMode: 'numeric', maxLength: 3, value: now ?? '', placeholder: off ? '' : '–', disabled: off, title: 'Text size', 'aria-label': 'Text size', autocomplete: 'off',
      onfocus() { this.select(); },
      onclick() { if (pop?.from === this) return; openPop(this, list(SIZES.map((n) => [String(n), () => style({ size: n }), { on: now === n }]))); pop.el.classList.add('narrow'); },
      oninput: closePop,
      onchange() { const n = Math.round(Number(this.value)); if (n > 0) style({ size: clamp(n, 8, 300) }); else this.value = now ?? ''; },
      onblur: () => later(drawBar),
      onkeydown(e) { if (e.key !== 'Enter' && e.key !== 'Escape') return; e.preventDefault(); e.stopPropagation(); if (e.key === 'Escape') this.value = now ?? ''; closePop(); back(); } });
    return field;
  }

  let tallest = 0;
  listen(window, 'resize', () => { tallest = 0; bar.style.minHeight = ''; closePop(); });
  function drawBar() {
    if (inSize()) return; // drawn when the field is left
    const things = chosen();
    const one = things.length === 1 ? things[0] : null;
    const t = textish()[0];
    const isBox = t?.type === 'box';
    const [first] = things;
    const none = !things.length;
    const pictures = things.filter((o) => o.type === 'image' && o.media);
    const filled = things.find((o) => o.type === 'box' || o.type === 'table');
    const row = (work) => () => { endEdit(); work(find(one.id).cells); commit(); };
    const fonts = drop('Font', () => list(Object.entries(FONTS).map(([k, { name, css }]) => [name, () => style({ font: k }), { on: lookNow('font') === k, style: `font-family:${css}` }])), { text: t ? FONTS[lookNow('font')].name : 'Font', off: !t });
    fonts.classList.add('adv-font');
    const lined = things.some((o) => 'stroke' in o);
    const rows = [[
      [tool('Undo', undo, { i: 'undo', off: !undos.length, key: 'Ctrl+Z' }), tool('Redo', redo, { i: 'redo', off: !redos.length, key: 'Ctrl+Y' }), tool('Copy the look', startBrush, { i: 'brush', off: !one }), drop('Zoom', () => list(zoomItems()), { text: zoom ? `${zoom * 100}%` : 'Fit' })],
      [tool('Add text', addText, { i: 'text', text: 'Text' }), tool('Add a picture', () => addFile('image'), { i: 'image', text: 'Picture' }), drop('Add a shape', () => list(shapeItems()), { i: 'shape', text: 'Shape' }), drop('Add a line', () => list(lineItems()), { i: 'line' }), drop('Add a video', () => list(videoItems()), { i: 'video' }), drop('Add a sound', () => list(soundItems()), { i: 'sound' }), tool('Add a table', addTable, { i: 'table' })],
      [drop('Layout', layoutMenu, { i: 'layout', text: 'Layout' }), drop('Theme', themeMenu, { i: 'theme', text: 'Theme' }), drop('Background', backMenu, { i: 'fill', text: 'Background' })],
      [drop('Order', () => list(orderItems()), { i: 'layers', off: none }), drop('Line up', () => list(alignItems()), { i: 'align', off: none }), tool('Duplicate', duplicate, { i: 'copy', key: 'Ctrl+D', off: none }), tool('Delete', remove, { i: 'bin', key: 'Delete', off: none }),
        things.length > 1 && (first.g && things.every((o) => o.g === first.g) ? tool('Ungroup', ungroup, { text: 'Ungroup' }) : tool('Group', group, { text: 'Group', key: 'Ctrl+G' }))],
    ], [
      [fonts],
      [tool('Smaller text', () => resizeText(-1), { text: '−', off: !t, key: 'Ctrl+Shift+<' }), sizeField(!t), tool('Bigger text', () => resizeText(1), { text: '+', off: !t, key: 'Ctrl+Shift+>' })],
      [...[['bold', 'B'], ['italic', 'I'], ['underline', 'U']].map(([k, letter]) => tool(k[0].toUpperCase() + k.slice(1), () => toggle(k), { text: letter, on: isBox && lookNow(k), off: !isBox, key: `Ctrl+${letter}` })), tool('Strikethrough', strike, { text: 'S', on: isBox && struck(), off: !isBox }),
        colorTool('Text colour', t && lookNow('color'), (c) => style({ color: c }), { off: !t }), tool('Clear formatting', plain, { i: 'plain', off: !isBox, key: 'Ctrl+\\' })],
      Object.entries(ALIGN).map(([a, [name, key]]) => tool(name, () => alignText(a), { i: a, on: isBox && alignNow(t) === a, off: !isBox, key })),
      [drop('Place in the box', () => list(Object.entries(PLACES).map(([v, name]) => [name, () => style({ valign: v }), { icon: v, on: t.valign === v }])), { i: isBox ? t.valign : 'middle', off: !isBox }),
        drop('Line spacing', () => list([['Tight', 1], ['Normal', 1.15], ['Loose', 1.5], ['Double', 2]].map(([n, v]) => [n, () => style({ lead: v }), { on: t.lead === v }])), { i: 'spacing', off: !isBox }),
        tool('Bullets', bullets, { i: 'list', on: isBox && t.paras.some((p) => p.list), off: !isBox, key: 'Ctrl+Shift+8' })],
      [colorTool('Fill colour', filled?.fill, (c) => change({ fill: c }, (o) => o.type === 'box' || o.type === 'table'), { i: 'fill', none: 'No fill', off: !filled }),
        colorTool('Line colour', first?.stroke, (c) => change({ stroke: c }, (o) => 'stroke' in o && (c || o.type === 'box' || o.type === 'image')), { i: 'line', none: 'No line', off: !lined }),
        drop('Line style', () => list([...[2, 4, 8, 12, 20].map((n) => [`${n} thick`, () => change({ sw: n }, (o) => 'sw' in o), { on: first.sw === n }]), null, ['Solid', () => change({ dash: false }, (o) => o.type === 'box' || o.type === 'line')], ['Dashed', () => change({ dash: true }, (o) => o.type === 'box' || o.type === 'line')]]), { text: 'Line', off: !lined })],
      pictures.length && [tool('Show the whole picture', () => change({ fit: 'contain' }, (o) => o.type === 'image'), { text: 'Whole', on: pictures[0].fit === 'contain' }), tool('Fill the frame, cutting off the edges', () => change({ fit: 'cover' }, (o) => o.type === 'image'), { text: 'Fill frame', on: pictures[0].fit === 'cover' })],
      one?.type === 'table' && [drop('Rows and columns', () => list([['Add a row', row((cells) => cells.push(cells[0].map(() => ''))), { off: one.cells.length >= MOST.rows }], ['Add a column', row((cells) => cells.forEach((r) => r.push(''))), { off: one.cells[0].length >= MOST.columns }], ['Remove the last row', row((cells) => cells.pop()), { off: one.cells.length < 2 }], ['Remove the last column', row((cells) => cells.forEach((r) => r.pop())), { off: one.cells[0].length < 2 }]]), { text: 'Rows' })],
      one && isMedia(one) && one.media && [tool('Take the file out', () => change({ media: null }), { text: 'Take out' })],
    ]];
    bar.replaceChildren(...rows.map((groups, i) => h('div.adv-row', { class: i ? 'looks' : '' }, groups.filter(Boolean).map((g) => h('div.adv-tools', {}, g)))));
    // Keeps its tallest height, so the slide doesn't change size under the mouse
    if (bar.offsetHeight > tallest) { tallest = bar.offsetHeight; bar.style.minHeight = `${tallest}px`; }
  }

  // Options

  /** Everything that's chosen comes in at the same click: the first one any of them has, or else a new one after the rest. */
  function asOne() {
    endEdit();
    const list = chosen();
    const mine = list.map((o) => o.step).filter(Boolean);
    const step = mine.length ? Math.min(...mine) : Math.min(MOST.steps, Math.max(0, ...stepsOf(slide())) + 1);
    for (const o of list) {
      const lines = byLines(o) && withAbove(o.paras);
      o.step = step;
      if (o.until && o.until <= step) o.until = undefined;
      if (o.play && o.play <= step) o.play = undefined;
      if (lines) setLines(o, lines);
    }
    commit();
  }
  function asOneNote() {
    const steps = new Set(chosen().map((o) => o.step));
    if (steps.size > 1) return 'Now they come in at different clicks.';
    return chosen()[0].step ? `They come in together, on click ${chosen()[0].step}.` : 'Now they come with the slide.';
  }
  /** The lines of a box, each with its click, and a tick to bring it in along with the one above. */
  function lineList(o) {
    const together = withAbove(o.paras);
    let first = true;
    return h('ol.adv-lines', { 'aria-label': 'When each line comes in' }, o.paras.map((p, i) => {
      const words = wordsOf([p]).trim();
      if (!words) return null;
      const top = first;
      first = false;
      return h('li', { class: together[i] ? 'with' : '' }, h('span', { title: words }, h('b', {}, String(p.step ?? o.step)), ` ${words}`),
        !top && h('label.check', {}, h('input', { type: 'checkbox', checked: together[i], 'data-k': `line${i}`, onchange() { const flags = withAbove(find(o.id).paras); flags[i] = this.checked; endEdit(); setLines(find(o.id), flags); commit(); } }), 'With the one above'));
    }));
  }

  const NAMES = { box: 'Text or shape', image: 'Picture', line: 'Line', video: 'Video', audio: 'Sound', table: 'Table' };
  function drawPanel() {
    const focus = panel.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    const things = chosen();
    const [o] = things;
    if (!o) return panel.replaceChildren(h('h2', {}, 'Slide'), h('p.hint', {}, 'Click something on the slide to change it, or drag across empty space to pick several things.'), h('h3', {}, 'Theme'), themeMenu(), h('h3', {}, 'Background'), backMenu());
    const set = (k, v) => { for (const x of chosen()) x[k] = v; };
    const field = (label, props) => h('label', {}, label, h('input', props));
    const num = (label, k, least = -4000, most = 4000) => field(label, { type: 'number', value: Math.round(o[k]), 'data-k': k, onchange() { set(k, clamp(Math.round(Number(this.value) || 0), least, most)); commit(); } });
    const slider = (label, k, min, max, step) => field(label, { type: 'range', min, max, step, value: o[k], 'data-k': k, oninput() { set(k, Number(this.value)); live(); }, onchange: () => commit() });
    const check = (label, k) => h('label.check', {}, h('input', { type: 'checkbox', checked: Boolean(o[k]), 'data-k': k, onchange() { set(k, this.checked); commit(); } }), label);
    const clicks = (after = 0) => Array.from({ length: Math.min(MOST.steps, Math.max(9, after + 5, ...stepsOf(slide()).map((n) => n + 1))) }, (_, i) => [i + 1, `On click ${i + 1}`]).filter(([n]) => n > after);
    const choice = (label, k, options, read = (x) => x, then = null) => h('label', {}, label, h('select', { 'data-k': k, onchange() { const v = read(this.value); if (then) endEdit(); set(k, v); then?.(); commit(); } }, options.map(([v, name]) => h('option', { value: v, selected: String(o[k] ?? '') === String(v) }, name))));
    const time = (label, k) => field(label, { type: 'number', min: 0, max: 86399, value: o.media[k] || '', placeholder: k === 'end' ? 'End' : '0', 'data-k': k, onchange() { o.media[k] = clamp(Math.round(Number(this.value) || 0), 0, 86399); commit(); } });
    const one = things.length === 1;
    const pictures = things.every((x) => x.type === 'image');
    panel.replaceChildren(...[
      h('h2', {}, one ? NAMES[o.type] : `${things.length} things`),
      one && [h('h3', {}, 'Size and place'), h('div.adv-nums', {}, num('Across', 'x'), num('Down', 'y'), num('Width', 'w', 10, 5000), num('Height', 'h', 10, 5000), num('Turn (°)', 'r', -360, 360))],
      one && o.media?.kind === 'youtube' && [h('h3', {}, 'YouTube'), h('div.adv-nums', {}, time('Start (seconds)', 'start'), time('Stop (seconds)', 'end')), !o.media.sound && h('p.hint', {}, 'YouTube shows the video’s title for a moment. If that gives the answer away, upload the video instead.')],
      h('h3', {}, 'When'),
      choice('Appears', 'step', [[0, 'With the slide'], ...clicks()], Number, () => { for (const x of chosen()) if (byLines(x)) setLines(x); }),
      !one && [h('button.button', { 'data-k': 'as-one', onclick: asOne }, 'Bring in with one click'), h('p.hint', {}, asOneNote())],
      choice('Goes away', 'until', [['', 'Never'], ...clicks(o.step)], (v) => Number(v) || undefined),
      things.every((x) => x.type === 'video' || x.type === 'audio') && choice('Starts playing', 'play', [['', 'When it appears'], ...clicks(o.step)], (v) => Number(v) || undefined),
      one && o.type === 'box' && h('label.check', {}, h('input', { type: 'checkbox', checked: byLines(o), 'data-k': 'lines', onchange() { const on = this.checked; endEdit(); const box = find(o.id); if (on) setLines(box, []); else box.paras = box.paras.map(({ step, ...p }) => p); commit(); } }), 'Lines come in one by one'),
      one && o.type === 'box' && byLines(o) && lineList(o),
      h('p.hint', {}, 'In a game, the host clicks through these.'),
      h('h3', {}, 'Look'), slider('See-through', 'opacity', 0.1, 1, 0.05), check('Shadow', 'shadow'), check('Lock in place', 'lock'), one && o.type === 'table' && check('Coloured top row', 'headRow'),
      pictures && [h('h3', {}, 'Crop'), slider('Zoom', 'zoom', 1, 4, 0.05), slider('Left or right', 'px', 0, 100, 1), slider('Up or down', 'py', 0, 100, 1), choice('Frame', 'mask', [['', 'Square corners'], ['round', 'Round corners'], ['circle', 'Circle']], (v) => v || null),
        h('h3', {}, 'Picture effects'), slider('Brightness', 'bright', 0, 2, 0.05), slider('Blur', 'blur', 0, 60, 1), check('Black and white', 'gray'), check('Flip sideways', 'flipX'), check('Flip upside down', 'flipY')],
    ].flat().filter(Boolean));
    if (focus) panel.querySelector(`[data-k="${focus}"]`)?.focus();
  }

  // The list of slides

  function go(side, n) { endEdit(); closePop(); Object.assign(cur, { side, n }); sel = []; draw(); }
  function addSlide(side, made = null) {
    endEdit();
    if (doc[side].length >= MOST.slides) return toast(`The most is ${MOST.slides} slides.`, true);
    const like = slide();
    const s = made ?? { ...sheetOf(...LAYOUTS.title[1]()), bg: like.bg };
    if (!made) for (const o of s.objs) o.color = inkHere();
    const n = side === cur.side ? cur.n + 1 : doc[side].length;
    doc[side].splice(n, 0, s);
    Object.assign(cur, { side, n });
    [sel, drawn] = [[], null];
    commit();
  }
  function copySlide() { const s = clone(slide()); const groups = {}; for (const o of s.objs) { o.id = uid(); if (o.g) o.g = groups[o.g] ??= uid(); } addSlide(cur.side, s); }
  /** A side always has a slide, so taking the last one away leaves an empty one. */
  function takeSlide(side, n) { const [s] = doc[side].splice(n, 1); if (!doc[side].length) doc[side].push(toFree(emptySlide())); return s; }
  function dropSlide() { endEdit(); takeSlide(cur.side, cur.n); [sel, drawn] = [[], null]; commit(); toast('Slide deleted. Undo brings it back.'); }
  function moveSlide(from, to) {
    endEdit();
    if (from.side !== to.side && doc[to.side].length >= MOST.slides) return toast(`The most is ${MOST.slides} slides.`, true);
    const s = takeSlide(from.side, from.n);
    doc[to.side].splice(to.n, 0, s);
    Object.assign(cur, to);
    [sel, drawn] = [[], null];
    commit();
  }
  function slideItems() {
    const other = cur.side === 'question' ? 'answer' : 'question';
    const here = { ...cur };
    return [['Add a slide after this one', () => addSlide(cur.side)], ['Duplicate slide', copySlide], null,
      ['Move earlier', () => moveSlide(here, { ...here, n: here.n - 1 }), { off: here.n === 0 }], ['Move later', () => moveSlide(here, { ...here, n: here.n + 1 }), { off: here.n === slides().length - 1 }],
      ...(only ? [] : [[`Move to the ${other}`, () => moveSlide(here, { side: other, n: other === 'answer' ? 0 : doc.question.length })]]), null, ['Delete slide', dropSlide]];
  }
  const thumbs = new Map(); // place → { json, el }
  let carried = null;
  function thumb(side, n) {
    const json = JSON.stringify(doc[side][n]);
    let had = thumbs.get(`${side} ${n}`);
    if (had?.json !== json) { const mini = makeSheet({ still: true }); mini.draw(doc[side][n]); had = { json, el: mini.el }; thumbs.set(`${side} ${n}`, had); }
    const label = `${only ? '' : side === 'question' ? 'Question slide ' : 'Answer slide '}${n + 1}`;
    return h('button.adv-slide', { 'aria-current': cur.side === side && cur.n === n ? 'true' : null, 'aria-label': label, title: 'Drag to move, right-click for more', draggable: true, onclick: () => go(side, n),
      ondragstart(e) { carried = { side, n }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', label); }, ondragend() { carried = null; },
      ondragover(e) { if (carried) { e.preventDefault(); this.classList.add('onto'); } }, ondragleave() { this.classList.remove('onto'); },
      ondrop(e) { e.preventDefault(); this.classList.remove('onto'); const from = carried; carried = null; if (from && (from.side !== side || from.n !== n)) moveSlide(from, { side, n }); },
      oncontextmenu(e) { e.preventDefault(); go(side, n); openPop(null, list(slideItems()), { x: e.clientX, y: e.clientY }); } }, h('span', {}, String(n + 1)), h('div.adv-thumb', {}, had.el));
  }
  function drawStrip() {
    const more = h('button.adv-tool.more', { 'aria-label': 'Slide options', onclick: () => openPop(more, list(slideItems())) }, 'Slide');
    strip.replaceChildren(...SIDES.map((side) => { const label = `Add ${only ? 'a' : side === 'question' ? 'a question' : 'an answer'} slide`; return h('section', { class: cur.side === side ? 'here' : '' }, h('h3', {}, only ?? (side === 'question' ? 'Question' : 'Answer')), doc[side].map((_, n) => thumb(side, n)), h('button.adv-plus', { title: label, 'aria-label': label, disabled: doc[side].length >= MOST.slides, onclick: () => addSlide(side) }, '+')); }), more);
  }

  /** The slides one click at a time, from the one that's open. */
  function show() {
    endEdit();
    closePop();
    const pages = SIDES.flatMap((side) => doc[side].map((s) => ({ side, s })));
    let i = (cur.side === 'answer' ? doc.question.length : 0) + cur.n;
    let step = 0;
    let view = null;
    const screen = h('div.slide-frame');
    const tip = h('p');
    const steps = () => stepsOf(pages[i].s).filter((n) => n > step);
    const visible = () => atStep(pages[i].s, step);
    const say = () => { tip.textContent = `${steps().length ? 'Click to show the next part.' : i === pages.length - 1 ? 'Click to close.' : pages[i + 1].side === pages[i].side ? 'Click for the next slide.' : 'Click to show the answer.'} Press Esc to close.`; };
    const put = () => { step = 0; view?.destroy(); view = makeSlide(visible(), { controls: true }); screen.replaceChildren(view.el); say(); page.focus(); };
    function next(e) {
      if (e?.target.closest('.av')) return;
      if (steps().length) { [step] = steps(); view.update(visible()); say(); } else if (i < pages.length - 1) { i++; put(); } else page.close();
    }
    const page = h('dialog.adv-show', { tabIndex: -1, onclick: next, onclose() { view.destroy(); page.remove(); }, onkeydown(e) { if (e.key === ' ' || e.key === 'ArrowRight') { e.preventDefault(); next(); } if (e.key === 'ArrowLeft' && i) { i--; put(); } } }, screen, tip);
    document.body.append(page);
    page.showModal();
    put();
  }

  // Keys and pasting

  const elsewhere = () => document.querySelector('dialog.ask[open], dialog.adv-show[open]');
  listen(window, 'keydown', (e) => {
    if (elsewhere()) return;
    const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
    const ctrl = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    const run = (work) => { e.preventDefault(); work(); };
    if (e.key === 'Escape') return run(() => { if (pop) closePop(); else if (brush) stopBrush(); else if (editing) { endEdit(); desk.focus({ preventScroll: true }); } else choose([]); });
    if (typing && !(editing && typing.isContentEditable)) return;
    if (ctrl && editing) where(); // the cursor may have moved just now
    const look = ctrl && { b: 'bold', i: 'italic', u: 'underline' }[key];
    if (look) return run(() => toggle(look));
    if (ctrl && textish().length) {
      const by = e.shiftKey && { Period: 1, Comma: -1 }[e.code];
      if (by) return run(() => resizeText(by));
      const how = e.shiftKey && { l: 'left', e: 'center', r: 'right', j: 'justify' }[key];
      if (textish()[0].type === 'box') {
        if (how) return run(() => alignText(how));
        if (e.shiftKey && e.code === 'Digit8') return run(bullets);
        if (key === '\\') return run(plain);
      }
    }
    if (ctrl && key === 'z') return run(e.shiftKey ? redo : undo);
    if (ctrl && key === 'y') return run(redo);
    if (editing) return;
    if (ctrl && key === 'a') return run(all);
    if (ctrl && key === 'g') return run(e.shiftKey ? ungroup : group);
    if (!sel.length || e.target.closest?.('button')) return;
    if (ctrl && key === 'c') return run(copyThings);
    if (ctrl && key === 'x') return run(cutThings);
    if (ctrl && key === 'd') return run(duplicate);
    if (e.key === 'Delete' || e.key === 'Backspace') return run(remove);
    if (e.key === 'Enter' && textish().length) return run(() => startEdit(textish()[0].id));
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (way && ctrl && way[1]) return run(() => order(way[1] < 0 ? (e.shiftKey ? 'front' : 'up') : e.shiftKey ? 'back' : 'down'));
    if (way) run(() => { const by = e.shiftKey ? 20 : 2; for (const o of chosen()) if (!o.lock) { o.x += way[0] * by; o.y += way[1] * by; } commit(); });
  });
  listen(window, 'paste', (e) => {
    if (elsewhere() || e.target.closest?.('input, textarea')) return;
    const [file] = e.clipboardData?.files ?? [];
    if (file) { e.preventDefault(); return void takeFile(file); }
    if (editing && find(editing).type === 'table') return;
    e.preventDefault();
    if (editing) insert(e.clipboardData.getData('text/plain')); else if (clip.length) paste();
  });

  document.body.append(dialog);
  dialog.showModal();
  const sizes = new ResizeObserver(fit);
  sizes.observe(desk);
  draw();
  fit();
  desk.focus({ preventScroll: true });
  await new Promise((done) => { dialog.addEventListener('close', (e) => { if (e.target === dialog) done(); }); });
  if (document.activeElement === notes) commit();
  endEdit();
  leaving.abort();
  sizes.disconnect();
  sheet?.destroy();
  dialog.remove();
}
