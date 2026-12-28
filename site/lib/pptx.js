// Reads a PowerPoint file (also what Google Slides exports) in the browser, and draws its slides as advanced slides (shared/free.js).
// Nothing in the file is run or shown as HTML: only text, numbers and media are taken out of it.
import { readYouTube } from '/shared/board.js';
import { BG, MOST, SHEET } from '/shared/free.js';
import { isWayOn } from './deck.js';

const uid = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('');
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

// The zip around it

async function openZip(file) {
  const bad = () => new Error('That isn’t a PowerPoint file, or it’s broken.');
  const tail = new DataView(await file.slice(Math.max(0, file.size - 66_000)).arrayBuffer());
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw bad();
  const [size, start] = [tail.getUint32(end + 12, true), tail.getUint32(end + 16, true)];
  const list = new DataView(await file.slice(start, start + size).arrayBuffer());
  const entries = new Map();
  for (let at = 0; at + 46 <= list.byteLength && list.getUint32(at, true) === 0x02014b50;) {
    const n = list.getUint16(at + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(list.buffer, at + 46, n));
    entries.set(name, { method: list.getUint16(at + 10, true), packed: list.getUint32(at + 20, true), size: list.getUint32(at + 24, true), at: list.getUint32(at + 42, true) });
    at += 46 + n + list.getUint16(at + 30, true) + list.getUint16(at + 32, true);
  }
  async function blob(name) {
    const e = entries.get(name);
    if (!e) return null;
    const head = new DataView(await file.slice(e.at, e.at + 30).arrayBuffer());
    const from = e.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    const packed = file.slice(from, from + e.packed);
    if (e.method === 0) return new Blob([await packed.arrayBuffer()]); // a copy: WebKit uploads the start of the file in place of a part of it
    if (e.method !== 8) throw bad();
    return new Response(packed.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
  }
  return { blob, size: (name) => entries.get(name)?.size ?? 0, has: (name) => entries.has(name) };
}

// XML, by local name

const parse = (text) => { const xml = new DOMParser().parseFromString(text, 'application/xml'); if (xml.querySelector('parsererror')) throw new Error('That file has a broken slide.'); return xml.documentElement; };
const kids = (el, ...names) => (el ? [...el.children].filter((x) => !names.length || names.includes(x.localName)) : []);
const kid = (el, ...path) => path.reduce((at, name) => (at ? [...at.children].find((x) => x.localName === name) : undefined), el);
const all = (el, name) => (el ? [...el.getElementsByTagNameNS('*', name)] : []);
const num = (el, name, fallback = 0) => { const n = Number(el?.getAttribute(name) ?? NaN); return Number.isFinite(n) ? n : fallback; };
const rid = (el, name = 'embed') => [...(el?.attributes ?? [])].find((a) => a.localName === name && a.name.includes(':'))?.value;
const textOf = (el) => kids(el, 'p').map((p) => kids(p, 'r', 'fld', 'br').map((r) => (r.localName === 'br' ? '\n' : kid(r, 't')?.textContent ?? '')).join('')).join('\n');

// Colours

const PRESET = { black: '000000', white: 'ffffff', red: 'ff0000', green: '008000', blue: '0000ff', yellow: 'ffff00', orange: 'ffa500', purple: '800080', gray: '808080', grey: '808080', pink: 'ffc0cb', cyan: '00ffff', magenta: 'ff00ff', brown: 'a52a2a' };
const rgbOf = (hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const hexOf = (rgb) => `#${rgb.map((x) => Math.round(clamp(x, 0, 1) * 255).toString(16).padStart(2, '0')).join('')}`;
function brighter([r, g, b], mod, off) {
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
  const l = (max + min) / 2;
  const d = max - min;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  const hue = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const to = clamp(l * mod + off, 0, 1);
  const c = (1 - Math.abs(2 * to - 1)) * s;
  const x = c * (1 - Math.abs((hue % 2) - 1));
  const m = to - c / 2;
  return [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(hue) % 6].map((v) => v + m);
}

const FONT = [[/courier|consol|mono|typewriter/i, 'type'], [/times|georgia|garamond|cambria|serif(?<!sans.serif)|playfair|merriweather|book antiqua|palatino|lora/i, 'serif'], [/lilita/i, 'title'], [/^(arial|helvetica|calibri|verdana|tahoma|segoe|trebuchet)(?!.*black)/i, 'plain']];
const HEAVY = /extra ?bold|black|heavy|impact|ultra/i;
const SHAPE = { roundRect: 'round', flowChartAlternateProcess: 'round', ellipse: 'ellipse', flowChartConnector: 'ellipse', triangle: 'triangle', rtTriangle: 'triangle', diamond: 'diamond', flowChartDecision: 'diamond', rightArrow: 'arrow', notchedRightArrow: 'arrow', homePlate: 'arrow' };
const shapeOf = (geometry) => SHAPE[geometry] ?? (/^star/.test(geometry) ? 'star' : /callout/i.test(geometry) ? 'bubble' : 'rect');

/**
 * `slides` are in order: { n, title, words, links, tables, shapes, draw(save) }. `links` are the slides it leads to.
 * `draw` gives an advanced slide; `save(blob, key)` keeps a file and gives { kind, file }. What can't come along goes to `miss(slide, what)`.
 */
export async function readDeck(file, miss) {
  const zip = await openZip(file);
  const parts = new Map();
  async function part(name) {
    if (!parts.has(name)) parts.set(name, (async () => {
      const blob = await zip.blob(name);
      if (!blob) return null;
      const folder = name.slice(0, name.lastIndexOf('/') + 1);
      const relsFile = await zip.blob(`${folder}_rels/${name.slice(folder.length)}.rels`);
      const rels = new Map(relsFile ? kids(parse(await relsFile.text()), 'Relationship').map((r) => {
        const target = r.getAttribute('Target') ?? '';
        const outside = r.getAttribute('TargetMode') === 'External';
        return [r.getAttribute('Id'), { type: r.getAttribute('Type')?.split('/').pop(), outside, target: outside ? target : new URL(target, `zip:///${folder}`).pathname.slice(1) }];
      }) : []);
      return { name, xml: parse(await blob.text()), rels, to: (type) => [...rels.values()].find((x) => x.type === type)?.target };
    })());
    return parts.get(name);
  }

  const main = await part('ppt/presentation.xml');
  if (!main) throw new Error('That isn’t a PowerPoint file. In Google Slides, use File, Download, Microsoft PowerPoint.');
  const size = kid(main.xml, 'sldSz');
  const [W, H] = [num(size, 'cx', 12192000), num(size, 'cy', 6858000)];
  const k = Math.min(SHEET.w / W, SHEET.h / H);
  const [ox, oy] = [(SHEET.w - W * k) / 2, (SHEET.h - H * k) / 2];
  const points = (hundredths) => (hundredths / 100) * 12700 * k;
  const paths = kids(kid(main.xml, 'sldIdLst'), 'sldId').map((x) => main.rels.get(rid(x, 'id'))?.target);

  /** One slide with the layout, master and theme it's built on. */
  async function load(name, i) {
    const slide = await part(name);
    const layout = await part(slide.to('slideLayout'));
    const master = layout && await part(layout.to('slideMaster'));
    const theme = master && await part(master.to('theme'));
    const scheme = kid(theme?.xml, 'themeElements', 'clrScheme');
    const map = kid(slide.xml, 'clrMapOvr', 'overrideClrMapping') ?? kid(layout?.xml, 'clrMapOvr', 'overrideClrMapping') ?? kid(master?.xml, 'clrMap');
    const lost = (what) => miss(i + 1, what);

    function color(holder, own = null) {
      const el = kids(holder).find((x) => x.localName.endsWith('Clr'));
      if (!el) return null;
      const val = el.getAttribute('val');
      let rgb;
      if (el.localName === 'schemeClr') {
        if (val === 'phClr') { if (!own) return null; rgb = rgbOf(own.hex.slice(1)); } else {
          const found = kid(scheme, map?.getAttribute(val) ?? val);
          const c = found?.firstElementChild;
          const hex = c?.getAttribute('lastClr') ?? (c?.localName === 'srgbClr' ? c.getAttribute('val') : null);
          if (!hex) return null;
          rgb = rgbOf(hex);
        }
      } else if (el.localName === 'srgbClr') rgb = rgbOf(val);
      else if (el.localName === 'sysClr') rgb = rgbOf(el.getAttribute('lastClr') ?? '000000');
      else if (el.localName === 'prstClr') rgb = rgbOf(PRESET[val] ?? '808080');
      else return null;
      let alpha = 1;
      for (const m of kids(el)) {
        const v = num(m, 'val') / 100_000;
        if (m.localName === 'lumMod') rgb = brighter(rgb, v, 0);
        else if (m.localName === 'lumOff') rgb = brighter(rgb, 1, v);
        else if (m.localName === 'shade') rgb = rgb.map((x) => x * v);
        else if (m.localName === 'tint') rgb = rgb.map((x) => 1 - (1 - x) * v);
        else if (m.localName === 'alpha') alpha = v;
      }
      return { hex: hexOf(rgb), alpha };
    }
    const stopsOf = (grad, own) => kids(kid(grad, 'gsLst'), 'gs').map((g) => ({ at: num(g, 'pos') / 100_000, ...color(g, own) })).filter((x) => x.hex).sort((a, b) => a.at - b.at);
    /** null when nothing is said, { none } for no fill, or a colour. A blend becomes its middle colour. */
    function fill(el, own = null) {
      for (const f of kids(el)) {
        if (f.localName === 'noFill') return { none: true };
        if (f.localName === 'solidFill') return color(f, own);
        if (f.localName === 'gradFill') { const s = stopsOf(f, own); if (!s.length) return null; return { hex: hexOf([0, 1, 2].map((n) => s.reduce((t, x) => t + rgbOf(x.hex.slice(1))[n], 0) / s.length)), alpha: s.reduce((t, x) => t + x.alpha, 0) / s.length }; }
        if (f.localName === 'blipFill') return { blip: f };
      }
      return null;
    }
    const solid = (f) => (f?.hex && f.alpha >= 0.1 ? f : null);

    // Placeholders take what they don't say themselves from the layout, and that from the master

    const phOf = (sp) => kid(sp, 'nvSpPr', 'nvPr', 'ph') ?? kid(sp, 'nvPicPr', 'nvPr', 'ph') ?? kid(sp, 'nvGraphicFramePr', 'nvPr', 'ph');
    const FAMILY = { ctrTitle: 'title', title: 'title', subTitle: 'body', body: 'body', obj: 'body', dt: 'dt', ftr: 'ftr', sldNum: 'sldNum' };
    const family = (ph) => FAMILY[ph.getAttribute('type') ?? 'obj'] ?? 'body';
    function parents(sp) {
      const ph = phOf(sp);
      if (!ph) return [];
      const find = (from, exact) => {
        const places = all(kid(from?.xml, 'cSld', 'spTree'), 'ph');
        const hit = (exact && places.find((x) => (x.getAttribute('idx') ?? '0') === (ph.getAttribute('idx') ?? '0') && (x.getAttribute('type') ?? '') === (ph.getAttribute('type') ?? ''))) || (exact && ph.hasAttribute('idx') && places.find((x) => x.getAttribute('idx') === ph.getAttribute('idx'))) || places.find((x) => family(x) === family(ph));
        return hit?.parentNode.parentNode.parentNode;
      };
      return [find(layout, true), find(master, false)].filter(Boolean);
    }
    const txStyles = kid(master?.xml, 'txStyles');
    const themeFont = (name) => { const [, group, script] = /^\+(mj|mn)-(\w+)/.exec(name) ?? []; return group ? kid(theme?.xml, 'themeElements', 'fontScheme', group === 'mj' ? 'majorFont' : 'minorFont', { lt: 'latin', ea: 'ea', cs: 'cs' }[script] ?? 'latin')?.getAttribute('typeface') ?? '' : name; };

    /** The text of a shape or table cell: { paras, look, align, valign, lead }. A paragraph also has `pi`, its number in the file. */
    function lettering(sp, body, more = [], ink = null) {
      const ph = phOf(sp);
      const up = parents(sp);
      const bodies = [body, ...up.map((x) => kid(x, 'txBody'))].map((x) => kid(x, 'bodyPr'));
      const bodyAttr = (name) => bodies.find((x) => x?.hasAttribute(name))?.getAttribute(name);
      const styles = [kid(body, 'lstStyle'), ...more, ...up.map((x) => kid(x, 'txBody', 'lstStyle'))];
      const last = [ph ? kid(txStyles, { title: 'titleStyle', body: 'bodyStyle' }[family(ph)] ?? 'otherStyle') : null, ...(ph ? [] : [kid(main.xml, 'defaultTextStyle')])];
      const shrink = num(kid(bodies[0], 'normAutofit'), 'fontScale', 100_000) / 100_000;
      const lines = [];
      const counts = [];
      kids(body, 'p').forEach((p, pi) => {
        const pPr = kid(p, 'pPr');
        const level = `lvl${num(pPr, 'lvl') + 1}pPr`;
        const tiers = [...styles, ...last].map((x) => kid(x, level)).filter(Boolean);
        const own = styles.map((x) => kid(x, level)).filter(Boolean).map((x) => kid(x, 'defRPr')).filter(Boolean);
        const base = last.map((x) => kid(x, level, 'defRPr')).filter(Boolean);
        const look = (rPr) => {
          const from = [rPr, ...own, ...base].filter(Boolean);
          const attr = (name) => from.find((x) => x.hasAttribute(name))?.getAttribute(name);
          const face = themeFont(from.map((x) => kid(x, 'latin')?.getAttribute('typeface')).find(Boolean) ?? '+mn-lt');
          const tint = [rPr, ...own].filter(Boolean).map((x) => fill(x)).find((x) => x?.hex) ?? ink ?? base.map((x) => fill(x)).find((x) => x?.hex);
          return {
            size: clamp(Math.round(points(Number(attr('sz') ?? 1800) * shrink)), 8, 300), color: tint?.hex ?? color(parse('<x><a:schemeClr xmlns:a="a" val="tx1"/></x>'))?.hex ?? '#000000',
            b: attr('b') === '1' || attr('b') === 'true' || HEAVY.test(face), i: attr('i') === '1' || attr('i') === 'true', u: (attr('u') ?? 'none') !== 'none', s: (attr('strike') ?? 'noStrike') !== 'noStrike', font: FONT.find(([test]) => test.test(face))?.[1] ?? 'text', caps: attr('cap') === 'all',
          };
        };
        const bullet = [pPr, ...tiers].map((x) => kids(x, 'buNone', 'buChar', 'buAutoNum', 'buBlip')[0]).find(Boolean);
        const align = [pPr, ...tiers].find((x) => x?.hasAttribute('algn'))?.getAttribute('algn');
        const spacing = [pPr, ...tiers].map((x) => kid(x, 'lnSpc', 'spcPct')).find(Boolean);
        let line = { pi, runs: [], align, lead: spacing ? num(spacing, 'val', 100_000) / 100_000 : 1, list: false, look: look(kid(p, 'endParaRPr')) };
        lines.push(line);
        let any = false;
        for (const r of kids(p, 'r', 'fld', 'br')) {
          if (r.localName === 'br') { line = { ...line, runs: [], list: false }; lines.push(line); continue; }
          const t = (kid(r, 't')?.textContent ?? '').replace(/[\v\n\r]/g, ' ');
          const style = look(kid(r, 'rPr'));
          if (t) { line.runs.push({ t: style.caps ? t.toUpperCase() : t, ...style }); any = true; }
        }
        const lvl = num(pPr, 'lvl');
        if (any && bullet?.localName === 'buAutoNum') { counts[lvl] = (counts[lvl] ?? num(bullet, 'startAt', 1) - 1) + 1; counts.length = lvl + 1; const first = lines.find((x) => x.pi === pi); first.runs.unshift({ ...first.runs[0], t: `${counts[lvl]}. ` }); } else if (any) {
          counts.length = Math.min(counts.length, lvl);
          if (bullet && bullet.localName !== 'buNone') lines.find((x) => x.pi === pi).list = true;
        }
      });
      while (lines.length && !lines.at(-1).runs.length) lines.pop();
      const written = lines.find((x) => x.runs.length);
      if (!written) return null;
      if (lines.length > MOST.paras) lost('Some of a very long text');
      // Goes by the first words; the others say only what's different
      const { size: s0, color: c0, b, i: it, u, font } = written.runs[0];
      const paras = lines.slice(0, MOST.paras).map((x) => ({ list: x.list, pi: x.pi, runs: x.runs.map((r) => ({ t: r.t, ...(r.b !== b ? { b: r.b } : {}), ...(r.i !== it ? { i: r.i } : {}), ...(r.u !== u ? { u: r.u } : {}), ...(r.s ? { s: true } : {}), ...(r.size !== s0 ? { size: r.size } : {}), ...(r.color !== c0 ? { color: r.color } : {}), ...(r.font !== font ? { font: r.font } : {}) })) }));
      return {
        paras, font, size: s0, color: c0, bold: b, italic: it, underline: u, align: { ctr: 'center', r: 'right' }[written.align] ?? 'left',
        valign: { ctr: 'middle', b: 'bottom' }[bodyAttr('anchor')] ?? 'top', lead: clamp(1.15 * written.lead, 0.8, 3), nowrap: bodyAttr('wrap') === 'none',
      };
    }

    // Where things are. `frame` turns a group's own measures into the slide's.

    const whole = { x: 0, y: 0, sx: 1, sy: 1, r: 0, cx: 0, cy: 0 };
    function place(xfrm, frame) {
      const [off, ext] = [kid(xfrm, 'off'), kid(xfrm, 'ext')];
      if (!off || !ext) return null;
      let [w, hh] = [num(ext, 'cx') * frame.sx, num(ext, 'cy') * frame.sy];
      let [cx, cy] = [frame.x + num(off, 'x') * frame.sx + w / 2, frame.y + num(off, 'y') * frame.sy + hh / 2];
      if (frame.r) { const a = (frame.r * Math.PI) / 180; const [dx, dy] = [cx - frame.cx, cy - frame.cy]; [cx, cy] = [frame.cx + dx * Math.cos(a) - dy * Math.sin(a), frame.cy + dx * Math.sin(a) + dy * Math.cos(a)]; }
      let r = num(xfrm, 'rot') / 60_000 + frame.r;
      r = Math.round((((r + 180) % 360) + 360) % 360 - 180);
      return { x: ox + (cx - w / 2) * k, y: oy + (cy - hh / 2) * k, w: w * k, h: hh * k, r, flipH: xfrm.getAttribute('flipH') === '1', flipV: xfrm.getAttribute('flipV') === '1' };
    }
    function inner(grp, frame) {
      const xfrm = kid(grp, 'grpSpPr', 'xfrm');
      const [off, ext, chOff, chExt] = ['off', 'ext', 'chOff', 'chExt'].map((x) => kid(xfrm, x));
      if (!off || !num(chExt, 'cx') || !num(chExt, 'cy')) return frame;
      const [sx, sy] = [(num(ext, 'cx') / num(chExt, 'cx')) * frame.sx, (num(ext, 'cy') / num(chExt, 'cy')) * frame.sy];
      const [x, y] = [frame.x + num(off, 'x') * frame.sx, frame.y + num(off, 'y') * frame.sy];
      return { x: x - num(chOff, 'x') * sx, y: y - num(chOff, 'y') * sy, sx, sy, r: frame.r + num(xfrm, 'rot') / 60_000, cx: x + (num(ext, 'cx') * frame.sx) / 2, cy: y + (num(ext, 'cy') * frame.sy) / 2 };
    }
    /** Every shape of a tree, in order, with where it is and which groups it's in. */
    function flat(tree, from, frame = whole, groups = []) {
      return kids(tree).flatMap((el) => {
        if (el.localName === 'AlternateContent') { const pick = kid(el, 'Fallback'); return flat(pick?.children.length ? pick : kid(el, 'Choice'), from, frame, groups); }
        if (el.localName === 'grpSp') return flat(el, from, inner(el, frame), [...groups, el]);
        if (!['sp', 'pic', 'cxnSp', 'graphicFrame'].includes(el.localName)) return [];
        const at = place(kid(el, 'spPr', 'xfrm') ?? kid(el, 'xfrm') ?? parents(el).map((x) => kid(x, 'spPr', 'xfrm')).find(Boolean), frame);
        return at ? [{ el, from, at, groups }] : [];
      });
    }
    const nameOf = (el) => kids(el).map((x) => kid(x, 'cNvPr')).find(Boolean);
    const linkOf = (el, from = slide) => { const rel = el && from.rels.get(rid(el, 'id')); return rel?.type === 'slide' ? paths.indexOf(rel.target) : -1; };
    const linksIn = (el) => [...new Set(all(el, 'hlinkClick').map((x) => linkOf(x)).filter((x) => x >= 0))];
    const own = flat(kid(slide.xml, 'cSld', 'spTree'), slide);
    const title = own.map(({ el }) => { const ph = phOf(el); return ph && family(ph) === 'title' ? textOf(kid(el, 'txBody')).trim() : ''; }).find(Boolean) ?? '';
    const tables = own.filter(({ el }) => el.localName === 'graphicFrame' && all(el, 'tbl').length).map(({ el }) => kids(all(el, 'tbl')[0], 'tr').map((tr) => kids(tr, 'tc').map((tc) => ({ text: textOf(kid(tc, 'txBody')).trim(), to: linksIn(tc)[0] ?? -1 }))));
    const shapes = own.filter(({ el }) => el.localName !== 'graphicFrame').map(({ el, at, groups }) => ({ ...at, text: textOf(kid(el, 'txBody')).trim(), to: linksIn(el)[0] ?? groups.map((g) => linkOf(kid(g, 'nvGrpSpPr', 'cNvPr', 'hlinkClick'))).find((x) => x >= 0) ?? -1 }));

    /** What happens at which click: [{ click, kind: 'in' | 'out' | 'play', id, paras }], and how many clicks there are. */
    function timing() {
      const events = [];
      let clicks = 0;
      const seqs = all(kid(slide.xml, 'timing'), 'cTn').filter((x) => ['mainSeq', 'interactiveSeq'].includes(x.getAttribute('nodeType')));
      for (const seq of seqs) {
        const main = seq.getAttribute('nodeType') === 'mainSeq';
        for (const par of kids(kid(seq, 'childTnLst'), 'par')) {
          const effects = all(par, 'cTn').filter((x) => x.hasAttribute('presetClass'));
          const targets = (el) => all(el, 'spTgt').map((t) => ({ id: t.getAttribute('spid'), paras: kid(t, 'txEl', 'pRg') ? [num(kid(t, 'txEl', 'pRg'), 'st'), num(kid(t, 'txEl', 'pRg'), 'end')] : null }));
          const plays = all(par, 'cmd').filter((x) => /^(playFrom|togglePause|play)/.test(x.getAttribute('cmd') ?? '')).flatMap(targets);
          const moves = effects.filter((x) => ['entr', 'exit'].includes(x.getAttribute('presetClass')));
          if (!main && !moves.length) continue; // clips that start when they're clicked are counted at the end
          if (!main || /^click/i.test(effects[0]?.getAttribute('nodeType') ?? 'clickEffect')) clicks++;
          for (const { id } of plays) events.push({ click: clicks, kind: 'play', id });
          for (const x of moves) for (const t of new Map(targets(x).map((y) => [JSON.stringify(y), y])).values()) events.push({ click: clicks, kind: x.getAttribute('presetClass') === 'entr' ? 'in' : 'out', ...t });
          if (effects.some((x) => ['emph', 'path'].includes(x.getAttribute('presetClass')))) lost('Something that moves or changes colour stays still');
        }
      }
      return { events, clicks };
    }

    async function draw(save, isBoard = () => false) {
      const objs = [];
      const byId = new Map(); // the file's id for a shape → what came of it
      const file = async (rel, what) => {
        if (!rel || rel.outside || !zip.has(rel.target)) { lost(what); return null; }
        try { return await save(() => zip.blob(rel.target), rel.target, zip.size(rel.target)); } catch (error) { if (error.name === 'AbortError') throw error; lost(`${what} (${error.message})`); return null; }
      };
      async function picture(blipFill, from, at, geometry, line) {
        const media = await file(from.rels.get(rid(kid(blipFill, 'blip'))), 'A picture');
        if (media?.kind !== 'image') return null;
        const crop = kid(blipFill, 'srcRect');
        const [l, t, r, b] = ['l', 't', 'r', 'b'].map((x) => Math.max(0, num(crop, x) / 100_000));
        const [fw, fh] = [Math.max(0.02, 1 - l - r), Math.max(0.02, 1 - t - b)];
        const cut = l + r + t + b > 0.004;
        const stroke = line && solid(fill(line));
        return { type: 'image', ...box(at), media, fit: cut ? 'cover' : 'fill', zoom: cut ? clamp(1 / Math.max(fw, fh), 1, 10) : 1, px: l + r ? (l / (l + r)) * 100 : 50, py: t + b ? (t / (t + b)) * 100 : 50, bright: 1, blur: 0, flipX: at.flipH, flipY: at.flipV, mask: { round: 'round', ellipse: 'circle' }[shapeOf(geometry)] ?? null, stroke: stroke?.hex ?? null, sw: clamp(num(line, 'w', 12700) * k, 1, 60) };
      }
      const box = ({ x, y, w, h: hh, r }) => ({ x, y, w: Math.max(8, w), h: Math.max(8, hh), r });

      async function add({ el, from, at, groups }) {
        const made = [];
        const pr = kid(el, 'spPr');
        const geometry = kid(pr, 'prstGeom')?.getAttribute('prst') ?? parents(el).map((x) => kid(x, 'spPr', 'prstGeom')?.getAttribute('prst')).find(Boolean) ?? 'rect';
        const style = kid(el, 'style');
        const ref = (name) => { const x = kid(style, name); return x && num(x, 'idx') > 0 ? color(x) : null; };
        const ln = kid(pr, 'ln');
        const edge = solid(fill(ln) ?? ref('lnRef') ?? parents(el).map((x) => fill(kid(x, 'spPr', 'ln'))).find(Boolean));
        const sw = clamp(num(ln, 'w', 9525) * k, 1, 60);
        const dash = Boolean(kid(ln, 'prstDash') && kid(ln, 'prstDash').getAttribute('val') !== 'solid');
        const nv = kids(el)[0];
        const target = linksIn(nv)[0] ?? linksIn(kid(el, 'txBody'))[0] ?? groups.map((g) => linkOf(kid(g, 'nvGrpSpPr', 'cNvPr', 'hlinkClick'))).find((x) => x >= 0);
        if (target !== undefined && isBoard(target) && at.w * at.h < SHEET.w * SHEET.h * 0.4) return; // the way back to the board, which the host's page has
        if (target !== undefined && el.localName === 'sp' && isWayOn({ ...at, text: textOf(kid(el, 'txBody')).trim() })) return;

        if (el.localName === 'cxnSp' || geometry === 'line' || /^straightConnector/.test(geometry)) {
          if (!edge) return;
          const end = (name) => { const t = kid(ln, name)?.getAttribute('type'); return Boolean(t && t !== 'none'); };
          const [a, z] = [end('headEnd'), end('tailEnd')];
          let angle = (Math.atan2(at.h * (at.flipV ? -1 : 1), at.w * (at.flipH ? -1 : 1)) * 180) / Math.PI + at.r;
          if (a && !z) angle += 180;
          const [length, thick] = [Math.max(8, Math.hypot(at.w, at.h)), 30];
          made.push({ type: 'line', x: at.x + at.w / 2 - length / 2, y: at.y + at.h / 2 - thick / 2, w: length, h: thick, r: ((angle + 540) % 360) - 180, stroke: edge.hex, sw, dash, head: a && z ? 'both' : a || z ? 'end' : null });
        } else if (el.localName === 'pic') {
          const nvPr = kid(nv, 'nvPr');
          const kind = kid(nvPr, 'videoFile') ? 'video' : kid(nvPr, 'audioFile') || kid(nvPr, 'wavAudioFile') ? 'audio' : null;
          if (!kind) { const p = await picture(kid(el, 'blipFill'), from, at, geometry, ln); if (p) made.push(p); } else {
            const linked = from.rels.get(rid(kid(nvPr, kind === 'video' ? 'videoFile' : 'audioFile') ?? kid(nvPr, 'wavAudioFile'), 'link') ?? rid(kid(nvPr, 'wavAudioFile')));
            const inside = all(nvPr, 'media').map((x) => from.rels.get(rid(x))).find((x) => x && !x.outside && zip.has(x.target));
            const online = linked?.outside && readYouTube(linked.target);
            const media = online ? { kind: 'youtube', ...online, end: 0 } : await file(inside ?? linked, kind === 'video' ? 'A video' : 'A sound');
            if (media) {
              const heard = kind === 'audio' || media.kind === 'audio' || media.silent;
              const least = 150; // a sound's little speaker sign would be hard to see
              const spot = heard && at.w < least ? { ...at, x: at.x + at.w / 2 - least / 2, y: at.y + at.h / 2 - least / 2, w: least, h: least } : at;
              const { silent, ...plain } = media;
              made.push({ type: heard ? 'audio' : 'video', ...box(spot), media: plain, clip: true });
            }
          }
        } else if (el.localName === 'graphicFrame') {
          const table = all(el, 'tbl')[0];
          if (!table) { lost(`A ${{ chart: 'chart', diagram: 'diagram' }[kid(el, 'graphic', 'graphicData')?.getAttribute('uri')?.split('/').pop()] ?? 'thing from another program'}`); return; }
          const rows = kids(table, 'tr').slice(0, MOST.rows).map((tr) => kids(tr, 'tc').slice(0, MOST.columns));
          if (!rows[0]?.length) return;
          const cells = rows.map((row) => row.map((tc) => textOf(kid(tc, 'txBody')).trim().slice(0, MOST.cell)));
          const first = rows.flat().map((tc) => lettering(el, kid(tc, 'txBody'))).find(Boolean);
          const head = solid(fill(kid(rows[0][0], 'tcPr')));
          const rule = solid(fill(kid(rows[0][0], 'tcPr', 'lnB'))) ?? { hex: first?.color ?? '#ffffff' };
          const columns = Math.max(...cells.map((r) => r.length));
          made.push({ type: 'table', ...box(at), cells: cells.map((r) => [...r, ...Array(columns - r.length).fill('')]), font: first?.font ?? 'text', size: first?.size ?? 32, color: first?.color ?? '#ffffff', fill: head?.hex ?? null, stroke: rule.hex, headRow: Boolean(head) });
        } else {
          const ground = fill(pr) ?? ref('fillRef') ?? parents(el).map((x) => fill(kid(x, 'spPr'))).find(Boolean);
          const text = lettering(el, kid(el, 'txBody'), [], kid(style, 'fontRef') ? color(kid(style, 'fontRef')) : null);
          if (ground?.blip) { const p = await picture(ground.blip, from, at, geometry, ln); if (p) made.push(p); }
          const paint = solid(ground);
          const plain = { shape: shapeOf(geometry), fill: paint?.hex ?? null, stroke: ground?.blip ? null : edge?.hex ?? null, sw, dash, paras: [], font: 'text', size: 40, color: '#ffffff', bold: true, italic: false, underline: false, align: 'center', valign: 'middle', lead: 1.15 };
          if ((plain.fill || plain.stroke) && kid(pr, 'custGeom')) lost('A freely drawn shape became a rectangle');
          const spot = { ...box(at) };
          const see = paint && paint.alpha < 0.98;
          if ((plain.fill || plain.stroke) && (see || !text)) made.push({ type: 'box', ...spot, ...plain, ...(see ? { opacity: clamp(paint.alpha, 0.1, 1) } : {}) });
          if (text) {
            const { nowrap, ...rest } = text;
            if (nowrap) { const more = spot.w * 0.2; spot.w += more; spot.x -= rest.align === 'center' ? more / 2 : rest.align === 'right' ? more : 0; }
            made.push({ type: 'box', ...spot, ...plain, ...(see ? { fill: null, stroke: null } : {}), ...rest });
          }
        }
        const shadow = all(kid(pr, 'effectLst'), 'outerShdw').length > 0;
        const g = groups.length ? groupId(groups[0]) : null;
        for (const o of made) {
          Object.assign(o, { id: uid(), opacity: o.opacity ?? 1, step: 0, ...(shadow ? { shadow: true } : {}), ...(g ? { g } : {}) });
          objs.push(o);
        }
        for (const x of [el, ...groups]) { const id = nameOf(x)?.getAttribute('id') ?? kid(x, 'nvGrpSpPr', 'cNvPr')?.getAttribute('id'); if (from === slide && id) byId.set(id, [...(byId.get(id) ?? []), ...made]); }
      }
      const groupIds = new Map();
      const groupId = (g) => { if (!groupIds.has(g)) groupIds.set(g, uid()); return groupIds.get(g); };

      // Behind it: the background, then what the master and layout have on every slide
      const back = [slide, layout, master].filter(Boolean);
      const bgOf = back.map((p) => ({ p, bg: kid(p.xml, 'cSld', 'bg') })).find((x) => x.bg);
      const bgPr = kid(bgOf?.bg, 'bgPr');
      let [bg, bgMedia, bgFit] = [null, null, null];
      if (bgPr) {
        const grad = kid(bgPr, 'gradFill');
        const f = fill(bgPr);
        if (grad && stopsOf(grad).length > 1) { const stops = stopsOf(grad); const angle = num(kid(grad, 'lin'), 'ang') / 60_000; const media = await save(() => blend(stops, angle), `blend ${angle} ${JSON.stringify(stops)}`, 0).catch(() => null); bgMedia = media; bg = f?.hex; } else if (f?.blip) { const media = await file(bgOf.p.rels.get(rid(kid(f.blip, 'blip'))), 'The background picture'); bgMedia = media?.kind === 'image' ? media : null; if (bgMedia && isStretched(f.blip)) bgFit = 'fill'; } else bg = f?.hex;
      } else bg = color(kid(bgOf?.bg, 'bgRef'))?.hex;
      const off = (p) => p?.xml.getAttribute('showMasterSp') === '0';
      const behind = [...(off(slide) || off(layout) ? [] : flat(kid(master?.xml, 'cSld', 'spTree'), master)), ...(off(slide) ? [] : flat(kid(layout?.xml, 'cSld', 'spTree'), layout))].filter(({ el }) => !phOf(el));
      for (const x of [...behind, ...own]) await add(x);

      // When things happen
      const { events, clicks } = timing();
      const most = (n) => Math.min(MOST.steps, n);
      for (const [id, made] of byId) {
        const mine = events.filter((x) => x.id === id);
        const [come, go] = [mine.find((x) => x.kind === 'in' && !x.paras), mine.filter((x) => x.kind === 'out' && !x.paras)];
        for (const o of made) {
          if (come && !(go[0] && go[0].click < come.click)) o.step = most(come.click);
          const leaves = go.find((x) => x.click > o.step);
          if (leaves) o.until = most(leaves.click);
          for (const { click, paras } of mine.filter((x) => x.kind === 'in' && x.paras)) for (const p of o.paras ?? []) if (p.pi >= paras[0] && p.pi <= paras[1] && click > 0 && !p.step) p.step = most(click);
          if (o.clip) { const play = mine.find((x) => x.kind === 'play'); if (play) { if (play.click > o.step) o.play = most(play.click); } else o.waits = true; }
        }
      }
      let next = clicks;
      for (const o of objs) { if (o.waits) o.play = most(Math.max(++next, o.step + 1)); delete o.waits; delete o.clip; for (const p of o.paras ?? []) delete p.pi; }
      if (next > MOST.steps) lost(`Clicks after the first ${MOST.steps} happen together`);
      if (objs.length > MOST.objs) lost(`Everything after the first ${MOST.objs} things on it`);
      const notesPart = slide.to('notesSlide') && await part(slide.to('notesSlide'));
      const notes = notesPart ? all(notesPart.xml, 'sp').filter((x) => phOf(x)?.getAttribute('type') === 'body').map((x) => textOf(kid(x, 'txBody'))).join('\n').trim() : '';
      return { layout: 'free', text: '', media: null, bg: bg ?? (bgMedia ? BG : '#ffffff'), bgMedia, ...(bgFit && { bgFit }), objs: objs.slice(0, MOST.objs), notes: notes.slice(0, MOST.notes) };
    }
    const words = [title, ...shapes.map((x) => x.text), ...tables.flat(2).map((x) => x.text)].filter((x, n, list) => x && list.indexOf(x) === n);
    return { n: i + 1, title, words, links: linksIn(kid(slide.xml, 'cSld')), tables, shapes, draw, media: all(slide.xml, 'pic').length > 0 };
  }
  const slides = [];
  for (const [i, name] of paths.entries()) if (name && zip.has(name)) slides[i] = await load(name, i);
  return slides;
}

/** Whether a background picture is pulled to the slide's shape, rather than cut to it or repeated. */
function isStretched(blipFill) {
  const stretch = kid(blipFill, 'stretch');
  return Boolean(stretch) && [kid(stretch, 'fillRect'), kid(blipFill, 'srcRect')].every((x) => ['l', 't', 'r', 'b'].every((side) => num(x, side) === 0));
}

/** A blend of colours as a picture, as backgrounds hold a colour or a picture. */
async function blend(stops, angle) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 360 });
  const [c, a] = [canvas.getContext('2d'), (angle * Math.PI) / 180];
  const reach = (Math.abs(Math.cos(a)) * 640 + Math.abs(Math.sin(a)) * 360) / 2;
  const g = c.createLinearGradient(320 - Math.cos(a) * reach, 180 - Math.sin(a) * reach, 320 + Math.cos(a) * reach, 180 + Math.sin(a) * reach);
  for (const { at, hex } of stops) g.addColorStop(clamp(at, 0, 1), hex);
  c.fillStyle = g;
  c.fillRect(0, 0, 640, 360);
  return new Promise((done) => { canvas.toBlob(done, 'image/png'); });
}

/** Whether an MP4 has a picture track, going by the list of tracks in it. */
export async function hasPicture(blob) {
  const head = new Uint8Array(await blob.slice(4, 8).arrayBuffer());
  if (String.fromCharCode(...head) !== 'ftyp') return true;
  for (let at = 0; at + 8 <= blob.size;) {
    const box = new DataView(await blob.slice(at, at + 16).arrayBuffer());
    const type = String.fromCharCode(box.getUint8(4), box.getUint8(5), box.getUint8(6), box.getUint8(7));
    let size = box.getUint32(0);
    if (size === 1 && box.byteLength === 16) size = Number(box.getBigUint64(8));
    if (size === 0) size = blob.size - at;
    if (type === 'moov') return new TextDecoder('latin1').decode(await blob.slice(at, at + size).arrayBuffer()).includes('vide');
    if (size < 8) return true;
    at += size;
  }
  return true;
}
