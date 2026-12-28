// Questions from a list, as copied from a spreadsheet or typed, and where they go on a board. No page needed, so tests can use it.
import { emptyCategory, emptySlide, isEmptySlide, LIMITS, readNumber, slidesOf } from '/shared/board.js';

/** Cells of a spreadsheet's text: tabs between them, and quotes around one with line breaks in it. */
function cells(text) {
  const rows = [[]];
  let [cell, quoted, started] = ['', false, false];
  const endCell = () => { rows.at(-1).push(cell.trim()); [cell, started] = ['', false]; };
  for (let i = 0; i < text.length; i++) {
    const x = text[i];
    if (quoted) { if (x === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (x === '"') quoted = false; else cell += x; } else if (x === '"' && !started && /"\s*(\t|\n|$)/.test(text.slice(i + 1))) [quoted, started] = [true, true];
    else if (x === '\t') endCell();
    else if (x === '\n') { endCell(); rows.push([]); } else { cell += x; if (x.trim()) started = true; }
  }
  endCell();
  return rows;
}

const HEAD = /^(categor(y|ies)|topics?|points?|value|worth|questions?|answers?|clues?)$/i;
/**
 * Reads one question a line: "question, answer", with a category before them and maybe its points between. Between them goes a tab
 * (a spreadsheet does that by itself) or a |. Returns [{ category, value, question, answer }].
 */
export function readList(text) {
  const clean = String(text ?? '').replace(/\r\n?/g, '\n').trim();
  const rows = clean.includes('\t') ? cells(clean) : clean.split('\n').map((line) => line.split('|').map((x) => x.trim()));
  let last = '';
  return rows.filter((row) => row.some(Boolean) && !(row.filter(Boolean).length > 1 && row.filter(Boolean).every((x) => HEAD.test(x)))).map((row) => {
    let [category, value, rest] = ['', null, row];
    if (row.length >= 3) {
      [category, ...rest] = row;
      if (row.length >= 4 && (row[1] === '' || readNumber(row[1]) !== null)) { value = row[1] === '' ? null : readNumber(row[1]); rest = row.slice(2); }
      // A spreadsheet often names a category once, on its first line
      if (category) last = category; else category = last;
    }
    return { category: category.slice(0, LIMITS.category), value, question: (rest[0] ?? '').slice(0, LIMITS.text), answer: (rest[1] ?? '').slice(0, LIMITS.text) };
  }).filter((x) => x.question);
}

export const isFree = (clue) => ['question', 'answer'].every((side) => slidesOf(clue, side).every(isEmptySlide));
/** Puts a question in a square, which keeps its own points. */
export function fillSquare(category, r, clue) { category.clues[r] = { ...structuredClone(clue), value: category.clues[r].value }; }

/**
 * Puts `list` on `round`, only in empty squares. Named categories go in the one with that name, or else in an unnamed empty one or a
 * new one. Returns how many found a place.
 */
export function placeList(round, list) {
  let placed = 0;
  const { categories } = round;
  const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
  function columnFor(name) {
    const found = categories.find((c) => same(c.name, name)) ?? categories.find((c) => !c.name.trim() && !c.file && c.clues.every(isFree));
    if (found) { if (!found.name.trim()) found.name = name; return found; }
    if (categories.length >= LIMITS.categories) return null;
    categories.push({ ...emptyCategory(categories[0].clues.map((x) => x.value)), name });
    return categories.at(-1);
  }
  const slide = (text) => ({ ...emptySlide(), text });
  // Those with points go first, so nobody takes the square that's theirs
  for (const x of [...list].sort((a, b) => (a.value === null) - (b.value === null))) {
    let spot = null;
    const clue = x.clue ?? { value: 0, question: slide(x.question), answer: slide(x.answer) };
    if (x.category) {
      const column = columnFor(x.category);
      const r = column ? [column.clues.findIndex((y) => y.value === x.value && isFree(y)), column.clues.findIndex(isFree)].find((n) => n >= 0) : undefined;
      if (r !== undefined) spot = [column, r];
    } else {
      for (let r = 0; r < categories[0].clues.length && !spot; r++) { const column = categories.find((c) => isFree(c.clues[r])); if (column) spot = [column, r]; }
    }
    if (!spot) continue;
    fillSquare(spot[0], spot[1], clue);
    placed++;
  }
  return placed;
}
/** A whole category from another board. Returns how many of its questions didn't fit, or null if there's no room for it. */
export function placeCategory(round, category) {
  const values = round.categories[0].clues.map((x) => x.value);
  const made = { ...structuredClone(category), clues: values.map((value, r) => ({ ...structuredClone(category.clues[r] ?? emptyCategory([value]).clues[0]), value })) };
  const spare = round.categories.findIndex((c) => !c.name.trim() && !c.file && c.clues.every(isFree));
  if (spare >= 0) round.categories[spare] = made;
  else if (round.categories.length < LIMITS.categories) round.categories.push(made);
  else return null;
  return category.clues.slice(values.length).filter((x) => !isFree(x)).length;
}
