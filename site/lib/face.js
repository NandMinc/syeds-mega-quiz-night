// A player's picture, wherever their name is, and choosing one.
import { h, toast } from './dom.js';
import { ACCEPT, shrinkFace } from './upload.js';

/** Someone's picture, or else their initial on their colour. Their name is always beside it, so it says nothing itself. */
export const face = ({ name = '', face: file, color }) => (file
  ? h('img.face', { src: `/media/${file}`, alt: '', draggable: false })
  : h('span.face', { class: color === undefined ? '' : `hue-${color}`, 'aria-hidden': 'true' }, ([...name][0] ?? '?').toUpperCase()));

/**
 * The part of a form where a player chooses a picture. `picked()` waits for it to be made smaller, and resolves to the picture, to null
 * to take the old one off, or to undefined when nothing changed. `listen(form)` also takes what's pasted or dropped anywhere in it.
 */
export function facePicker({ name = '', file = null, color } = {}) {
  let chosen;
  let working = Promise.resolve();
  let url = null;
  const input = h('input', { type: 'file', accept: ACCEPT.image, onchange() { take(this.files); this.value = ''; } });
  const holder = h('div.face-now');
  const words = h('strong');
  const off = h('button.link', { type: 'button', onclick() { chosen = file ? null : undefined; draw(); } }, 'Take it off');
  function draw() {
    if (url) URL.revokeObjectURL(url);
    url = chosen ? URL.createObjectURL(chosen) : null;
    const has = Boolean(chosen || (file && chosen === undefined));
    holder.replaceChildren(url ? h('img.face', { src: url, alt: 'Your picture' }) : face({ name, color, face: has ? file : null }));
    words.textContent = has ? 'Change picture' : 'Add a picture';
    off.hidden = !has;
  }
  function take(files) {
    const found = [...files].find((x) => x.type.startsWith('image/'));
    if (!found) return;
    working = working.then(async () => { try { chosen = await shrinkFace(found); draw(); } catch (error) { toast(error.message, true); } });
  }
  draw();
  return {
    el: h('div.face-pick', {}, holder, h('label.drop.add-pictures', {}, input, words, h('span', {}, 'Choose, drop or paste. Only for this game')), off),
    async picked() { await working; return chosen; },
    listen(form) {
      form.addEventListener('paste', (event) => { if (event.clipboardData.files.length) { event.preventDefault(); take(event.clipboardData.files); } });
      form.addEventListener('dragover', (event) => event.preventDefault());
      form.addEventListener('drop', (event) => { event.preventDefault(); take(event.dataTransfer.files); });
    },
  };
}
