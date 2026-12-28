// Turns a PowerPoint or Google Slides quiz into a board. lib/pptx.js reads the slides, lib/deck.js works out which is what.
import { cleanBoard, emptyClue, emptySlide, emptyStep, LIMITS, roundName, setSlides, slidesOf } from '/shared/board.js';
import { MOST } from '/shared/free.js';
import { api, h, toast } from '../lib/dom.js';
import { makeSheet } from '../lib/free.js';
import { itemsFrom, LEAST, optionsFrom, sortDeck, tidy, wantsChoice, wantsOrder, wantsPicture, wantsSeveral, wantsSpot } from '../lib/deck.js';
import { hasPicture, readDeck } from '../lib/pptx.js';
import { upload } from '../lib/upload.js';

/** Letters are a little wider or narrower here than in PowerPoint, so text that would spill out of its box gets smaller. */
async function fitWords(slide, bench) {
  const sheet = makeSheet({ still: true });
  bench.replaceChildren(sheet.el);
  for (let round = 0; round < 8; round++) {
    sheet.draw(slide);
    const over = slide.objs.filter((o) => o.type === 'box' && o.paras.length && sheet.nodes.get(o.id).words.offsetHeight > Math.max(o.h, o.size * 1.4) * 1.03);
    if (!over.length) break;
    for (const o of over) { o.size = Math.max(8, Math.round(o.size * 0.94)); for (const r of o.paras.flatMap((p) => p.runs)) if (r.size) r.size = Math.max(8, Math.round(r.size * 0.94)); }
  }
  sheet.destroy();
}

