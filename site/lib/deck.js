// Works out which slide of an imported quiz is what: a slide with links to many others is a board, and a question runs from the
// slide a square leads to, to the one that only leads back.
import { LIMITS } from '/shared/board.js';

export const LEAST = 5; // links that make a slide a board
const FILLER = /^(extra( slide)?|scores?|blank|spare|back( to( the)? (board|game|start|questions?))?|click to add .*)$/i;
const numberIn = (text) => { const found = /\d[\d,. ]*/.exec(text)?.[0].replace(/\D/g, ''); return found ? Math.min(LIMITS.value, Number(found)) : null; };
const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
/** Whether a question asks for a picture, like “bring me a screenshot” or “paste it into the channel”. */
export const wantsPicture = (words) => /\b(screen ?shots?|paste (it|them|your|a)|(send|bring|post|upload|show)( me| us| in)? (a|an|your|the) (\w+ )?(pic(ture)?|photo|image|selfie|drawing)s?)\b/i.test(words);
/** Whether a question asks to sort things. */
export const wantsOrder = (words) => /\b((sort|rank|order|arrange|organi[sz]e) (these|them|the|my|all|your)\b|(put|place|get|sort|rank|arrange|organi[sz]e) .{0,40}\bin (the )?(right |correct )?order)\b/i.test(words);
/** Whether a question asks to pick one, like “which of these”. */
export const wantsChoice = (words) => /\bwhich (one )?of (these|the|them)\b|\b(pick|choose) (one|the right)\b/i.test(words);
/** Whether there can be several right ones, which players can't tick. */
export const wantsSeveral = (words) => /\b(all (of (these|them|the ones) )?that (apply|are|do|fit)|(select|pick|choose|tick) (all|several|two|three|[2-9])\b)/i.test(words);
/** Whether a question asks where something is. */
export const wantsSpot = (words) => /\b(hiding|hidden|find|where['’]?s|where (is|are)|and where|spot the|point (to|at)|click (on )?the)\b/i.test(words);
export const tidy = (text) => text.replace(/\s+/g, ' ').trim();

/** A small button that only leads to another slide, like “Show answer” or “Start”: in a game the host does that. */
export const isWayOn = ({ text, w, h: tall }) => Boolean(text) && text.length <= 30 && w * tall < 1280 * 720 * 0.05;

/** The board on a slide: { columns: [{ name, cells: [{ text, to } | null] }], last: a slide that stands apart, or -1, aside: slides other buttons lead to } */
export function boardOn(slide) {
  let last = -1;
  let aside = [];
  let rows = slide.tables.find((t) => t.flat().filter((x) => x.to >= 0).length >= LEAST);
  if (!rows) {
    let squares = slide.shapes.filter((x) => x.to >= 0 && x.text);
    if (squares.length < LEAST) return null;
    // Buttons without points under the ones with points, like "Final" and "Scores", aren't squares
    const worth = squares.filter((x) => numberIn(x.text) !== null);
    const under = Math.max(...worth.map((x) => x.y + x.h / 2));
    const buttons = worth.length >= LEAST ? squares.filter((x) => numberIn(x.text) === null && x.y > under) : [];
    if (buttons.length) {
      squares = squares.filter((x) => !buttons.includes(x));
      last = (buttons.find((x) => /final|last/i.test(x.text)) ?? (buttons.length === 1 ? buttons[0] : null))?.to ?? -1;
      aside = buttons.map((x) => x.to).filter((x) => x !== last);
    }
    const spread = (at, size) => { const step = middle(squares.map((x) => x[size])) / 2; const lines = []; for (const v of squares.map((x) => x[at] + x[size] / 2).sort((a, b) => a - b)) if (!lines.length || v - lines.at(-1) > step) lines.push(v); return lines; };
    const [xs, ys] = [spread('x', 'w'), spread('y', 'h')];
    const near = (list, v) => list.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(list[best] - v) ? i : best), 0);
    const grid = [xs.map(() => ({ text: '', to: -1 })), ...ys.map(() => xs.map(() => ({ text: '', to: -1 })))];
    for (const x of squares) { const spot = grid[near(ys, x.y + x.h / 2) + 1]; const c = near(xs, x.x + x.w / 2); if (spot[c].to < 0) spot[c] = x; }
    for (const x of slide.shapes) { const c = near(xs, x.x + x.w / 2); if (x.to < 0 && x.text && x.y + x.h / 2 < ys[0] && x.w < 900 && !grid[0][c].text) grid[0][c] = x; }
    rows = grid;
  }
  const links = (row) => row.filter((x) => x.to >= 0);
  const apart = rows.findLastIndex((row, r) => r > 1 && links(row).length === 1 && (/final|last/i.test(links(row)[0].text) || (r === rows.length - 1 && numberIn(links(row)[0].text) === null)));
  if (apart > 0) [last, rows] = [links(rows[apart])[0].to, rows.filter((_, r) => r !== apart)];
  const from = rows.findIndex((row) => links(row).length > 0);
  const head = rows.slice(0, from).findLast((row) => row.some((x) => x.text)) ?? [];
  const body = rows.slice(from).filter((row) => links(row).length);
  const columns = Array.from({ length: Math.max(...body.map((r) => r.length)) }, (_, c) => ({ name: tidy(head[c]?.text ?? ''), cells: body.map((r) => (r[c]?.to >= 0 ? r[c] : null)) })).filter((x) => x.cells.some(Boolean));
  return { columns, last, aside };
}

