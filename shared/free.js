// Slides from the advanced editor: things placed anywhere on a sheet of 1280 x 720. Used by the server, which checks every
// field, and by the pages, which draw them (site/lib/free.js).
//
// free slide = { layout: 'free', text: '', media: null, bg, bgMedia, bgFit?, objs: [obj], notes }   (`notes` are for the host only)
// obj        = { id, type, x, y, w, h, r, opacity, step, until?, shadow, lock, g, ...by type }   (comes in at the host's click `step`, goes at `until`)
//   box        { shape, fill, stroke, sw, dash, paras, font, size, color, bold, italic, underline, align, valign, lead }
//   line       { stroke, sw, dash, head }
//   image      { media, fit, zoom, px, py, bright, blur, gray, flipX, flipY, mask, stroke, sw }
//   video, audio { media, play? }                                                          (`play`: the click that starts it)
//   table      { cells: [[text]], font, size, color, fill, stroke, headRow }
// paras      = [{ list, align?, step?, runs: [{ t, b, i, u, s, size, color, font }] }]   (a line or run says only what differs from its box)

export const SHEET = { w: 1280, h: 720 };
export const MOST = { slides: 10, objs: 60, steps: 30, paras: 60, runs: 200, words: 2000, notes: 2000, rows: 12, columns: 8, cell: 200 };
export const FONTS = {
  title: { name: 'Lilita', css: "Lilita, 'Arial Rounded MT Bold', system-ui, sans-serif" },
  text: { name: 'Figtree', css: 'Figtree, system-ui, sans-serif' },
  plain: { name: 'Arial', css: 'Arial, Helvetica, sans-serif' },
  serif: { name: 'Georgia', css: "Georgia, 'Times New Roman', serif" },
  type: { name: 'Typewriter', css: "'Courier New', Courier, monospace" },
};
export const GRADIENTS = {
  grape: 'linear-gradient(135deg, #2a2147, #8c46ae)', ocean: 'linear-gradient(135deg, #1a7fb3, #48d9ac)',
  sunset: 'linear-gradient(135deg, #f0324b, #ffc233)', dusk: 'linear-gradient(160deg, #1b1430, #5160bd)',
};
export const SHAPES = { rect: 'Rectangle', round: 'Rounded', ellipse: 'Circle', triangle: 'Triangle', diamond: 'Diamond', star: 'Star', bubble: 'Speech bubble', arrow: 'Block arrow' };
export const BG = '#2a2147';
export const ALIGNS = ['left', 'center', 'right', 'justify'];
/** How a line is aligned if it doesn't say so itself. Bullets start at the left. */
export const usualAlign = (o, para) => (para.list ? 'left' : o.align);

/** The clicks at which something happens on a slide, in order. */
export const stepsOf = (slide) => (slide.layout === 'free' ? [...new Set(slide.objs.flatMap((o) => [o.step, o.until, o.play, ...(o.paras ?? []).map((p) => p.step)]))].filter((n) => n > 0).sort((a, b) => a - b) : []);
/** What a slide shows after click `step`. Lines still to come keep their room, but not their words. */
export const atStep = (slide, step) => (slide.layout !== 'free' ? slide : { ...slide, objs: slide.objs.filter((o) => o.step <= step && !(o.until <= step)).map((o) => (o.paras?.some((p) => p.step > step)
  ? { ...o, paras: o.paras.map((p) => (p.step > step ? { ...p, off: true, runs: p.runs.map((r) => ({ ...r, t: r.t.replace(/\S/gu, 'n') })) } : p)) } : o)) });
/** The click that starts a sound or video. */
export const startOf = (o) => Math.max(o.step, o.play ?? 0);

export const wordsOf = (paras) => paras.map((p) => p.runs.map((r) => r.t).join('')).join('\n');
export const parasOf = (text) => String(text).split('\n').map((t) => ({ list: false, runs: t ? [{ t }] : [] }));
export const freeWords = (slide) => slide.objs.filter((o) => o.type === 'box' || o.type === 'table').map((o) => (o.type === 'box' ? wordsOf(o.paras) : o.cells.map((row) => row.join(' ')).join('\n')).trim()).filter(Boolean).join('\n');
/** Whether players would see anything of it. */
const isBlank = (o) => (o.type === 'box' ? !o.fill && !o.stroke && !wordsOf(o.paras).trim() : 'media' in o && !o.media);
export const isEmptyFree = (slide) => !slide.bgMedia && slide.objs.every(isBlank);

const wrong = (message) => Object.assign(new Error(message), { status: 400, expected: true });
const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const number = (value, least, most, fallback) => {
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw wrong('A slide has something without a size or place.');
  return Math.round(Math.min(most, Math.max(least, value)) * 100) / 100;
};
const color = (value, fallback) => (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback);
const oneOf = (value, list, fallback) => (list.includes(value) ? value : fallback);
const font = (value, fallback) => (Object.hasOwn(FONTS, value ?? '') ? value : fallback);
function words(value, most, what) {
  if (typeof value !== 'string') throw wrong(`${what} is missing.`);
  if (value.length > most) throw wrong(`${what} is too long. The most is ${most} characters.`);
  return value;
}
/** Only the settings that are on, so saved boards stay small. */
const flags = (o, ...names) => Object.fromEntries(names.filter((n) => o[n] === true).map((n) => [n, true]));

/** A click, if there is one. */
const at = (name, o) => { const n = Math.round(number(o[name], 0, MOST.steps, 0)); return n > 0 ? { [name]: n } : {}; };