export async function importDeck(file, { say = () => {}, signal } = {}) {
  const missed = new Map(); // what → the slides it was on
  const miss = (n, what) => { if (!missed.has(what)) missed.set(what, new Set()); missed.get(what).add(n); };
  const stop = () => signal?.throwIfAborted();
  say('Reading the slides…');
  const slides = await readDeck(file, miss);
  stop();
  const plan = sortDeck(slides);
  if (!plan.rounds.some((r) => r.columns.length)) throw new Error('There’s nothing in those slides to make a board from.');
  await Promise.all(['400 48px Lilita', '800 48px Figtree', '400 48px Figtree'].map((x) => document.fonts.load(x)));

  const saved = new Map();
  let now = '';
  async function save(read, key, size) {
    if (!saved.has(key)) saved.set(key, (async () => {
      if (size > 50e6) throw new Error('over 50 MB');
      let blob = await read();
      stop();
      if (/\.(bmp|tiff?|emf|wmf|svg)$/i.test(key)) {
        const bitmap = await createImageBitmap(blob).catch(() => { throw new Error('a kind of picture browsers can’t show'); });
        const canvas = Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height });
        canvas.getContext('2d').drawImage(bitmap, 0, 0);
        blob = await new Promise((done) => { canvas.toBlob(done, 'image/png'); });
      }
      const media = await upload(blob, { signal, progress: (n) => say(`${now}, sending a file, ${n}%`), again: () => say(`${now}, a file didn’t get through. Trying again…`) });
      stop();
      return media.kind === 'video' && !await hasPicture(blob) ? { ...media, silent: true } : media;
    })());
    return { ...await saved.get(key) };
  }

  const bench = h('div.import-bench', { 'aria-hidden': 'true' });
  document.body.append(bench);
  const isBoard = (i) => slides[i]?.links.length >= LEAST;
  let done = 0;
  let sendIns = 0;
  const [sorted, unsorted] = [[], []]; // questions about putting things in order
  const [picks, unpicked, spots] = [[], [], []]; // about picking one, with the right one known or not, and about finding something
  const total = plan.cover.length + plan.intro.length + [...plan.rounds.flatMap((r) => r.columns.flatMap((c) => c.cells)), plan.final].reduce((n, x) => n + (x ? x.question.length + x.answer.length : 0), 0);
  async function make(list) {
    const out = [];
    if (list.length > MOST.slides) miss(slides[list[MOST.slides]].n, `Slides after the first ${MOST.slides} of one part`);
    for (const i of list.slice(0, MOST.slides)) {
      now = `Slide ${++done} of ${total}`;
      say(now);
      const slide = await slides[i].draw(save, isBoard);
      stop();
      await fitWords(slide, bench);
      out.push(slide);
    }
    return out.length ? out : [emptySlide()];
  }
  async function fillIn(clue, x) {
    setSlides(clue, 'question', await make(x.question));
    setSlides(clue, 'answer', await make(x.answer));
    const said = x.question.map((i) => slides[i].words.join(' ')).join(' ');
    if (wantsOrder(said)) {
      const { items, known } = itemsFrom(slidesOf(clue, 'question'), slidesOf(clue, 'answer'), LIMITS.items);
      if (items.length) { Object.assign(clue, { reply: 'order', ...(!known && { judged: true }), items: items.map((y) => ({ ...y, name: y.name.slice(0, LIMITS.item) })) }); (known ? sorted : unsorted).push(slides[x.question[0]].n); }
    } else if (x.question.length && !wantsPicture(said)) {
      const { items, known } = optionsFrom(slidesOf(clue, 'question'), slidesOf(clue, 'answer'), LIMITS.items);
      // A list of lines is there to pick from. Pictures may just be pictures, so there it takes the words too
      if (items.length && !wantsSeveral(said) && (!items[0].file || wantsChoice(said))) { Object.assign(clue, { reply: 'choice', items: items.map((y) => ({ ...y, name: y.name.slice(0, LIMITS.option) })) }); (known ? picks : unpicked).push(slides[x.question[0]].n); } else if (wantsSpot(said) && clue.question.objs?.some((o) => o.type === 'image')) { clue.reply = 'spot'; spots.push(slides[x.question[0]].n); }
    }
    if (/[*?!]/.test(x.label)) clue.question.notes = `On the board: ${x.label}\n${clue.question.notes ?? ''}`.trim();
    return clue;
  }
  const board = { title: tidy(file.name.replace(/\.pptx?$/i, '')).slice(0, LIMITS.title) || 'Imported board', rounds: [] };
  try {
    if (plan.cover.length) board.cover = await make(plan.cover);
    if (plan.intro.length) board.intro = await make(plan.intro);
    for (const round of plan.rounds.slice(0, LIMITS.rounds)) {
      const categories = [];
      for (const column of round.columns.slice(0, LIMITS.categories)) {
        const clues = [];
        for (const [r, x] of column.cells.slice(0, LIMITS.rows).entries()) {
          const beside = round.columns.map((c) => c.cells[r]?.value).find((v) => v !== null && v !== undefined);
          const clue = await fillIn(emptyClue(x.value ?? beside ?? (r + 1) * 100), x);
          if (!clue.reply && wantsPicture(x.question.map((i) => slides[i].words.join(' ')).join(' '))) { clue.reply = 'image'; sendIns += 1; }
          clues.push(clue);
        }
        categories.push({ name: column.name.slice(0, LIMITS.category), clues });
      }
      board.rounds.push({ type: 'grid', categories });
    }
    if (plan.final) {
      const said = [...plan.final.question, ...plan.final.answer].map((i) => /(?:up to|max(?:imum)?(?: of)?)\s*[$€£]?\s*(\d[\d,]*)/i.exec(slides[i].words.join(' '))?.[1]).find(Boolean);
      const top = Math.max(...board.rounds.flatMap((r) => r.categories.flatMap((c) => c.clues.map((x) => x.value))));
      const cap = Math.min(LIMITS.cap, said ? Number(said.replace(/,/g, '')) : top);
      // Slides up to the one that asks for wagers come before those, and the others go with the question
      const asks = plan.final.question.findIndex((i) => /\bwagers?\b/i.test(slides[i].words.join(' ')));
      const first = asks >= 0 && asks < plan.final.question.length - 1 ? plan.final.question.slice(0, asks + 1) : [];
      const last = emptyStep('question', Math.min(LIMITS.value, cap));
      const steps = [emptyStep('wager', cap), last];
      if (first.length) { const shown = emptyStep('slides'); setSlides(shown, 'question', await make(first)); steps.unshift(shown); }
      await fillIn(last, { ...plan.final, question: plan.final.question.slice(first.length), label: '' });
      board.final = { name: '', steps };
    }
  } finally { bench.remove(); }

  say('Saving…');
  const clean = cleanBoard(board);
  stop();
  const { id } = await api('/api/boards', { method: 'POST', body: {} });
  try { await api(`/api/boards/${id}`, { method: 'PUT', body: { version: (await api(`/api/boards/${id}`)).version, board: clean } }); } catch (error) { await api(`/api/boards/${id}`, { method: 'DELETE' }).catch(() => {}); throw error; }

  // What came of it
  const cells = plan.rounds.flatMap((r) => r.columns.flatMap((c) => c.cells));
  const list = (numbers) => { const all = [...numbers].sort((a, b) => a - b); return `${all.length === 1 ? 'slide' : 'slides'} ${all.slice(0, 12).join(', ')}${all.length > 12 ? ' and more' : ''}`; };
  const notes = [];
  if (plan.guessed) notes.push('No slide links to the questions, so the slides were taken in turn: question, answer, question, answer. Check them, and set the categories and points.');
  for (const [r, round] of plan.rounds.entries()) for (const c of round.columns) if (c.named) notes.push(`A category without a name on ${roundName(clean, r)} is called “${c.name}”, as on its slides.`);
  const bare = cells.filter((x) => x.question.length && !x.answer.length).length;
  if (bare) notes.push(`${bare} ${bare === 1 ? 'question has' : 'questions have'} no answer slide.`);
  const stars = cells.filter((x) => /[*?!]/.test(x.label)).length;
  if (stars) notes.push(`${stars} squares had a mark, like 1000*. The board shows only the points; the mark is in the host’s notes.`);
  if (sendIns) notes.push(`${sendIns} ${sendIns === 1 ? 'question asks' : 'questions ask'} for a picture, so players send one in there instead of buzzing. You can change that in the question.`);
  if (sorted.length) notes.push(`Players put things in order for the ${sorted.length === 1 ? 'question' : 'questions'} on ${list(sorted)}. The right order comes from the answer’s slide, so check it.`);
  if (unsorted.length) notes.push(`Players put things in order for the ${unsorted.length === 1 ? 'question' : 'questions'} on ${list(unsorted)}, but the right order wasn’t clear, so the host picks who did best. You can set an order in the question instead.`);
  if (picks.length) notes.push(`Whoever buzzes picks an option for the ${picks.length === 1 ? 'question' : 'questions'} on ${list(picks)}. The right one comes from the answer’s slide, so check it.`);
  if (unpicked.length) notes.push(`Whoever buzzes picks an option for the ${unpicked.length === 1 ? 'question' : 'questions'} on ${list(unpicked)}, but the slides don’t say which is right. Tick it in the question, or the host judges.`);
  if (spots.length) notes.push(`Whoever buzzes clicks a spot on the slide for the ${spots.length === 1 ? 'question' : 'questions'} on ${list(spots)}.`);
  if (plan.left.length) notes.push(`Left out, as nothing leads to them: ${list(plan.left.map((i) => slides[i].n))}.`);
  for (const [what, on] of missed) notes.push(`${what}: ${list(on)}.`);
  return { id, questions: cells.filter((x) => x.question.length).length, rounds: clean.rounds.length, cover: Boolean(clean.cover), intro: clean.intro?.length ?? 0, final: Boolean(clean.final), notes };
}