/** What every slide is for: { rounds, cover, intro, final, left } with slides' numbers in the list. */
export function sortDeck(slides) {
  /** Nothing on it but a note to oneself, like "extra slide" or "score". */
  const isFiller = (s) => { const texts = s.words.filter((x) => x !== s.title).map(tidy); return !s.media && (texts.length ? texts : [s.title]).every((x) => FILLER.test(x)); };
  const boards = new Map(slides.flatMap((s, i) => { const b = s && s.links.length >= LEAST ? boardOn(s) : null; return b ? [[i, b]] : []; }));
  const used = new Set(boards.keys());
  const starts = new Set([...boards.values()].flatMap((b) => [b.last, ...b.aside, ...b.columns.flatMap((c) => c.cells.map((x) => x?.to ?? -1))]).filter((x) => x >= 0));
  function run(start) {
    const list = [];
    const ahead = []; // where buttons on its slides lead, like "Answer"
    const free = (i) => i < slides.length && !boards.has(i) && !used.has(i) && (i === start || !starts.has(i));
    for (let i = start; i !== undefined && free(i);) {
      if (!slides[i]) { i++; continue; }
      used.add(i);
      if (!isFiller(slides[i]) || i === start) list.push(i);
      ahead.push(...slides[i].links);
      // A button to the answer goes before one back to the board: many slides have both
      const next = ahead.find((x) => slides[x] && free(x));
      i = next ?? (slides[i].links.some((x) => boards.has(x) || starts.has(x)) ? undefined : i + 1);
    }
    return list;
  }
  const split = (list) => (list.length > 1 ? { question: list.slice(0, -1), answer: list.slice(-1) } : { question: list, answer: [] });
  const rounds = [...boards.values()].map((b) => ({
    columns: b.columns.map((c) => {
      const cells = c.cells.map((x) => x && !used.has(x.to) ? { ...split(run(x.to)), label: tidy(x.text), value: numberIn(x.text) } : { question: [], answer: [], label: '', value: null });
      // A category without a name on the board often has it on its slides
      const titles = cells.flatMap((x) => x.question).map((i) => tidy(slides[i].title.replace(/[-–—:|]*\s*[$€£]?\s*\d[\d,.]*\*?\s*$/, '')));
      const common = titles.sort((p, q) => titles.filter((t) => t === q).length - titles.filter((t) => t === p).length)[0] ?? '';
      return { name: c.name || common, named: !c.name && Boolean(common), cells };
    }),
  }));
  let lastStart = [...boards.values()].map((b) => b.last).find((x) => x >= 0 && !used.has(x)) ?? -1;
  if (lastStart < 0) lastStart = slides.findIndex((s, i) => s && !used.has(i) && boards.size && i > [...boards.keys()][0] && /\bfinal\b/i.test(s.title || s.words[0] || ''));
  const final = lastStart >= 0 ? split(run(lastStart)) : null;
  const first = [...boards.keys()][0] ?? -1;
  let intro = [];
  if (first >= 0) intro = slides.flatMap((s, i) => (s && i < first && !used.has(i) && !isFiller(s) ? [i] : []));
  else {
    // No board to go by: a question, its answer, and so on
    const list = slides.flatMap((s, i) => (s && !isFiller(s) ? [i] : [])).slice(0, LIMITS.categories * LIMITS.rows * 2);
    const pairs = Array.from({ length: Math.ceil(list.length / 2) }, (_, n) => ({ question: [list[n * 2]], answer: list.slice(n * 2 + 1, n * 2 + 2), label: '', value: null }));
    const rows = pairs.length > LIMITS.categories * 5 ? LIMITS.rows : Math.min(5, pairs.length);
    rounds.push({ columns: Array.from({ length: Math.ceil(pairs.length / rows) }, (_, c) => ({ name: '', named: false, cells: Array.from({ length: rows }, (__, r) => pairs[c * rows + r] ?? { question: [], answer: [], label: '', value: null }) })) });
    list.forEach((i) => used.add(i));
  }
  intro.forEach((i) => used.add(i));
  // The slide a deck opens with is its title page, unless that's already the rules
  const cover = intro.length && !/\b(rules?|how (to|it|this)|instructions?|scoring)\b/i.test(slides[intro[0]].title || slides[intro[0]].words[0] || '') ? intro.splice(0, 1) : [];
  return { rounds, cover, intro, final, guessed: first < 0, left: slides.flatMap((s, i) => (s && !used.has(i) ? [i] : [])) };
}

