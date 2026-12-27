// Text of the advanced editor: lines of runs (shared/free.js), never HTML. Places in it are { p, c }: line and character.

const LOOKS = ['b', 'i', 'u', 's', 'size', 'color', 'font'];
const look = (run) => JSON.stringify(LOOKS.map((k) => run[k] ?? null));
const without = ({ t, ...rest }) => rest;
const lengthOf = (para) => para.runs.reduce((n, r) => n + r.t.length, 0);
const cut = (runs, from, to = Infinity) => {
  let n = 0;
  return runs.map((r) => { const at = n; n += r.t.length; return { ...r, t: r.t.slice(Math.max(0, from - at), Math.max(0, to - at)) }; }).filter((r) => r.t);
};
function join(runs) {
  const joined = [];
  for (const run of runs) {
    if (!run.t) continue;
    if (joined.length && look(joined.at(-1)) === look(run)) joined.at(-1).t += run.t; else joined.push({ ...run });
  }
  return joined;
}

/** The runs between two places, cut to size. */
export const between = (paras, a, b) => paras.slice(a.p, b.p + 1).flatMap((para, i) => cut(para.runs, i === 0 ? a.c : 0, a.p + i === b.p ? b.c : Infinity));

/** Changes how the text between two places looks. `change` gets each run; what it sets to undefined goes back to the box's own look. */
export const restyle = (paras, a, b, change) => paras.map((para, p) => {
  if (p < a.p || p > b.p) return para;
  const [from, to] = [p === a.p ? a.c : 0, p === b.p ? b.c : lengthOf(para)];
  return { ...para, runs: join([...cut(para.runs, 0, from), ...cut(para.runs, from, to).map((r) => JSON.parse(JSON.stringify({ ...r, ...change(r) }))), ...cut(para.runs, to)]) };
});

/** Puts text in place of what's between two places. Returns { paras, at }, with `at` just after it. */
export function splice(paras, a, b, text) {
  const { runs, ...line } = paras[a.p];
  const format = without(cut(runs, 0, a.c).at(-1) ?? runs[0] ?? {});
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const made = lines.map((t) => ({ ...line, runs: t ? [{ ...format, t }] : [] }));
  made[0].runs = join([...cut(runs, 0, a.c), ...made[0].runs]);
  const last = made.at(-1);
  const at = { p: a.p + made.length - 1, c: lengthOf(last) };
  last.runs = join([...last.runs, ...cut(paras[b.p].runs, b.c)]);
  return { paras: [...paras.slice(0, a.p), ...made, ...paras.slice(b.p + 1)], at };
}

/**
 * Reads what's typed in a text box back, whatever the browser made of it. Only our own `data-f` counts as a look.
 * `marks` are { node, offset }, and come back in `at` as places.
 */
export function readWords(root, marks = []) {
  const paras = [];
  const at = marks.map(() => null);
  let line = null;
  const open = (list, step = 0) => { line = { list, step, runs: [], n: 0, broke: false }; paras.push(line); };
  const mark = (node, offset, more = 0) => marks.forEach((m, i) => { if (m.node === node && m.offset === offset) at[i] = line ? { p: paras.length - 1, c: line.n + more } : { p: paras.length, c: 0 }; });
  function walk(node, format) {
    if (node.nodeType === 3) {
      if (!line) open(false); else if (line.broke) open(line.list);
      for (let i = 0; i <= node.data.length; i++) mark(node, i, i);
      line.runs.push({ ...format, t: node.data.replace(/\n/g, ' ') });
      line.n += node.data.length;
      return;
    }
    if (node.nodeType !== 1) return;
    if (node.nodeName === 'BR') { if (!line) open(false); else if (line.broke) open(line.list); line.broke = true; return; }
    const block = node !== root && node.nodeName === 'DIV';
    if (block && (!line || line.n || line.broke)) open(node.dataset.list === '1', Number(node.dataset.step ?? 0));
    if (node.dataset.f) format = { ...format, ...JSON.parse(node.dataset.f) };
    [...node.childNodes].forEach((child, i) => { mark(node, i); walk(child, format); });
    mark(node, node.childNodes.length);
    if (block) line = null;
  }
  walk(root, {});
  if (!paras.length) open(false);
  const end = paras.at(-1);
  return { paras: paras.map(({ list, step, runs }) => ({ list, ...(step ? { step } : {}), runs: join(runs) })), at: at.map((x) => (x && x.p < paras.length ? x : { p: paras.length - 1, c: end.n })) };
}

/** Selects the text between two places, in a box as drawWords (free.js) drew it. */
export function selectWords(root, a, b = a) {
  const place = ({ p, c }) => {
    const line = root.children[p];
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) { if (c <= node.data.length) return [node, c]; c -= node.data.length; }
    return [line, 0];
  };
  getSelection().setBaseAndExtent(...place(a), ...place(b));
}
