// The board editor. It saves by itself a moment after each change.
import { emptyCategory, emptyClue, emptyFinal, emptyRound, emptySlide, emptyStep, FINAL_REPLIES, fitMedia, isEmptySlide, isPlayable, itemsOf, LAYOUTS, LIMITS, LISTS, mediaOf, NUMBERS, readFinal, readNumber, readYouTube, REPLIES, roundName, setSlides, slidesOf, slideWords, WAGERS } from '/shared/board.js';
import { MOST } from '/shared/free.js';
import { itemsFrom, optionsFrom } from '../lib/deck.js';
import { makeHistory } from '../lib/history.js';
import { sortable } from '../lib/order.js';
import { api, ask, h, logo, paint, pickOne, themeSwitch, toast, tryTo } from '../lib/dom.js';
import { fillSquare, isFree } from '../lib/paste.js';
import { openPreview } from '../lib/preview.js';
import { makeSheet } from '../lib/free.js';
import { makeSlide } from '../lib/slide.js';
import { categoryLook } from '../lib/stage.js';
import { swapClues, swappable } from '../lib/swap.js';
import { ACCEPT, copiedPicture, fromLink, upload as send } from '../lib/upload.js';
import { fromBoard, fromList } from './borrow.js';
import { drawKit } from './kit.js';
import { openPractice } from './practice.js';