const textOf = (o) => tidy(o.paras.map((p) => p.runs.map((r) => r.t).join('')).join(' '));
/** Pictures on a slide the way one reads them: row by row, from the left. */
function inRows(images) {
  const rows = [];
  for (const o of [...images].sort((a, b) => a.y + a.h / 2 - b.y - b.h / 2)) {
    const middle = o.y + o.h / 2;
    const row = rows.at(-1);
    if (row && middle - row.at < Math.min(o.h, row.h) / 2) row.list.push(o); else rows.push({ at: middle, h: o.h, list: [o] });
  }
  return rows.flatMap((r) => r.list.sort((a, b) => a.x - b.x));
}
/** The words right above or below a picture, if they're no wider than a caption. */
function captions(slide, images) {
  const free = slide.objs.filter((o) => o.type === 'box' && textOf(o) && textOf(o).length <= 60 && o.w < 600);
  const near = images.flatMap((image) => free.map((box) => {
    const aside = Math.abs(image.x + image.w / 2 - box.x - box.w / 2);
    const gap = Math.min(Math.abs(image.y - box.y - box.h), Math.abs(box.y - image.y - image.h));
    return { image, box, far: gap + aside / 3, fits: gap < 60 && aside < Math.max(image.w, box.w) / 2 };
  })).filter((x) => x.fits).sort((a, b) => a.far - b.far);
  const [found, taken] = [new Map(), new Set()];
  for (const { image, box } of near) if (!found.has(image) && !taken.has(box)) { found.set(image, textOf(box)); taken.add(box); }
  return found;
}
/**
 * The things to sort on a question's slides, in the right order if the answer's slides tell: by the numbers beside the same
 * pictures there, or else by where they are. { items: [{ name, file }], known: whether that worked }
 */
