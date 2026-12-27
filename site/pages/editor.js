// The board editor. It saves by itself a moment after each change.
import { emptyCategory, emptyClue, emptyFinal, emptyRound, emptySlide, fitMedia, isEmptySlide, isPlayable, itemsOf, LAYOUTS, LIMITS, mediaOf, readYouTube, REPLIES, roundName, slidesOf, slideWords } from '/shared/board.js';
import { itemsFrom } from '../lib/deck.js';
import { sortable } from '../lib/order.js';
import { api, ask, h, logo, pickOne, themeSwitch, toast, tryTo } from '../lib/dom.js';
import { makeSlide } from '../lib/slide.js';
import { ACCEPT, fromLink, upload as send } from '../lib/upload.js';
import { drawKit } from './kit.js';

export async function editor(app, id) {
  let { board, version } = await api(`/api/boards/${id}`).catch((error) => { if (error.status === 401) location.href = '/'; throw error; });
  let round = board.rounds[0];
  let part = 0; // what's open: a board's number, 'intro', 'final' or 'kit'

  // Saving

  const saved = h('span.saved', { role: 'status' }, 'Saved');
  const savedToo = h('span.saved', { role: 'status' }, 'Saved'); // the same, in the advanced editor
  const say = (words) => { saved.textContent = words; savedToo.textContent = words; };
  let [timer, saving, dirty, stuck] = [null, false, false, false];
  function changed() {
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

  // The board

  const title = h('input.title-input', { type: 'text', value: board.title, maxLength: LIMITS.title, 'aria-label': 'Board title', placeholder: 'Board title', oninput() { board.title = this.value; changed(); } });
  const grid = h('div.edit-grid');
  const progress = h('span.progress');
  const tools = h('div.row');
  const flow = h('nav.flow', { 'aria-label': 'Parts of the game' });
  const section = h('div.part');
  const boardPart = [h('div.section-head', {}, progress, tools), h('div.edit-scroll', {}, grid), h('p.hint', {}, 'Click a square to write its question and answer. Empty squares can’t be picked in a game.')];
  const host = h('button.button.primary', { onclick: tryTo(async () => {
    // A save that's already going has the board as it was a moment ago, so wait for it and save what came after
    await save();
    for (let n = 0; saving && n < 150; n++) await new Promise((done) => { setTimeout(done, 100); });
    await save();
    if (dirty || saving) throw new Error('The board isn’t saved yet. Try again in a moment.');
    location.href = `/host/${(await api('/api/games', { method: 'POST', body: { board: id } })).code}`;
  }) }, 'Host this board');
  app.replaceChildren(
    h('header.bar.light', {}, logo(true), title, saved, themeSwitch(), host),
    h('main.editor', {}, flow, section));

  const rows = () => round.categories[0].clues.length;
  const isEmpty = (clue, side) => slidesOf(clue, side).every(isEmptySlide);
  const summary = (clue) => slidesOf(clue, 'question').map(slideWords).find(Boolean) ?? '';
  /** The game in order: rules, boards, the final question. Gimmicks run through all of it. */
  function drawFlow() {
    const step = (to, name, note, off = false) => h('button', { 'aria-current': part === to ? 'true' : null, class: off ? 'off' : '', onclick() { part = to; if (typeof to === 'number') round = board.rounds[to]; draw(); } }, h('strong', {}, name), h('small', {}, note));
    flow.replaceChildren(
      step('intro', 'Rules', board.intro ? `${board.intro.length} ${board.intro.length === 1 ? 'slide' : 'slides'}` : 'None', !board.intro),
      ...board.rounds.map((r, n) => { const values = r.categories.flatMap((c) => c.clues.map((x) => x.value)); return step(n, roundName(board, n), `${Math.min(...values)} to ${Math.max(...values)}`); }),
      board.rounds.length < LIMITS.rounds && h('button.add', { onclick: addBoard }, h('strong', {}, '+'), h('small', {}, 'Add a board')),
      step('final', board.final?.name || 'Final question', board.final ? 'With wagers' : 'None', !board.final),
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
  }
  function moveBoard(by) { board.rounds.splice(part + by, 0, ...board.rounds.splice(part, 1)); part += by; update(); }
  let minis = [];
  const mini = (slide) => { const made = makeSlide(slide, { controls: true }); minis.push(made); return h('div.slide-frame', {}, made.el); };
  const editSlides = tryTo(async () => {
    const { openAdvanced } = await import('./advanced.js');
    const [first = emptySlide(), ...rest] = board.intro ?? [];
    const pages = { question: first, answer: emptySlide(), more: { question: rest, answer: [] } };
    await openAdvanced({ clue: pages, side: 'question', only: 'Slides', hue: 1, title: 'Before the game', saved: savedToo, changed() { const all = slidesOf(pages, 'question'); if (all.every(isEmptySlide)) delete board.intro; else board.intro = all; changed(); } });
    draw();
  });
  const PARTS = {
    intro: () => (board.intro ? [h('div.section-head', {}, h('p', {}, 'Shown when the game starts. The host can bring them back at any time.'), h('div.row', {}, h('button.button.primary', { onclick: editSlides }, 'Change the slides'), h('button.button', { async onclick() { if (await ask('Remove the rules slides?', { yes: 'Remove', danger: true })) { delete board.intro; update(); } } }, 'Remove'))), h('div.minis', {}, board.intro.map(mini))]
      : [h('div.empty', {}, h('h3', {}, 'No rules slides'), h('p', {}, 'Explain the rules, the gimmicks or the scoring before the first question.'), h('button.button.primary', { onclick: editSlides }, 'Make some'))]),
    final: () => (board.final ? [h('div.section-head', {}, h('p', {}, 'Everyone makes a secret wager, then writes an answer. You mark each one: right, half, nothing, lose half or wrong.'), h('button.button', { async onclick() { if (await ask('Remove the final question?', { yes: 'Remove', danger: true })) { delete board.final; update(); } } }, 'Remove')),
      h('div.kit-how', {}, h('label.field', {}, h('span', {}, 'Name'), h('input', { type: 'text', value: board.final.name, maxLength: LIMITS.category, placeholder: 'Final question', oninput() { board.final.name = this.value; rename(this.value || 'Final question'); changed(); } })),
        h('label.field', {}, h('span', {}, 'Everyone may wager up to'), h('input', { type: 'number', min: 0, max: LIMITS.cap, step: 100, value: board.final.cap, onchange() { board.final.cap = Math.min(LIMITS.cap, Math.max(0, Math.round(Number(this.value) || 0))); this.value = board.final.cap; changed(); } }), h('small', {}, 'Or everything they have, if that’s more.'))),
      h('div.minis', {}, [['question', 'Question'], ['answer', 'Answer']].map(([side, name]) => h('button.mini-side', { onclick: () => openClue('final', side) }, h('strong', {}, name), isEmpty(board.final, side) ? h('div.slide-frame', {}, h('p.preview-empty', {}, `Write the ${side}`)) : mini(board.final[side]))))]
      : [h('div.empty', {}, h('h3', {}, 'No final question'), h('p', {}, 'One last question for everyone at once, with secret wagers.'), h('button.button.primary', { onclick() { board.final = { ...emptyFinal(), cap: Math.max(...board.rounds.flatMap((r) => r.categories.flatMap((c) => c.clues.map((x) => x.value)))) }; update(); } }, 'Add one'))]),
  };
  function draw() {
    drawFlow();
    for (const made of minis) made.destroy();
    minis = [];
    if (part === 'kit') return drawKit(section, board, () => { drawFlow(); changed(); });
    if (PARTS[part]) return section.replaceChildren(...PARTS[part]());
    if (!grid.isConnected) section.replaceChildren(...boardPart);
    drawBoard();
  }
  function drawBoard() {
    const all = round.categories.flatMap((c) => c.clues);
    progress.textContent = `${all.filter(isPlayable).length} of ${all.length} questions written`;
    grid.style.setProperty('--columns', round.categories.length);
    grid.replaceChildren(
      ...round.categories.map((category, c) => h('div.edit-head', { class: `hue-${c}` },
        h('textarea', { value: category.name, rows: 2, maxLength: LIMITS.category, placeholder: `Category ${c + 1}`, 'aria-label': `Name of category ${c + 1}`, oninput() { category.name = this.value.replace(/\n/g, ' '); changed(); }, onkeydown(event) { if (event.key === 'Enter') { event.preventDefault(); this.blur(); } } }),
        h('div.edit-head-tools', {},
          c > 0 && h('button', { title: 'Move left', 'aria-label': `Move category ${c + 1} left`, onclick: () => move(c, c - 1) }, '←'),
          c < round.categories.length - 1 && h('button', { title: 'Move right', 'aria-label': `Move category ${c + 1} right`, onclick: () => move(c, c + 1) }, '→'),
          round.categories.length > 1 && h('button', { title: 'Remove category', 'aria-label': `Remove category ${c + 1}`, onclick: () => removeCategory(c) }, '×')))),
      ...Array.from({ length: rows() }, (_, r) => round.categories.map(({ clues }, c) => {
        const clue = clues[r];
        const done = isPlayable(clue);
        return h('button.edit-cell', { class: done ? `hue-${c} done` : '', 'aria-label': `${clue.value} points: ${summary(clue) || (done ? 'a slide' : 'empty')}`, onclick: () => openClue(c, r) },
          h('strong', {}, String(clue.value)), h('span', {}, summary(clue) || (done ? 'A slide' : 'Add a question')), done && isEmpty(clue, 'answer') && h('em', {}, 'No answer yet'));
      })).flat());
    tools.replaceChildren(...[
      board.rounds.length > 1 && h('input.round-name', { type: 'text', value: round.name ?? '', maxLength: LIMITS.category, placeholder: roundName(board, part), 'aria-label': 'Name of this board', oninput() { if (this.value.trim()) round.name = this.value; else delete round.name; rename(roundName(board, part)); changed(); } }),
      h('button.button', { disabled: round.categories.length >= LIMITS.categories, onclick() { round.categories.push(emptyCategory(round.categories[0].clues.map((x) => x.value))); update(); } }, 'Add category'),
      h('button.button', { disabled: rows() >= LIMITS.rows, onclick() { const values = round.categories[0].clues.map((x) => x.value); const step = values.length > 1 ? values.at(-1) - values.at(-2) : values[0]; for (const c of round.categories) c.clues.push(emptyClue(Math.max(0, Math.min(LIMITS.value, values.at(-1) + step)))); update(); } }, 'Add row'),
      h('button.button', { disabled: rows() <= 1, onclick: removeRow }, 'Remove last row'),
      h('button.button', { onclick: setPoints }, 'Set points'),
      ...(board.rounds.length > 1 ? [part > 0 && h('button.button', { onclick: () => moveBoard(-1) }, 'Play earlier'), part < board.rounds.length - 1 && h('button.button', { onclick: () => moveBoard(1) }, 'Play later'), h('button.button', { onclick: removeBoard }, 'Remove board')] : [])].filter(Boolean));
  }
  const update = () => { draw(); changed(); };
  function move(from, to) { round.categories.splice(to, 0, ...round.categories.splice(from, 1)); update(); }
  const written = (clues) => clues.filter((x) => !isEmpty(x, 'question') || !isEmpty(x, 'answer')).length;
  async function removeCategory(c) {
    const n = written(round.categories[c].clues);
    if (n && !await ask('Remove this category?', { text: `Its ${n === 1 ? 'question goes' : `${n} questions go`} with it.`, yes: 'Remove', danger: true })) return;
    round.categories.splice(c, 1);
    update();
  }
  async function removeRow() {
    const n = written(round.categories.map((c) => c.clues.at(-1)));
    if (n && !await ask('Remove the last row?', { text: `${n === 1 ? 'A question goes' : `${n} questions go`} with it.`, yes: 'Remove', danger: true })) return;
    for (const c of round.categories) c.clues.pop();
    update();
  }
  async function setPoints() {
    const step = await ask('Points for the first row', { text: 'Each row below is worth that much more. 100 gives 100, 200, 300 and so on.', yes: 'Set points', input: { type: 'number', min: 1, max: LIMITS.value / LIMITS.rows, value: round.categories[0].clues[0].value || 100 } });
    const n = Math.round(Number(step));
    if (!step || !(n > 0) || n * rows() > LIMITS.value) return;
    for (const c of round.categories) c.clues.forEach((x, r) => { x.value = n * (r + 1); });
    update();
  }

  // One clue

  /** A square, or `openClue('final', side)`. */
  function openClue(c, r) {
    const isFinal = c === 'final';
    let [side, preview, uploading] = [isFinal ? r : 'question', null, null];
    const kept = {}; // media taken off a slide by changing its layout, in case they change back
    const dialog = h('dialog.clue-editor', { onclose() { uploading?.abort(); preview?.destroy(); dialog.remove(); draw(); if (!isFinal) grid.children[round.categories.length * (r + 1) + c]?.focus(); } });
    const go = (dc, dr) => {
      const at = (c + dc) + (r + dr) * round.categories.length;
      const all = round.categories.length * rows();
      const next = (at + all) % all;
      c = next % round.categories.length;
      r = Math.floor(next / round.categories.length);
      side = 'question';
      build();
    };
    const stage = h('div.preview-frame');
    let previewTimer;
    const showPreview = (slide) => { preview?.destroy(); preview = makeSlide(slide, { controls: true }); stage.replaceChildren(preview.el); if (isEmptySlide(slide)) stage.append(h('p.preview-empty', {}, 'Your slide shows up here')); };

    function build() {
      uploading?.abort();
      const category = isFinal ? { name: board.final.name || 'Final question' } : round.categories[c];
      const clue = isFinal ? board.final : category.clues[r];
      const hue = isFinal ? 1 : c;
      const slide = clue[side];
      const slideKey = `${c} ${r} ${side}`;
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
      const count = slidesOf(clue, side).length;
      const advanced = tryTo(async () => {
        const { openAdvanced } = await import('./advanced.js');
        await openAdvanced({ clue, side, hue, title: isFinal ? category.name : `${category.name || `Category ${c + 1}`} for ${clue.value}`, saved: savedToo, changed });
        build();
      });
      /** An advanced slide back to a simple one, with its words and its first picture, sound or video. */
      async function simplify() {
        if (!await ask('Make this a simple slide?', { text: 'It keeps its words and its first picture, sound or video. Everything else on it is lost.', yes: 'Make it simple', danger: true })) return;
        const media = mediaOf(slide)[0] ?? null;
        const layout = Object.keys(LAYOUTS).find((x) => (media ? fitMedia(media, LAYOUTS[x].media) && LAYOUTS[x].media.includes(media.sound ? 'audio' : media.kind) : x === 'text'));
        clue[side] = { layout, text: isEmptySlide(slide) ? '' : slide.objs.some((o) => o.type === 'box' || o.type === 'table') ? slideWords({ ...slide, bgMedia: null, objs: slide.objs.filter((o) => !o.media) }).slice(0, LIMITS.text) : '', media };
        changed();
        build();
      }

      /** How players answer, and the things to sort if that's how. */
      function answerWith() {
        const kinds = isFinal ? [['', 'Write an answer'], ['order', REPLIES.order]] : Object.entries(REPLIES);
        const fill = (always) => {
          const found = itemsFrom(slidesOf(clue, 'question'), slidesOf(clue, 'answer'), LIMITS.items);
          if (found.items.length) { clue.items = found.items.map((x) => ({ ...x, name: x.name.slice(0, LIMITS.item) })); if (found.known) delete clue.judged; else clue.judged = true; toast(found.known ? 'Filled in from your slides, in the answer’s order. Check it.' : 'Filled in from your slides. Their right order isn’t clear, so you pick who did best in the game.'); } else if (always) toast('There are fewer than three pictures on these slides.', true);
        };
        const choose = h('select', { onchange() {
          if (this.value) clue.reply = this.value; else delete clue.reply;
          if (clue.reply === 'order' && !clue.items?.length) { clue.items = [1, 2, 3].map(() => ({ name: '', file: null })); fill(false); }
          changed();
          build();
        } }, kinds.map(([value, name]) => h('option', { value, selected: value === (clue.reply ?? '') }, name)));
        const about = clue.reply === 'order' ? 'Players get these shuffled and drag them into order.' : clue.reply ? 'Answers come in with their times, and only the host sees them until they’re marked. The host gives each full points, half or none.' : '';
        return h('div.field', {}, h('label.field', {}, h('span', {}, 'Players answer with'), choose, about && h('small', {}, about)), clue.reply === 'order' && itemList(fill));
      }
      function itemList(fill) {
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
        const list = h('ol.order.edit-order', {}, clue.items.map((item, i) => {
          const name = item.name || `thing ${i + 1}`;
          const picker = h('input', { type: 'file', accept: ACCEPT.image, hidden: true, onchange: tryTo(async (event) => { const [file] = event.target.files; if (!file) return; const media = await send(file); if (media?.kind !== 'image') throw new Error('That isn’t a picture.'); item.file = media.file; changed(); if (stillHere()) build(); }) });
          return h('li', { 'data-at': i }, h('button.grip', { type: 'button', tabIndex: -1, 'aria-label': `Drag ${name}` }, '⠿'),
            item.file ? h('button.item-picture', { type: 'button', title: 'Take the picture off', 'aria-label': `Take the picture off ${name}`, onclick() { item.file = null; again(); } }, h('img', { src: `/media/${item.file}`, alt: '', draggable: false })) : h('button.item-picture', { type: 'button', title: 'Add a picture', 'aria-label': `Add a picture to ${name}`, onclick: () => picker.click() }, '+'), picker,
            h('input', { type: 'text', value: item.name, maxLength: LIMITS.item, placeholder: item.file ? 'Name (optional)' : 'Name', 'aria-label': `Name of thing ${i + 1}`, oninput() { item.name = this.value; changed(); } }),
            h('div.nudge', {}, h('button', { type: 'button', disabled: i === 0, 'aria-label': `Move ${name} up`, onclick() { clue.items.splice(i - 1, 0, ...clue.items.splice(i, 1)); again(i - 1, '↑'); } }, '↑'), h('button', { type: 'button', disabled: i === clue.items.length - 1, 'aria-label': `Move ${name} down`, onclick() { clue.items.splice(i + 1, 0, ...clue.items.splice(i, 1)); again(i + 1, '↓'); } }, '↓'), h('button', { type: 'button', 'aria-label': `Remove ${name}`, onclick() { clue.items.splice(i, 1); again(); } }, '×')));
        }));
        sortable(list, () => { const next = [...list.children].map((x) => clue.items[Number(x.dataset.at)]); if (next.some((x, i) => x !== clue.items[i])) { clue.items = next; again(); } });
        return h('div.field', {}, h('label.tick', {}, h('input', { type: 'checkbox', checked: clue.judged === true, onchange() { if (this.checked) clue.judged = true; else delete clue.judged; again(); } }), 'No right order: the host picks who did best'), h('span', {}, clue.judged ? 'Things to put in order' : 'In the right order, first to last'), list, h('div.row', {},
          h('button.button', { type: 'button', disabled: clue.items.length >= LIMITS.items, onclick() { clue.items.push({ name: '', file: null }); again(); [...dialog.querySelectorAll('.edit-order input[type=text]')].at(-1)?.focus(); } }, 'Add'),
          h('button.button', { type: 'button', async onclick() { if (itemsOf(clue).length && !await ask('Fill in from the slides?', { text: 'This replaces the list.', yes: 'Fill in' })) return; fill(true); again(); } }, 'Fill in from the slides')));
      }

      const text = !free && h('textarea', { value: slide.text, maxLength: LIMITS.text, rows: slide.layout === 'text' ? 6 : 3, placeholder: side === 'question' ? 'What is the question?' : 'What is the answer?', oninput() { slide.text = this.value; changed(); clearTimeout(previewTimer); if (preview && !isEmptySlide(slide) && !stage.querySelector('.preview-empty')) preview.update(slide); else showPreview(slide); } });
      const tab = (name, label) => h('button', { role: 'tab', 'aria-selected': String(side === name), onclick() { side = name; build(); } }, label, isEmpty(clue, name) ? null : h('i.dot', { title: 'Written' }));
      dialog.onpaste = (event) => {
        const file = [...event.clipboardData.files][0];
        if (file && !free && LAYOUTS[slide.layout].media.length && !slide.media) { event.preventDefault(); upload(file); }
      };
      dialog.replaceChildren(
        h('header', { class: `hue-${hue}` },
          h('div.clue-editor-title', {}, h('span', {}, category.name || `Category ${c + 1}`), !isFinal && h('label', {}, h('input', { type: 'number', min: 0, max: LIMITS.value, step: 50, value: clue.value, 'aria-label': 'Points', onchange() { clue.value = Math.min(LIMITS.value, Math.max(0, Math.round(Number(this.value) || 0))); this.value = clue.value; changed(); } }), 'points')),
          h('div.row', {}, !isFinal && [h('button.button', { onclick: () => go(-1, 0) }, 'Previous'), h('button.button', { onclick: () => go(1, 0) }, 'Next')], h('button.button.ink', { onclick: () => dialog.close() }, 'Done'))),
        h('div.clue-editor-body', {},
          h('div.fields', {},
            h('div.tabs', { role: 'tablist' }, tab('question', 'Question'), tab('answer', 'Answer')),
            count > 1 && h('p.more-slides', {}, h('strong', {}, `This ${side} has ${count} slides.`), ' Here you see the first. The others are in the advanced editor.'),
            free && [h('p', {}, 'This slide was made in the advanced editor.'), h('div.row', {}, h('button.button.primary', { onclick: advanced }, 'Open the advanced editor'), h('button.button', { onclick: simplify }, 'Make it simple'))],
            side === 'question' && answerWith(),
            !free && [h('fieldset.layouts', {}, h('legend', {}, 'Layout'), Object.entries(LAYOUTS).map(([layout, { name }]) => h('label', {}, h('input', { type: 'radio', name: 'layout', checked: slide.layout === layout, onchange: () => setLayout(layout) }), h(`span.layout-icon.icon-${layout}`, { 'aria-hidden': 'true' }, h('i'), h('i')), h('span', {}, name)))),
            mediaFields(),
            h('label.field', {}, h('span', {}, slide.layout === 'text' ? 'Text' : 'Text (optional)'), text),
            h('div.go-advanced', {}, h('button.button', { onclick: advanced }, 'Advanced'), h('p.hint', {}, 'Put things anywhere, use shapes and tables, or add more slides.'))]),
          h('div.preview', {}, stage, side === 'answer' && h('p.hint', {}, 'Only the host sees this until they show the answer.'))));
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