export async function editor(app, id) {
  let { board, version } = await api(`/api/boards/${id}`).catch((error) => { if (error.status === 401) location.href = '/'; throw error; });
  if (board.final) board.final = readFinal(board.final);
  let round = board.rounds[0];
  let part = 0; // what's open: a board's number, 'cover', 'intro', 'final' or 'kit'

  // Saving

  const saved = h('span.saved', { role: 'status' }, 'Saved');
  const savedToo = h('span.saved', { role: 'status' }, 'Saved'); // the same, in the advanced editor
  const say = (words) => { saved.textContent = words; savedToo.textContent = words; };
  let [timer, saving, dirty, stuck] = [null, false, false, false];
  /** Returns whether anything is different. */
  function changed(whole = false) {
    const different = note(whole === true);
    toSave();
    return different;
  }
  function toSave() {
    dirty = true;
    if (stuck) return;
    say('Saving…');
    clearTimeout(timer);
    timer = setTimeout(save, 700);
  }
  async function save() {
    if (saving || !dirty || stuck) return;
    clearTimeout(timer);
    [saving, dirty] = [true, false];
    try {
      ({ version } = await api(`/api/boards/${id}`, { method: 'PUT', body: { version, board } }));
      if (!dirty) say('Saved');
    } catch (error) {
      dirty = true;
      say('Not saved');
      if ([400, 401, 404, 409].includes(error.status)) {
        stuck = error.status !== 400;
        toast(error.message, true);
        if (error.status === 409 && await ask('This board was changed somewhere else', { text: 'Load that version? What you changed here since then is lost.', yes: 'Load it', no: 'Not yet' })) { dirty = false; location.reload(); }
      } else timer = setTimeout(save, 4000);
    }
    saving = false;
    if (dirty && !stuck && saved.textContent !== 'Not saved') save();
  }
  addEventListener('beforeunload', (event) => { if (dirty || saving) { save(); event.preventDefault(); } });

  // Undo and redo

  const past = makeHistory(JSON.stringify(board), part);
  const TYPED = 'textarea, input:not([type=checkbox], [type=radio], [type=color], [type=file])';
  let offer = null; // the message with an Undo button, while that's still what it would undo
  /** `whole` is a change that's a step by itself. Everything done to one question while it's open is one step too, and so is typing. */
  function note(whole) {
    const dialog = document.querySelector('dialog[open]');
    const field = !whole && document.activeElement?.matches(TYPED) ? document.activeElement : null;
    if (!past.note(JSON.stringify(board), part, dialog ? { key: keyOf(dialog, (dialog.dataset.at ?? '').split(' ').slice(0, 2).join(' ')), stays: true } : { key: field })) return false;
    offer?.remove();
    offer = null;
    drawUndo();
    return true;
  }
  const keys = new WeakMap();
  /** The same key for the same question in the same dialog. */
  function keyOf(dialog, name) {
    if (!keys.has(dialog)) keys.set(dialog, {});
    return keys.get(dialog)[name] ??= Symbol(name);
  }
  function travel(back) {
    if (document.querySelector('dialog[open]')) return;
    const to = back ? past.undo() : past.redo();
    if (!to) return;
    offer?.remove();
    offer = null;
    board = JSON.parse(to.text);
    part = to.place;
    round = board.rounds[part] ?? board.rounds[0];
    title.value = board.title;
    drawUndo();
    draw();
    toSave();
  }
  /** Says what happened, with a button to take it back. */
  function offerUndo(words) { offer = toast([words, h('button', { type: 'button', onclick: () => travel(true) }, 'Undo')]); }
  const arrow = (name, keys, path, back) => { const b = h('button.button.undo', { type: 'button', title: `${name} (${keys})`, 'aria-label': name, onclick: () => travel(back) }); b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`; return b; };
  const undo = arrow('Undo', 'Ctrl+Z', 'M9 7 4 12l5 5M4 12h10a6 6 0 0 1 6 6', true);
  const redo = arrow('Redo', 'Ctrl+Y', 'm15 7 5 5-5 5M20 12H10a6 6 0 0 0-6 6', false);
  function drawUndo() { undo.disabled = !past.canUndo; redo.disabled = !past.canRedo; }
  drawUndo();
  addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    if (!(event.ctrlKey || event.metaKey) || event.altKey || !['z', 'y'].includes(key) || event.defaultPrevented) return;
    // A text box has its own, for what's typed in it
    if (event.target.closest?.(TYPED) || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    travel(key === 'z' && !event.shiftKey);
  });

  // The board

  const title = h('input.title-input', { type: 'text', value: board.title, maxLength: LIMITS.title, 'aria-label': 'Board title', placeholder: 'Board title', oninput() { board.title = this.value; changed(); } });
  const grid = h('div.edit-grid');
  const progress = h('span.progress');
  const tools = h('div.row');
  const flow = h('nav.flow', { 'aria-label': 'Parts of the game' });
  const section = h('div.part');
  swappable(grid, '.edit-cell', (from, to) => swap(from, to));
  const boardPart = [h('div.section-head', {}, progress, tools), h('div.edit-scroll', {}, grid), h('p.hint', {}, 'Click a square to write its question and answer. Drag one onto another to swap them (Shift and an arrow key does it too). Empty squares can’t be picked in a game.')];
  async function saveNow() {
    // A save that's already going has the board as it was a moment ago, so wait for it and save what came after
    await save();
    for (let n = 0; saving && n < 150; n++) await new Promise((done) => { setTimeout(done, 100); });
    await save();
    if (dirty || saving) throw new Error('The board isn’t saved yet. Try again in a moment.');
  }
  const host = h('button.button.primary', { onclick: tryTo(async () => { await saveNow(); location.href = `/host/${(await api('/api/games', { method: 'POST', body: { board: id } })).code}`; }) }, 'Host this board');
  const practice = h('button.button', { onclick: tryTo(async () => { await saveNow(); await openPractice(id); }) }, 'Preview board');
  app.replaceChildren(
    h('header.bar.light', {}, logo(true), title, saved, h('div.undo-pair', {}, undo, redo), themeSwitch(), practice, host),
    h('main.editor', {}, flow, section));

  const rows = () => round.categories[0].clues.length;
  const isEmpty = (clue, side) => slidesOf(clue, side).every(isEmptySlide);
  const summary = (clue) => slidesOf(clue, 'question').map(slideWords).find(Boolean) ?? '';
  /** The game in order: title page, rules, boards, the final question. Gimmicks run through all of it. */
  function drawFlow() {
    const step = (to, name, note, off = false) => h('button', { 'aria-current': part === to ? 'true' : null, class: off ? 'off' : '', onclick() { part = to; if (typeof to === 'number') round = board.rounds[to]; draw(); } }, h('strong', {}, name), h('small', {}, note));
    flow.replaceChildren(
      step('cover', 'Title page', board.cover ? (board.cover.length > 1 ? `${board.cover.length} slides` : 'One slide') : 'None', !board.cover),
      step('intro', 'Rules', board.intro ? `${board.intro.length} ${board.intro.length === 1 ? 'slide' : 'slides'}` : 'None', !board.intro),
      ...board.rounds.map((r, n) => { const values = r.categories.flatMap((c) => c.clues.map((x) => x.value)); return step(n, roundName(board, n), `${Math.min(...values)} to ${Math.max(...values)}`); }),
      board.rounds.length < LIMITS.rounds && h('button.add', { onclick: addBoard }, h('strong', {}, '+'), h('small', {}, 'Add a board')),
      step('final', board.final?.name || 'Final question', board.final ? `${board.final.steps.length} ${board.final.steps.length === 1 ? 'step' : 'steps'}` : 'None', !board.final),
      step('kit', 'Gimmicks', board.cards ? String(board.cards.length) : 'None', !board.cards));
  }
  /** Only the words: a new row of buttons would swap out the one being clicked when a name's field is left. */
  const rename = (name) => { flow.querySelector('[aria-current] strong').textContent = name; };
  async function addBoard() {
    const from = board.rounds.at(-1);
    const values = from.categories[0].clues.map((x) => x.value);
    const by = await pickOne(`Add a board after ${roundName(board, board.rounds.length - 1)}`, [{ value: 2, name: 'Double the points', about: values.map((x) => x * 2).join(', ') }, { value: 1, name: 'The same points', about: values.join(', ') }], 'It starts empty, with as many categories. You can change its size and points.');
    if (!by) return;
    board.rounds.push(emptyRound(values.map((x) => Math.min(LIMITS.value, x * by)), from.categories.length));
    part = board.rounds.length - 1;
    round = board.rounds[part];
    update();
  }
  async function removeBoard() {
    const n = written(round.categories.flatMap((c) => c.clues));
    if (!await ask(`Remove ${roundName(board, part)}?`, { text: n ? `${n === 1 ? 'Its question goes' : `Its ${n} questions go`} with it.` : 'It’s still empty.', yes: 'Remove', danger: true })) return;
    board.rounds.splice(part, 1);
    part = Math.max(0, part - 1);
    round = board.rounds[part];
    update();
    offerUndo('Board removed.');
  }
  function moveBoard(by) { board.rounds.splice(part + by, 0, ...board.rounds.splice(part, 1)); part += by; update(); }
  let minis = [];
  const mini = (slide) => { const made = makeSlide(slide, { controls: true }); minis.push(made); return h('div.slide-frame', {}, made.el); };
  /** The advanced editor for a row of slides without an answer. `put(slides)` gets them after each change, or null once they're all empty. */
  const editSlides = tryTo(async (slides, put, title) => {
    const { openAdvanced } = await import('./advanced.js');
    const [first = emptySlide(), ...rest] = slides ?? [];
    const pages = { question: first, answer: emptySlide(), more: { question: rest, answer: [] } };
    await openAdvanced({ clue: pages, side: 'question', only: 'Slides', hue: 1, title, saved: savedToo, changed() { const all = slidesOf(pages, 'question'); put(all.every(isEmptySlide) ? null : all); changed(); } });
    draw();
  });
  /** The title page or the rules: slides before the game. */
  function before(key, { title, about, none, why, other, move }) {
    const edit = () => editSlides(board[key], (slides) => { if (slides) board[key] = slides; else delete board[key]; }, title);
    if (!board[key]) return [h('div.empty', {}, h('h3', {}, none), h('p', {}, why), h('button.button.primary', { onclick: edit }, 'Make one'))];
    /** The title page is the first of these slides, and the rules the rest, so moving one goes by its end. */
    function give() {
      const slide = key === 'intro' ? board[key].shift() : board[key].pop();
      board[other] = key === 'intro' ? [...(board[other] ?? []), slide] : [slide, ...(board[other] ?? [])];
      if (!board[key].length) delete board[key];
      part = other;
      update();
    }
    return [h('div.section-head', {}, h('p', {}, about), h('div.row', {}, h('button.button.primary', { onclick: edit }, 'Change the slides'),
      (board[other]?.length ?? 0) < MOST.slides && h('button.button', { onclick: give }, move),
      h('button.button', { async onclick() { if (await ask(`Remove ${key === 'intro' ? 'the rules' : 'the title page'}?`, { yes: 'Remove', danger: true })) { delete board[key]; update(); } } }, 'Remove'))), h('div.minis', {}, board[key].map(mini))];
  }

  // The final: steps from first to last

  const STEPS = { slides: 'Slides', wager: 'Wager', question: 'Question' };
  const number = (from, key, most, least = 0) => h('input', { type: 'number', min: least, max: most, step: 1, value: from[key], onchange() { from[key] = Math.min(most, Math.max(least, Math.round(Number(this.value) || 0))); this.value = from[key]; changed(); } });
  const choice = (from, key, options, then = update) => h('select', { onchange() { from[key] = this.value; then(); } }, Object.entries(options).map(([value, name]) => h('option', { value, selected: value === from[key] }, name)));
  const field = (label, input, about) => h('label.field', {}, h('span', {}, label), input, about && h('small', {}, about));
  const yesNo = (from, key, label) => h('label.tick', {}, h('input', { type: 'checkbox', checked: from[key] === true, onchange() { if (this.checked) from[key] = true; else delete from[key]; changed(); } }), label);
  function paysField(step) {
    return field('What each place gets, in percent', h('input', { type: 'text', value: step.pays.join(', '), onchange() {
      const list = (this.value.replace(/[−–]/g, '-').match(/-?\d+/g) ?? []).map(Number).map((x) => Math.min(LIMITS.percent, Math.max(-LIMITS.percent, x))).slice(0, LIMITS.pays);
      if (list.length) step.pays = list;
      this.value = step.pays.join(', ');
      changed();
    } }), 'From first place on. The last number goes for everyone after that too. A minus takes points away.');
  }
  function stepFields(step, n) {
    if (step.type === 'wager') return h('div.kit-how', {}, field('Everyone may wager up to', choice(step, 'limit', WAGERS)), ['cap', 'more'].includes(step.limit) && field('The set amount', number(step, 'cap', LIMITS.cap)), step.limit !== 'none' && field('At least', number(step, 'least', LIMITS.cap)),
      step.limit !== 'none' && yesNo(step, 'fixed', 'A wager can’t be changed once it’s made'), yesNo(step, 'safe', 'A wrong answer doesn’t lose the wager'), h('p.hint', {}, 'The host can change all of this during the game, and set anyone’s wager.'));
    if (step.type === 'slides') {
      const edit = () => editSlides(slidesOf(step, 'question'), (slides) => setSlides(step, 'question', slides ?? [emptySlide()]), 'Slides in the final');
      return isEmpty(step, 'question') ? h('button.mini-side', { onclick: edit }, h('div.slide-frame', {}, h('p.preview-empty', {}, 'Make the slides')))
        : h('button.mini-side', { 'aria-label': 'Change these slides', onclick: edit }, mini(step.question), slidesOf(step, 'question').length > 1 && h('small', {}, `${slidesOf(step, 'question').length} slides`));
    }
    const hasWager = board.final.steps.slice(0, n).some((x) => x.type === 'wager');
    return [h('div.kit-how', {}, field('Name (optional)', h('input', { type: 'text', value: step.name, maxLength: LIMITS.category, placeholder: board.final.name || 'Final question', oninput() { step.name = this.value; changed(); } })),
      field('Played for', choice(step, 'worth', { wager: 'Everyone’s wager', points: 'Points' })), step.worth === 'points' && field('Points', number(step, 'value', LIMITS.value))),
    step.worth === 'wager' && !hasWager && h('p.warn', {}, 'There’s no wager before this question, so it’s played for nothing. Add one, or play for points.'),
    h('p.hint', {}, `Players answer with: ${FINAL_REPLIES[step.reply ?? '']}`),
    h('div.minis', {}, [['question', 'Question'], ['answer', 'Answer']].map(([side, name]) => h('button.mini-side', { onclick: () => openClue('final', side, n) }, h('strong', {}, name), isEmpty(step, side) ? h('div.slide-frame', {}, h('p.preview-empty', {}, `Write the ${side}`)) : mini(step[side])))),
    ['write', 'order', 'text', 'image'].includes(step.reply) && paysField(step)];
  }
  function finalPart() {
    if (!board.final) {
      const top = Math.max(...board.rounds.flatMap((r) => r.categories.flatMap((c) => c.clues.map((x) => x.value))));
      return [h('div.empty', {}, h('h3', {}, 'No final'), h('p', {}, 'End the game your way. It starts with a secret wager and one question, and you can change, add and reorder everything.'), h('button.button.primary', { onclick() { board.final = emptyFinal(top); update(); } }, 'Make one'))];
    }
    const { steps } = board.final;
    const shift = (n, by) => { steps.splice(n + by, 0, ...steps.splice(n, 1)); update(); };
    async function add() {
      const type = await pickOne('Add to the final', [{ value: 'question', name: 'A question', about: 'Answered in any way you like, for points or for a wager' }, { value: 'wager', name: 'A wager', about: 'Everyone secretly bets on what comes after it' }, { value: 'slides', name: 'Slides', about: 'Something to show or explain' }], 'It goes at the end. You can move it.');
      if (!type) return;
      steps.push(emptyStep(type, steps.find((x) => x.cap)?.cap ?? 1000));
      update();
      section.querySelector('.step-card:last-child')?.scrollIntoView({ block: 'nearest' });
    }
    return [h('div.section-head', {}, h('p', {}, 'Played from top to bottom, after the boards. The host clicks from one step to the next.'), h('div.row', {}, h('button.button.primary', { disabled: steps.length >= LIMITS.steps, onclick: add }, 'Add a step'), h('button.button', { async onclick() { if (await ask('Remove the final?', { yes: 'Remove', danger: true })) { delete board.final; update(); } } }, 'Remove'))),
      h('div.kit-how', {}, field('Name', h('input', { type: 'text', value: board.final.name, maxLength: LIMITS.category, placeholder: 'Final question', oninput() { board.final.name = this.value; rename(this.value || 'Final question'); changed(); } }))),
      h('div.steps-list', {}, steps.map((step, n) => h(`article.kit-card.step-card.${step.type}`, {}, h('div.section-head', {}, h('h3', {}, `${n + 1}. ${STEPS[step.type]}`), h('div.nudge', {},
        h('button', { disabled: n === 0, 'aria-label': `Move step ${n + 1} up`, onclick: () => shift(n, -1) }, '↑'), h('button', { disabled: n === steps.length - 1, 'aria-label': `Move step ${n + 1} down`, onclick: () => shift(n, 1) }, '↓'),
        h('button', { 'aria-label': `Remove step ${n + 1}`, async onclick() { if ((step.type === 'wager' || isEmpty(step, 'question')) || await ask(`Remove step ${n + 1}?`, { yes: 'Remove', danger: true })) { steps.splice(n, 1); update(); } } }, '×'))), stepFields(step, n))))];
  }
  const PARTS = {
    cover: () => before('cover', { title: 'Title page', about: 'The first thing everyone sees when the game starts.', none: 'No title page', why: 'Open the game with its name, a picture or some music.', other: 'intro', move: 'Move to the rules' }),
    intro: () => before('intro', { title: 'Rules', about: 'Shown before the first question. The host can bring them back at any time.', none: 'No rules slides', why: 'Explain the rules, the gimmicks or the scoring before the first question.', other: 'cover', move: 'Use the first one as title page' }),
    final: finalPart,
  };
  function draw() {
    past.open(part);
    drawFlow();
    for (const made of minis) made.destroy();
    minis = [];
    if (part === 'kit') return drawKit(section, board, () => { drawFlow(); changed(); });
    if (PARTS[part]) return section.replaceChildren(...PARTS[part]());
    if (!grid.isConnected) section.replaceChildren(...boardPart);
    drawBoard();
  }
  /** Puts a picture with a category's name. */
  const setPicture = tryTo(async (category, file) => {
    if (!file) return;
    toast('Uploading the picture…');
    const media = await send(file);
    if (!media) return;
    if (media.kind !== 'image') throw new Error('That isn’t a picture.');
    if (!board.rounds.some((x) => x.categories.includes(category))) throw new Error('The board changed in the meantime. Add the picture again.');
    category.file = media.file;
    update();
  });
  function choosePicture(category) {
    const picker = h('input', { type: 'file', accept: ACCEPT.image, onchange() { setPicture(category, this.files[0]); } });
    picker.click();
  }
  function drawBoard() {
    const all = round.categories.flatMap((c) => c.clues);
    progress.textContent = `${all.filter(isPlayable).length} of ${all.length} questions written`;
    grid.style.setProperty('--columns', round.categories.length);
    grid.replaceChildren(
      ...round.categories.map((category, c) => h('div.edit-head', paint(category.color ?? c),
        category.file && h('button.head-picture', { title: 'Take the picture off', 'aria-label': `Take the picture off category ${c + 1}`, onclick() { delete category.file; update(); } }, h('img', { src: `/media/${category.file}`, alt: '', draggable: false }), h('span', { 'aria-hidden': 'true' }, '×')),
        h('textarea', { value: category.name, rows: 2, maxLength: LIMITS.category, placeholder: category.file ? 'Name (optional)' : `Category ${c + 1}`, onpaste(event) { const file = [...event.clipboardData.files].find((x) => x.type.startsWith('image/')); if (file) { event.preventDefault(); setPicture(category, file); } }, 'aria-label': `Name of category ${c + 1}`, oninput() { category.name = this.value.replace(/\n/g, ' '); changed(); }, onkeydown(event) { if (event.key === 'Enter') { event.preventDefault(); this.blur(); } } }),
        h('div.edit-head-tools', {},
          h('button.swatch', { title: 'Change the colour', 'aria-label': `Change the colour of category ${c + 1}`, onclick: () => pickColor(category, c) }),
          h('button', { title: category.file ? 'Change the picture' : 'Add a picture, or paste one in the name', 'aria-label': `${category.file ? 'Change the' : 'Add a'} picture of category ${c + 1}`, onclick: () => choosePicture(category) }, '🖼️'),
          c > 0 && h('button', { title: 'Move left', 'aria-label': `Move category ${c + 1} left`, onclick: () => move(c, c - 1) }, '←'),
          c < round.categories.length - 1 && h('button', { title: 'Move right', 'aria-label': `Move category ${c + 1} right`, onclick: () => move(c, c + 1) }, '→'),
          round.categories.length > 1 && h('button', { title: 'Remove category', 'aria-label': `Remove category ${c + 1}`, onclick: () => removeCategory(c) }, '×')))),
      ...Array.from({ length: rows() }, (_, r) => round.categories.map(({ clues }, c) => {
        const clue = clues[r];
        const done = isPlayable(clue);
        return h('button.edit-cell', { ...(done ? paint(round.categories[c].color ?? c, 'done') : {}), 'aria-label': `${clue.value} points: ${summary(clue) || (done ? 'a slide' : 'empty')}`, 'data-at': `${c} ${r}`, onclick: () => openClue(c, r), onkeydown: (event) => nudge(event, c, r) },
          h('strong', {}, String(clue.value)), h('span', {}, summary(clue) || (done ? 'A slide' : 'Add a question')), done && isEmpty(clue, 'answer') && h('em', {}, 'No answer yet'), clue.double && h('em.double', {}, 'Daily Double'));
      })).flat());
    tools.replaceChildren(...[
      board.rounds.length > 1 && h('input.round-name', { type: 'text', value: round.name ?? '', maxLength: LIMITS.category, placeholder: roundName(board, part), 'aria-label': 'Name of this board', oninput() { if (this.value.trim()) round.name = this.value; else delete round.name; rename(roundName(board, part)); changed(); } }),
      h('button.button', { disabled: round.categories.length >= LIMITS.categories, onclick() { round.categories.push(emptyCategory(round.categories[0].clues.map((x) => x.value))); update(); } }, 'Add category'),
      h('button.button', { disabled: rows() >= LIMITS.rows, onclick() { const values = round.categories[0].clues.map((x) => x.value); const step = values.length > 1 ? values.at(-1) - values.at(-2) : values[0]; for (const c of round.categories) c.clues.push(emptyClue(Math.max(0, Math.min(LIMITS.value, values.at(-1) + step)))); update(); } }, 'Add row'),
      h('button.button', { disabled: rows() <= 1, onclick: removeRow }, 'Remove last row'),
      h('button.button', { onclick: setPoints }, 'Set points'),
      h('button.button', { onclick: async () => { const from = await pickOne('Add questions', [{ value: 'board', name: 'From another board', about: 'Whole categories, or single questions' }, { value: 'list', name: 'From a list', about: 'Paste cells from a spreadsheet, or type them' }], 'They go in empty squares. Nothing you’ve written is replaced.'); if (from) (from === 'board' ? fromBoard : fromList)({ id, now: board, round, done: update }); } }, 'Add questions'),
      ...(board.rounds.length > 1 ? [part > 0 && h('button.button', { onclick: () => moveBoard(-1) }, 'Play earlier'), part < board.rounds.length - 1 && h('button.button', { onclick: () => moveBoard(1) }, 'Play later'), h('button.button', { onclick: removeBoard }, 'Remove board')] : [])].filter(Boolean));
  }
  const update = () => { const different = changed(true); draw(); return different; };
  /** Two squares, each as its `data-at`, trade questions. */
  function swap(from, to) {
    const [a, b] = [from, to].map((at) => { const [c, r] = at.split(' ').map(Number); return { c, r }; });
    const titles = swapClues(round.categories, a, b);
    const different = update(); // not if both were empty
    grid.querySelector(`[data-at="${to}"]`)?.focus({ preventScroll: true });
    if (different) offerUndo(!titles.length ? 'Swapped.' : `Swapped. The title now says ${titles.slice(0, 2).map((x) => `“${x.length > 60 ? `${x.slice(0, 60)}…` : x}”`).join(' and ')}.`);
  }
  function nudge(event, c, r) {
    const [dc, dr] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key] ?? [];
    if (dc === undefined || !event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    if (round.categories[c + dc]?.clues[r + dr]) swap(`${c} ${r}`, `${c + dc} ${r + dr}`);
  }
  function pickColor(category, c) {
    const use = (color) => { if (color === null) delete category.color; else category.color = color; dialog.close(); update(); };
    const own = h('input', { type: 'color', value: typeof category.color === 'string' ? category.color : '#e0483e' });
    const dialog = h('dialog.ask', { onclose: () => dialog.remove() }, h('div.pick', {}, h('h2', {}, `Colour of ${category.name || `Category ${c + 1}`}`),
      h('div.swatches', {}, ['Coral', 'Gold', 'Lime', 'Mint', 'Sky', 'Blue', 'Purple', 'Pink'].map((name, n) => h('button', { ...paint(n), title: name, 'aria-label': name, 'aria-pressed': String((category.color ?? c) === n), onclick: () => use(n) }))),
      h('div.row', {}, h('label.field.own-color', {}, h('span', {}, 'Or any other'), own), h('button.button', { onclick: () => use(own.value) }, 'Use this one')),
      h('div.row.end', {}, category.color !== undefined && h('button.button.quiet', { onclick: () => use(null) }, 'Back to the usual'), h('button.button', { onclick: () => dialog.close() }, 'Cancel'))));
    document.body.append(dialog);
    dialog.showModal();
  }
  function move(from, to) { round.categories.splice(to, 0, ...round.categories.splice(from, 1)); update(); }
  const written = (clues) => clues.filter((x) => !isEmpty(x, 'question') || !isEmpty(x, 'answer')).length;
  async function removeCategory(c) {
    const n = written(round.categories[c].clues);
    if (n && !await ask('Remove this category?', { text: `Its ${n === 1 ? 'question goes' : `${n} questions go`} with it.`, yes: 'Remove', danger: true })) return;
    round.categories.splice(c, 1);
    update();
    offerUndo('Category removed.');
  }
  async function removeRow() {
    const n = written(round.categories.map((c) => c.clues.at(-1)));
    if (n && !await ask('Remove the last row?', { text: `${n === 1 ? 'A question goes' : `${n} questions go`} with it.`, yes: 'Remove', danger: true })) return;
    for (const c of round.categories) c.clues.pop();
    update();
    offerUndo('Row removed.');
  }
  async function setPoints() {
    const step = await ask('Points for the first row', { text: 'Each row below is worth that much more. 100 gives 100, 200, 300 and so on.', yes: 'Set points', input: { type: 'number', min: 1, max: LIMITS.value / LIMITS.rows, value: round.categories[0].clues[0].value || 100 } });
    const n = Math.round(Number(step));
    if (!step || !(n > 0) || n * rows() > LIMITS.value) return;
    for (const c of round.categories) c.clues.forEach((x, r) => { x.value = n * (r + 1); });
    update();
  }

  // One clue

  /** The question that was copied last, in any board on this browser. */
  function copied() { try { const x = JSON.parse(localStorage.getItem('question')); return x?.question && x.answer ? x : null; } catch { return null; } }

  /** A square, or `openClue('final', side, step)`. */
  function openClue(c, r, n = 0) {
    const isFinal = c === 'final';
    let [side, at, preview, uploading] = [isFinal ? r : 'question', 0, null, null]; // `at`: which of that side's slides
    const kept = {}; // media taken off a slide by changing its layout, in case they change back
    const dialog = h('dialog.clue-editor', { onclose() { uploading?.abort(); preview?.destroy(); dialog.remove(); draw(); if (!isFinal) grid.children[round.categories.length * (r + 1) + c]?.focus(); } });
    const go = (dc, dr) => {
      const spot = (c + dc) + (r + dr) * round.categories.length;
      const all = round.categories.length * rows();
      const next = (spot + all) % all;
      c = next % round.categories.length;
      r = Math.floor(next / round.categories.length);
      [side, at] = ['question', 0];
      build();
    };
    /** For the players' view: this question, or the next one that's written. `peek` only asks whether there is one. */
    const forPreview = (way, peek = false) => {
      if (isFinal) { const step = board.final.steps[n]; return way ? null : { clue: step, name: step.name || board.final.name || 'Final question', hue: 1, value: step.worth === 'points' ? step.value : null }; }
      const all = round.categories.length * rows();
      let to = c + r * round.categories.length;
      if (way) { do to += way; while (to >= 0 && to < all && !isPlayable(round.categories[to % round.categories.length].clues[Math.floor(to / round.categories.length)])); if (to < 0 || to >= all) return null; }
      const [cc, rr] = [to % round.categories.length, Math.floor(to / round.categories.length)];
      if (way && !peek) { [c, r, side, at] = [cc, rr, 'question', 0]; build(); }
      const category = round.categories[cc];
      return { clue: category.clues[rr], name: category.name || `Category ${cc + 1}`, named: Boolean(category.name), file: category.file, hue: category.color ?? cc, value: category.clues[rr].value };
    };
    const stage = h('div.preview-frame');
    let previewTimer;
    const showPreview = (slide) => { preview?.destroy(); preview = makeSlide(slide, { controls: true }); stage.replaceChildren(preview.el); if (isEmptySlide(slide)) stage.append(h('p.preview-empty', {}, 'Your slide shows up here')); };

    function build() {
      uploading?.abort();
      const category = isFinal ? { name: board.final.steps[n].name || board.final.name || 'Final question' } : round.categories[c];
      const clue = isFinal ? board.final.steps[n] : category.clues[r];
      const hue = isFinal ? 1 : category.color ?? c;
      const all = slidesOf(clue, side);
      at = Math.min(at, all.length - 1);
      const slide = all[at];
      const slideKey = `${c} ${r} ${side} ${at}`;
      const putSlides = (slides, open = at) => { setSlides(clue, side, slides); at = open; changed(); build(); };
      const stillHere = () => dialog.open && dialog.contains(stage) && dialog.dataset.at === slideKey;
      dialog.dataset.at = slideKey;
      const setMedia = (media) => { slide.media = media; changed(); build(); };

      function setLayout(layout) {
        if (slide.media) kept[`${slideKey} ${slide.media.kind}`] = slide.media;
        slide.layout = layout;
        const { media } = LAYOUTS[layout];
        slide.media = fitMedia(slide.media, media) ?? fitMedia(media.map((kind) => kept[`${slideKey} ${kind}`]).find(Boolean), media);
        changed();
        build();
      }
      async function upload(file) {
        if (!file) return;
        const kinds = LAYOUTS[slide.layout].media;
        const status = dialog.querySelector('.drop-status');
        uploading?.abort();
        uploading = new AbortController();
        const { signal } = uploading;
        try {
          const media = await send(file, { signal, progress: (n) => { if (status) status.textContent = `Uploading, ${n}%`; } });
          if (!media || signal.aborted) return;
          if (fitMedia(media, kinds)) return setMedia(fitMedia(media, kinds));
          toast(`That’s ${media.kind === 'image' ? 'an image' : media.kind === 'audio' ? 'a sound' : 'a video'}, which doesn’t fit this layout.`, true);
        } catch (error) { toast(error.message, true); }
        build();
      }
      function mediaFields() {
        const kinds = LAYOUTS[slide.layout].media;
        if (!kinds.length) return null;
        const { media } = slide;
        if (media) {
          const names = { image: 'Image added', audio: 'Sound added', video: 'Video added', youtube: 'YouTube video added' };
          const wait = media.kind !== 'image' && h('label.tick', {}, h('input', { type: 'checkbox', checked: media.wait === true, onchange() { if (this.checked) media.wait = true; else delete media.wait; changed(); } }), 'Wait until the host presses Play');
          const time = (name, label) => h('label.field.short', {}, h('span', {}, label), h('input', { type: 'number', min: 0, max: 86399, value: media[name] || '', placeholder: name === 'end' ? 'End' : '0', onchange() { media[name] = Math.max(0, Math.round(Number(this.value) || 0)); changed(); showPreview(slide); } }));
          return h('div.field', {}, h('div.media-have', {}, h('strong', {}, media.sound ? 'Sound added, without the picture' : names[media.kind]), h('button.button', { onclick: () => { delete kept[`${slideKey} ${media.kind}`]; setMedia(null); } }, 'Remove')), media.kind === 'youtube' && h('div.row', {}, time('start', 'Start at (seconds)'), time('end', 'Stop at (seconds)')), wait, media.kind === 'youtube' && !media.sound && h('p.hint', {}, 'YouTube shows the video’s title for a moment. If that gives the answer away, upload the video instead.'));
        }
        const kind = kinds[0];
        const what = { image: 'an image', audio: 'a sound file', video: 'an MP4 or WebM video' }[kind];
        const picker = h('input', { type: 'file', accept: ACCEPT[kind], hidden: true, onchange() { upload(this.files[0]); } });
        const drop = h('button.drop', { type: 'button', onclick: () => picker.click(),
          ondragover(e) { e.preventDefault(); drop.classList.add('over'); }, ondragleave() { drop.classList.remove('over'); }, ondrop(e) { e.preventDefault(); drop.classList.remove('over'); upload(e.dataTransfer.files[0]); } },
        h('strong', {}, `Choose ${what}`), h('span.drop-status', {}, kind === 'image' ? 'or drop or paste one here' : 'or drop one here'));
        const useLink = tryTo(async (text) => {
          if (!text.trim()) return;
          drop.querySelector('.drop-status').textContent = 'Getting it…';
          const media = await fromLink(text).catch((error) => { drop.querySelector('.drop-status').textContent = ''; throw error; });
          if (!stillHere()) return;
          if (!fitMedia(media, kinds)) { build(); throw new Error('That link leads to something that doesn’t fit this layout.'); }
          setMedia(fitMedia(media, kinds));
        });
        const field = h('input', { type: 'url', placeholder: 'https://…', oninput() { if (readYouTube(this.value) && kinds.includes('youtube')) useLink(this.value); }, onkeydown(event) { if (event.key === 'Enter') { event.preventDefault(); useLink(this.value); } } });
        const link = h('label.field', {}, h('span', {}, { image: 'Or paste a link to a picture', audio: 'Or paste a link to YouTube or a sound file', video: 'Or paste a link to YouTube or a video file' }[kind]), h('div.link-row', {}, field, h('button.button', { type: 'button', onclick: () => useLink(field.value) }, 'Add')), kind === 'audio' && h('small', {}, 'Of a video, only the sound is played.'));
        return h('div.field', {}, drop, picker, link);
      }

      const free = slide.layout === 'free';
      /** Every slide of the question or the answer, small, with the one that's being written marked. */
      function slideStrip() {
        return h('div.slide-strip', { role: 'group', 'aria-label': `Slides of the ${side}` }, all.map((x, n) => {
          let look = h('span', {}, slideWords(x).slice(0, 60) || 'Empty');
          if (x.layout === 'free') { const sheet = makeSheet({ still: true }); sheet.draw(x); look = sheet.el; } else if (!x.media || x.media.kind === 'image') look = makeSlide(x).el;
          return h('button.strip-slide', { type: 'button', 'aria-current': n === at ? 'true' : null, 'aria-label': `Slide ${n + 1} of ${all.length}`, onclick() { at = n; build(); } }, h('div.slide-frame', {}, look), h('small', {}, `Slide ${n + 1}`));
        }), all.length < MOST.slides && h('button.strip-add', { type: 'button', title: 'Add a slide', 'aria-label': `Add a slide to the ${side}`, onclick: () => putSlides([...all.slice(0, at + 1), emptySlide(), ...all.slice(at + 1)], at + 1) }, '+'),
        all.length > 1 && h('div.strip-tools', {}, h('small', {}, side === 'question' ? `This question has ${all.length} slides. The host clicks through them before the answer.` : `This answer has ${all.length} slides, shown one after the other.`),
          h('button.link', { type: 'button', async onclick() { if (!isEmptySlide(slide) && !await ask(`Remove slide ${at + 1}?`, { yes: 'Remove', danger: true })) return; putSlides(all.filter((_, n) => n !== at), Math.max(0, at - 1)); } }, `Remove slide ${at + 1}`)));
      }
      const advanced = tryTo(async () => {
        const { openAdvanced } = await import('./advanced.js');
        await openAdvanced({ clue, side, n: at, hue, title: isFinal ? category.name : `${category.name || `Category ${c + 1}`} for ${clue.value}`, saved: savedToo, changed });
        build();
      });
      /** An advanced slide back to a simple one, with its words and its first picture, sound or video. */
      async function simplify() {
        if (!await ask('Make this a simple slide?', { text: 'It keeps its words and its first picture, sound or video. Everything else on it is lost.', yes: 'Make it simple', danger: true })) return;
        const media = mediaOf(slide)[0] ?? null;
        const layout = Object.keys(LAYOUTS).find((x) => (media ? fitMedia(media, LAYOUTS[x].media) && LAYOUTS[x].media.includes(media.sound ? 'audio' : media.kind) : x === 'text'));
        all[at] = { layout, text: isEmptySlide(slide) ? '' : slide.objs.some((o) => o.type === 'box' || o.type === 'table') ? slideWords({ ...slide, bgMedia: null, objs: slide.objs.filter((o) => !o.media) }).slice(0, LIMITS.text) : '', media };
        putSlides(all);
      }

      /** How players answer, and the things to sort or pick from if that's how. */
      function answerWith() {
        const kinds = Object.entries(isFinal ? FINAL_REPLIES : REPLIES);
        const picks = ['choice', 'pick'].includes(clue.reply);
        const fill = (always) => {
          const found = (picks ? optionsFrom : itemsFrom)(slidesOf(clue, 'question'), slidesOf(clue, 'answer'), LIMITS.items);
          if (!found.items.length) { if (always) toast(picks ? 'There are no pictures or lists of options on these slides.' : 'There are fewer than three pictures on these slides.', true); return; }
          clue.items = found.items.map((x) => ({ ...x, name: x.name.slice(0, picks ? LIMITS.option : LIMITS.item) }));
          delete clue.judged;
          if (picks) return void toast(found.known ? 'Filled in from your slides, with the right one ticked. Check it.' : 'Filled in from your slides. Tick the right one.');
          if (!found.known) clue.judged = true;
          toast(found.known ? 'Filled in from your slides, in the answer’s order. Check it.' : 'Filled in from your slides. Their right order isn’t clear, so you pick who did best in the game.');
        };
        const about = { order: 'Players get these shuffled and drag them into order.', choice: 'Whoever buzzes first clicks one, here or on its picture on the slide.', pick: 'No buzzers: everyone picks one, and all who are right get the points. A wrong pick costs nothing, unless it’s played for a wager.',
          near: 'No buzzers: everyone sends a number, and the closest one gets the points.', under: 'Price Is Right rules: the closest number wins, but going over is out. If everyone goes over, nobody wins.', spot: 'Whoever buzzes first clicks somewhere on the slide. Everyone sees where, and you say if it’s right.',
          talk: 'You run it: nobody buzzes, and you give points by hand.', write: 'It comes in as they type, in secret, until you say stop. Then you mark each one.', text: 'Answers come in with their times, and only the host sees them until they’re marked.', image: 'Answers come in with their times, and only the host sees them until they’re marked.' }[clue.reply];
        const choose = h('select', { onchange() {
          if (this.value) clue.reply = this.value; else delete clue.reply;
          if (LISTS.includes(clue.reply) && !clue.items?.length) clue.items = [1, 2, 3].map(() => ({ name: '', file: null }));
          changed();
          build();
          if (LISTS.includes(clue.reply) && !itemsOf(clue).length) dialog.querySelector('.fill-in')?.dispatchEvent(new CustomEvent('fill'));
        } }, kinds.map(([value, name]) => h('option', { value, selected: value === (clue.reply ?? '') }, name)));
        return h('div.field', {}, h('label.field', {}, h('span', {}, 'Players answer with'), choose, about && h('small', {}, about)), (clue.reply === 'order' || picks) && itemList(fill, picks),
          NUMBERS.includes(clue.reply) && h('label.field', {}, h('span', {}, 'The right number'), h('input', { type: 'text', inputMode: 'decimal', maxLength: 30, value: clue.target ?? '', placeholder: 'For example 1200', onchange() { const n = readNumber(this.value); if (n === null) { delete clue.target; if (this.value.trim()) toast('That isn’t a number.', true); this.value = ''; } else { clue.target = n; this.value = n; } changed(); } }), h('small', {}, 'Left empty, the host is asked for it in the game.')),
          h('div.row.more-rules', {}, h('label.field.short', {}, h('span', {}, 'Countdown (seconds)'), h('input', { type: 'number', min: 0, max: LIMITS.time, step: 5, value: clue.time || '', placeholder: 'None', onchange() { const n = Math.min(LIMITS.time, Math.max(0, Math.round(Number(this.value) || 0))); if (n) clue.time = n; else delete clue.time; this.value = n || ''; changed(); } })),
            !isFinal && h('label.tick', {}, h('input', { type: 'checkbox', checked: clue.double === true, onchange() { if (this.checked) clue.double = true; else delete clue.double; changed(); build(); } }), 'Daily Double')),
          clue.time > 0 && h('small', {}, 'It starts when players can answer. At zero, nobody can buzz or send any more.'),
          clue.double && h('small', {}, 'Nobody knows until it’s picked. Whoever picks next wagers points, then answers alone.'));
      }
      function itemList(fill, picks) {
        clue.items ??= [];
        /** Draws it again where it was scrolled to. `row` and `label` say which button to go back to. */
        const again = (row, label) => {
          const scrolled = [dialog, ...dialog.querySelectorAll('.clue-editor-body, .fields')].map((x) => x.scrollTop);
          changed();
          build();
          [dialog, ...dialog.querySelectorAll('.clue-editor-body, .fields')].forEach((x, i) => { x.scrollTop = scrolled[i]; });
          const buttons = [...dialog.querySelectorAll(`.edit-order li:nth-child(${(row ?? -1) + 1}) .nudge button`)];
          (buttons.find((x) => x.textContent === label && !x.disabled) ?? buttons.find((x) => !x.disabled))?.focus({ preventScroll: true });
        };
        const what = picks ? 'option' : 'thing';
        const list = h('ol.order.edit-order', {}, clue.items.map((item, i) => {
          const name = item.name || `${what} ${i + 1}`;
          const picker = h('input', { type: 'file', accept: ACCEPT.image, hidden: true, onchange(event) { const [file] = event.target.files; if (file) take(file); } });
          const paste = h('button.item-paste', { type: 'button', title: 'Paste a copied picture', 'aria-label': `Paste a picture for ${name}`, onclick: () => take(copiedPicture()) }, 'Paste');
          /** Uploads a picture, or one that's still being read, for this item. */
          const take = async (file) => {
            paste.disabled = true;
            try {
              const media = await send(await file);
              if (media?.kind !== 'image') throw new Error('That isn’t a picture.');
              item.file = media.file;
              if (!stillHere()) return void changed();
              again();
              dialog.querySelectorAll('.item-paste')[clue.items.indexOf(item)]?.focus({ preventScroll: true });
            } catch (error) { toast(error.message, true); } finally { paste.disabled = false; }
          };
          const onpaste = (event) => { // Ctrl+V in the row. Words from a document can come with a picture of them, so words go first
            event.stopPropagation();
            const file = [...event.clipboardData.files].find((x) => x.type.startsWith('image/'));
            if (file && !event.clipboardData.getData('text/plain')) { event.preventDefault(); take(file); }
          };
          return h('li', { 'data-at': i, onpaste }, h('button.grip', { type: 'button', tabIndex: -1, 'aria-label': `Drag ${name}` }, '⠿'),
            h('div.item-media', {}, item.file ? h('button.item-picture', { type: 'button', title: 'Take the picture off', 'aria-label': `Take the picture off ${name}`, onclick() { item.file = null; again(); } }, h('img', { src: `/media/${item.file}`, alt: '', draggable: false })) : h('button.item-picture', { type: 'button', title: 'Add a picture', 'aria-label': `Add a picture to ${name}`, onclick: () => picker.click() }, '+'), picker, paste),
            h('input', { type: 'text', value: item.name, maxLength: picks ? LIMITS.option : LIMITS.item, placeholder: item.file ? 'Name (optional)' : 'Name', 'aria-label': `Name of ${what} ${i + 1}`, oninput() { item.name = this.value; changed(); } }),
            picks && h('label.tick', { title: 'The right answer' }, h('input', { type: 'checkbox', checked: item.right === true, 'aria-label': `${name} is right`, onchange() { if (this.checked) item.right = true; else delete item.right; again(); } }), 'Right'),
            h('div.nudge', {}, h('button', { type: 'button', disabled: i === 0, 'aria-label': `Move ${name} up`, onclick() { clue.items.splice(i - 1, 0, ...clue.items.splice(i, 1)); again(i - 1, '↑'); } }, '↑'), h('button', { type: 'button', disabled: i === clue.items.length - 1, 'aria-label': `Move ${name} down`, onclick() { clue.items.splice(i + 1, 0, ...clue.items.splice(i, 1)); again(i + 1, '↓'); } }, '↓'), h('button', { type: 'button', 'aria-label': `Remove ${name}`, onclick() { clue.items.splice(i, 1); again(); } }, '×')));
        }));
        sortable(list, () => { const next = [...list.children].map((x) => clue.items[Number(x.dataset.at)]); if (next.some((x, i) => x !== clue.items[i])) { clue.items = next; again(); } });
        const fillIn = h('button.button.fill-in', { type: 'button', onfill() { fill(false); again(); }, async onclick() { if (itemsOf(clue).length && !await ask('Fill in from the slides?', { text: 'This replaces the list.', yes: 'Fill in' })) return; fill(true); again(); } }, 'Fill in from the slides');
        return h('div.field', {}, !picks && h('label.tick', {}, h('input', { type: 'checkbox', checked: clue.judged === true, onchange() { if (this.checked) clue.judged = true; else delete clue.judged; again(); } }), 'No right order: the host picks who did best'),
          h('span', {}, picks ? 'Options, with the right one ticked' : clue.judged ? 'Things to put in order' : 'In the right order, first to last'), list,
          picks && itemsOf(clue).length > 1 && !itemsOf(clue).some((x) => x.right) && h('p.warn', {}, 'None is ticked, so the host says whether a pick is right.'), h('div.row', {},
            h('button.button', { type: 'button', disabled: clue.items.length >= LIMITS.items, onclick() { clue.items.push({ name: '', file: null }); again(); [...dialog.querySelectorAll('.edit-order input[type=text]')].at(-1)?.focus(); } }, 'Add'), fillIn));
      }

      const text = !free && h('textarea', { value: slide.text, maxLength: LIMITS.text, rows: slide.layout === 'text' ? 6 : 3, placeholder: side === 'question' ? 'What is the question?' : 'What is the answer?', oninput() { slide.text = this.value; changed(); clearTimeout(previewTimer); if (preview && !isEmptySlide(slide) && !stage.querySelector('.preview-empty')) preview.update(slide); else showPreview(slide); } });
      const tab = (name, label) => h('button', { role: 'tab', 'aria-selected': String(side === name), onclick() { [side, at] = [name, 0]; build(); } }, label, isEmpty(clue, name) ? null : h('i.dot', { title: 'Written' }));
      dialog.onpaste = (event) => {
        const file = [...event.clipboardData.files][0];
        if (file && !free && LAYOUTS[slide.layout].media.length && !slide.media) { event.preventDefault(); upload(file); }
      };
      dialog.replaceChildren(
        h('header', paint(hue),
          h('div.clue-editor-title', {}, h('span.clue-category', {}, categoryLook(category, `Category ${c + 1}`)), !isFinal && h('label', {}, h('input', { type: 'number', min: 0, max: LIMITS.value, step: 50, value: clue.value, 'aria-label': 'Points', onchange() { clue.value = Math.min(LIMITS.value, Math.max(0, Math.round(Number(this.value) || 0))); this.value = clue.value; changed(); } }), 'points')),
          h('div.row', {},
            !isFinal && h('button.button', { title: 'Copy this question, to paste it in another square or board', onclick() { try { localStorage.setItem('question', JSON.stringify(clue)); toast('Question copied. Open another square, here or in another board, and press Paste.'); build(); } catch { toast('Your browser didn’t let the site copy that.', true); } } }, 'Copy'),
            !isFinal && copied() && h('button.button', { title: 'Put the copied question here', async onclick() { const from = copied(); if (!from || (!isFree(clue) && !await ask('Replace this question?', { text: 'The copied one takes its place. The points stay as they are.', yes: 'Replace', danger: true }))) return; fillSquare(category, r, from); [side, at] = ['question', 0]; changed(); build(); } }, 'Paste'),
            h('button.button', { onclick: () => { if (!isPlayable(clue)) return toast('Write the question first.', true); openPreview(forPreview, { side, n: at }); } }, 'See it as a player'),
            !isFinal && [h('button.button', { onclick: () => go(-1, 0) }, 'Previous'), h('button.button', { onclick: () => go(1, 0) }, 'Next')], h('button.button.ink', { onclick: () => dialog.close() }, 'Done'))),
        h('div.clue-editor-body', {},
          h('div.fields', {},
            h('div.tabs', { role: 'tablist' }, tab('question', 'Question'), tab('answer', 'Answer')),
            free && [h('p', {}, 'This slide was made in the advanced editor.'), h('div.row', {}, h('button.button.primary', { onclick: advanced }, 'Open the advanced editor'), h('button.button', { onclick: simplify }, 'Make it simple'))],
            side === 'question' && at === 0 && answerWith(),
            !free && [h('fieldset.layouts', {}, h('legend', {}, 'Layout'), Object.entries(LAYOUTS).map(([layout, { name }]) => h('label', {}, h('input', { type: 'radio', name: 'layout', checked: slide.layout === layout, onchange: () => setLayout(layout) }), h(`span.layout-icon.icon-${layout}`, { 'aria-hidden': 'true' }, h('i'), h('i')), h('span', {}, name)))),
            mediaFields(),
            h('label.field', {}, h('span', {}, slide.layout === 'text' ? 'Text' : 'Text (optional)'), text),
            h('div.go-advanced', {}, h('button.button', { onclick: advanced }, 'Advanced'), h('p.hint', {}, 'Put things anywhere, use shapes and tables, or add more slides.'))]),
          h('div.preview', {}, stage, slideStrip(), side === 'answer' && h('p.hint', {}, 'Only the host sees this until they show the answer.'))));
      showPreview(slide);
      if (text && dialog.open && matchMedia('(pointer: fine)').matches) text.focus();
    }
    document.body.append(dialog);
    build();
    dialog.showModal();
    if (matchMedia('(pointer: fine)').matches) dialog.querySelector('.fields textarea')?.focus();
  }
  draw();
}