const slidesId = (link) => /docs\.google\.com\/presentation\/(?:u\/\d+\/)?d\/([\w-]{20,100})/.exec(link)?.[1];

export function openImport() {
  const work = new AbortController();
  const dialog = h('dialog.import', { onclose() { work.abort(); dialog.remove(); } });
  const picker = h('input', { type: 'file', accept: '.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation', hidden: true, onchange() { start(this.files[0]); } });
  const link = h('input', { type: 'url', placeholder: 'https://docs.google.com/presentation/d/…', onkeydown(e) { if (e.key === 'Enter') { e.preventDefault(); fromGoogle(); } } });
  const drop = h('button.drop', { type: 'button', onclick: () => picker.click(), ondragover(e) { e.preventDefault(); drop.classList.add('over'); }, ondragleave() { drop.classList.remove('over'); }, ondrop(e) { e.preventDefault(); drop.classList.remove('over'); start(e.dataTransfer.files[0]); } }, h('strong', {}, 'Choose a PowerPoint file'), h('span', {}, 'or drop one here (.pptx)'));
  const close = (name = 'Cancel') => h('button.button', { onclick: () => dialog.close() }, name);
  function choose() {
    dialog.replaceChildren(h('h2', {}, 'Import slides'), h('p', {}, 'Your slides become a board you can change. It works best when the board slide links to each question, and each answer links back.'), drop, picker,
      h('label.field', {}, h('span', {}, 'Or paste a Google Slides link'), h('div.link-row', {}, link, h('button.button', { onclick: fromGoogle }, 'Import')), h('small', {}, 'Share the slides so that anyone with the link can view.')), h('div.row.end', {}, close()));
  }
  async function start(source) {
    if (!source) return;
    const status = h('p', { role: 'status' }, 'Reading the slides…');
    dialog.replaceChildren(h('h2', {}, 'Importing'), status, h('p.hint', {}, 'Keep this page open. A game with many videos takes a few minutes.'), h('div.row.end', {}, close('Stop')));
    try {
      const file = typeof source === 'function' ? await source() : source;
      if (/\.ppt$/i.test(file.name)) throw new Error('That’s the old PowerPoint kind. Save it as .pptx first.');
      const made = await importDeck(file, { signal: work.signal, say: (words) => { status.textContent = words; } });
      const parts = [`${made.questions} ${made.questions === 1 ? 'question' : 'questions'} on ${made.rounds} ${made.rounds === 1 ? 'board' : 'boards'}`, made.cover && 'a title page', made.intro && `${made.intro} rules ${made.intro === 1 ? 'slide' : 'slides'}`, made.final && 'a final question'].filter(Boolean);
      dialog.replaceChildren(h('h2', {}, 'It’s a board now'), h('p', {}, `${parts.join(', ')}.`), made.notes.length > 0 && h('div', {}, h('h3', {}, 'Worth checking'), h('ul.import-notes', {}, made.notes.map((x) => h('li', {}, x)))) || '', h('div.row.end', {}, close('Close'), h('a.button.primary', { href: `/edit/${made.id}` }, 'Open it')));
      dispatchEvent(new Event('boards'));
    } catch (error) {
      if (work.signal.aborted) return;
      console.error(error);
      toast(error.message, true);
      choose();
    }
  }
  function fromGoogle() {
    const id = slidesId(link.value);
    if (!id) return toast('That isn’t a link to Google Slides.', true);
    start(async () => {
      const response = await fetch(`/api/google-slides/${id}`, { signal: work.signal });
      if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error ?? 'Those slides didn’t come through.');
      return new File([await response.blob()], 'Google Slides.pptx');
    });
  }
  choose();
  document.body.append(dialog);
  dialog.showModal();
}