function cleanRun(run) {
  if (!isObject(run)) throw wrong('A slide has broken text.');
  const clean = { t: words(run.t, MOST.words, 'Slide text').replace(/\n/g, ' ') };
  for (const flag of ['b', 'i', 'u', 's']) if (typeof run[flag] === 'boolean') clean[flag] = run[flag];
  if (run.size !== undefined) clean.size = number(run.size, 8, 300);
  if (color(run.color)) clean.color = color(run.color);
  if (font(run.font)) clean.font = run.font;
  return clean;
}
function cleanParas(paras) {
  if (!Array.isArray(paras) || paras.length > MOST.paras) throw wrong(`A text box holds at most ${MOST.paras} lines.`);
  const clean = paras.map((p) => {
    if (!isObject(p) || !Array.isArray(p.runs) || p.runs.length > MOST.runs) throw wrong('A slide has broken text.');
    return { list: p.list === true, ...(ALIGNS.includes(p.align) && { align: p.align }), ...at('step', p), runs: p.runs.map(cleanRun).filter((r) => r.t) };
  });
  if (wordsOf(clean).length > MOST.words) throw wrong(`A text box holds at most ${MOST.words} characters.`);
  return clean;
}
const lettering = (o) => ({ font: font(o.font, 'text'), size: number(o.size, 8, 300, 48), color: color(o.color, '#ffffff') });
const edge = (o) => ({ stroke: color(o.stroke, null), sw: number(o.sw, 1, 60, 4) });

const TYPES = {
  box: (o) => ({
    shape: oneOf(o.shape, Object.keys(SHAPES), 'rect'), fill: color(o.fill, null), ...edge(o), ...flags(o, 'dash'), paras: cleanParas(o.paras), ...lettering(o),
    bold: o.bold === true, italic: o.italic === true, underline: o.underline === true,
    align: oneOf(o.align, ALIGNS, 'center'), valign: oneOf(o.valign, ['top', 'middle', 'bottom'], 'middle'), lead: number(o.lead, 0.8, 3, 1.15),
  }),
  line: (o) => ({ stroke: color(o.stroke, '#ffffff'), sw: number(o.sw, 1, 60, 8), ...flags(o, 'dash'), head: oneOf(o.head, ['end', 'both'], null) }),
  image: (o, media) => ({
    media: media(o.media, ['image']), fit: oneOf(o.fit, ['cover', 'contain', 'fill'], 'cover'), zoom: number(o.zoom, 1, 10, 1), px: number(o.px, 0, 100, 50), py: number(o.py, 0, 100, 50),
    bright: number(o.bright, 0, 2, 1), blur: number(o.blur, 0, 60, 0), ...flags(o, 'gray', 'flipX', 'flipY'), mask: oneOf(o.mask, ['round', 'circle'], null), ...edge(o),
  }),
  video: (o, media) => ({ media: media(o.media, ['video', 'youtube']), ...at('play', o) }),
  audio: (o, media) => ({ media: media(o.media, ['audio', 'youtube', 'video']), ...at('play', o) }),
  table(o) {
    const { cells } = o;
    const columns = cells?.[0]?.length;
    if (!Array.isArray(cells) || cells.length > MOST.rows || !(columns >= 1 && columns <= MOST.columns) || cells.some((row) => !Array.isArray(row) || row.length !== columns)) throw wrong(`A table has at most ${MOST.rows} rows and ${MOST.columns} columns.`);
    return { cells: cells.map((row) => row.map((t) => words(t, MOST.cell, 'Text in a table'))), ...lettering(o), fill: color(o.fill, null), stroke: color(o.stroke, '#ffffff'), ...flags(o, 'headRow') };
  },
};

/** `media(value, kinds)` checks a file or video, or gives null (board.js has it). */
export function cleanFree(slide, media) {
  if (!Array.isArray(slide.objs) || slide.objs.length > MOST.objs) throw wrong(`A slide holds at most ${MOST.objs} things.`);
  const ids = new Set();
  return {
    layout: 'free', text: '', media: null,
    bg: Object.hasOwn(GRADIENTS, slide.bg ?? '') ? slide.bg : color(slide.bg, BG), bgMedia: media(slide.bgMedia, ['image']),
    ...(slide.bgMedia && slide.bgFit === 'fill' && { bgFit: 'fill' }), // pulled to the slide's shape, not cut to it
    objs: slide.objs.map((o) => {
      if (!isObject(o) || !Object.hasOwn(TYPES, o.type)) throw wrong('A slide has something unknown on it.');
      if (typeof o.id !== 'string' || !/^[\w-]{1,16}$/.test(o.id) || ids.has(o.id)) throw wrong('A slide has two things with the same name.');
      ids.add(o.id);
      return {
        id: o.id, type: o.type, x: number(o.x, -4000, 4000), y: number(o.y, -4000, 4000), w: number(o.w, 8, 5000), h: number(o.h, 8, 5000),
        r: number(o.r, -360, 360, 0), opacity: number(o.opacity, 0.1, 1, 1), step: Math.round(number(o.step, 0, MOST.steps, 0)), ...at('until', o),
        ...flags(o, 'shadow', 'lock'), ...(typeof o.g === 'string' && /^[\w-]{1,16}$/.test(o.g) ? { g: o.g } : {}), ...TYPES[o.type](o, media),
      };
    }),
    notes: words(slide.notes ?? '', MOST.notes, 'The host notes'),
  };
}