export function itemsFrom(question, answer, most) {
  const pictures = (slide) => (slide.layout === 'free' ? slide.objs.filter((o) => o.type === 'image' && o.media?.file) : []);
  const slide = [...question].sort((a, b) => pictures(b).length - pictures(a).length)[0];
  const images = inRows(pictures(slide)).filter((o, i, all) => all.findIndex((x) => x.media.file === o.media.file) === i).slice(0, most);
  if (images.length < 3) return { items: [], known: false };
  const names = captions(slide, images);
  const items = images.map((o) => ({ name: (names.get(o) ?? '').replace(/^\d+[.)]\s*/, ''), file: o.media.file }));
  for (const other of answer) {
    const there = inRows(pictures(other)).filter((o) => items.some((x) => x.file === o.media.file));
    if (new Set(there.map((o) => o.media.file)).size !== items.length || there.length !== items.length) continue;
    const said = captions(other, there);
    const numbers = there.map((o) => Number(/^#?(\d+)[.)](?!\d)/.exec(said.get(o) ?? '')?.[1] ?? NaN));
    const sorted = numbers.every((n) => n > 0) && new Set(numbers).size === numbers.length ? there.map((o, i) => [numbers[i], o]).sort((a, b) => a[0] - b[0]).map(([, o]) => o) : there;
    return { items: sorted.map((o) => items.find((x) => x.file === o.media.file)), known: true };
  }
  return { items, known: false };
}

/**
 * What there is to pick from on a question's slides: its pictures, or else the lines of a list. The right one is known if the
 * answer's slides have only that one left of them, or if it's the one line there that looks different.
 * { items: [{ name, file, right? }], known }
 */
export function optionsFrom(question, answer, most) {
  const wordsOf = (p) => tidy(p.runs.map((r) => r.t).join(''));
  const bare = (t) => t.replace(/^\(?([a-h]|\d{1,2})[.)]\s+/i, '');
  const short = (t) => (t.length > LIMITS.option ? `${t.slice(0, LIMITS.option - 1).trimEnd()}…` : t);
  const boxes = (slide) => (slide.layout === 'free' ? slide.objs.filter((o) => o.type === 'box') : []);
  const lists = (slide) => (slide.layout === 'free' ? boxes(slide).map((o) => o.paras.map(wordsOf).filter(Boolean)) : [slide.text.split('\n').map(tidy).filter(Boolean).slice(1)]);
  // One line may go on and on: that's cut short
  const list = question.flatMap(lists).filter((x) => x.length >= 3 && x.length <= most && x.filter((t) => t.length <= LIMITS.option).length >= Math.max(3, x.length - 1)).sort((a, b) => b.length - a.length)[0] ?? [];
  const pictures = itemsFrom(question, [], most).items;
  const items = pictures.length ? pictures : list.map((t) => ({ name: short(bare(t)), file: null }));

  const files = new Set(answer.flatMap((s) => (s.layout === 'free' ? s.objs.map((o) => o.media?.file) : [s.media?.file])).filter(Boolean));
  const same = (t) => short(bare(tidy(t))).toLowerCase();
  const lines = answer.flatMap((s) => (s.layout === 'free' ? boxes(s).flatMap((o) => o.paras.filter(wordsOf).map((p) => { const r = p.runs.find((x) => x.t.trim()); return { t: same(wordsOf(p)), look: [r.color ?? o.color, r.b ?? o.bold, r.u ?? o.underline].join() }; })) : s.text.split('\n').map((t) => ({ t: same(t), look: '' }))));
  const there = items.map((x) => (x.file ? null : lines.find((l) => l.t === x.name.toLowerCase())));
  const looks = there.map((x) => x?.look);
  const apart = there.length > 2 && there.every(Boolean) && new Set(looks).size === 2 ? looks.findIndex((x) => looks.indexOf(x) === looks.lastIndexOf(x)) : -1;
  const right = apart >= 0 ? [items[apart]] : items.filter((x, i) => (x.file ? files.has(x.file) : there[i]));
  const known = right.length === 1;
  return { items: items.map((x) => (known && x === right[0] ? { ...x, right: true } : x)), known };
}
