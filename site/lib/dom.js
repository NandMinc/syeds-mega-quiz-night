// Small helpers for building pages. Text always goes in as text, never as HTML.

/** h('button.primary', { onclick }, 'Save') */
export function h(tag, props = {}, ...children) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.className = `${el.className} ${value}`.trim();
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key in el && !['list', 'form', 'role'].includes(key)) el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(3).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

/** A colour's props for h(): one of the site's eight by number, or '#rrggbb' with words that can be read on it. */
export function paint(color, more = '') {
  if (typeof color !== 'string') return { class: `hue-${color} ${more}` };
  const [r, g, b] = [1, 3, 5].map((i) => { const x = parseInt(color.slice(i, i + 2), 16) / 255; return x <= 0.04 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return { class: more, style: `--tile:${color};--edge:color-mix(in srgb,${color},#000 32%);${light < 0.2 ? '--ink:#fff;' : ''}--bright:color-mix(in srgb,${color},#fff ${light < 0.3 ? 55 : 0}%)` };
}

/**
 * Part of a page that's rebuilt only when its data changes. Without this, a button could be replaced between pressing and
 * letting go, and the click would be lost.
 */
export function region(tag, build) {
  const el = h(tag);
  let last;
  return {
    el,
    set(data) {
      const now = JSON.stringify(data);
      if (now === last) return;
      last = now;
      const focused = el.contains(document.activeElement) ? document.activeElement.dataset.keep : null;
      el.replaceChildren(...[build(data)].flat(3).filter(Boolean));
      if (focused) el.querySelector(`[data-keep="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
    },
  };
}

let toasts;
/** `kind` is true for a problem, or a class for how it looks. */
export function toast(message, kind = '') {
  toasts ??= document.body.appendChild(h('div.toasts', { role: 'status', popover: 'manual' }));
  const el = h('div.toast', { class: kind === true ? 'bad' : kind }, message);
  toasts.append(el);
  while (toasts.children.length > 3) toasts.firstChild.remove();
  // Showing it again puts it above any dialog that opened since
  toasts.hidePopover();
  toasts.showPopover();
  setTimeout(() => el.remove(), 4500);
  return el;
}

/** A question in a dialog. Resolves to true, or to the text if there's an `input`, or to null when dismissed. */
export function ask(title, { text = '', yes = 'OK', no = 'Cancel', danger = false, input = null } = {}) {
  return new Promise((resolve) => {
    const field = input && h('input', { type: 'text', maxLength: 60, 'aria-label': title, ...input });
    const form = h('form', { method: 'dialog' },
      h('h2', {}, title), text && h('p', {}, text), field,
      h('div.row.end', {}, h('button.button', { type: 'button', onclick: () => dialog.close() }, no), h('button.button', { class: danger ? 'danger' : 'primary', type: 'submit', value: 'yes' }, yes)));
    const dialog = h('dialog.ask', { onclose() { dialog.remove(); resolve(dialog.returnValue === 'yes' ? (field ? field.value : true) : null); } }, form);
    document.body.append(dialog);
    dialog.showModal();
    field?.select();
  });
}

export async function api(path, { method = 'GET', body, raw } = {}) {
  let response;
  try {
    response = await fetch(path, { method, body: raw ?? (body && JSON.stringify(body)) });
  } catch { throw Object.assign(new Error('Can’t reach the site. Check your connection.'), { status: 0 }); }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(result.error ?? 'Something went wrong.'), { status: response.status });
  return result;
}
/** For click handlers: shows what went wrong instead of failing silently. */
export const tryTo = (work) => async (...args) => { try { return await work(...args); } catch (error) { toast(error.message, true); return undefined; } };

export async function copy(text, done = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(done); } catch { await ask('Copy this', { yes: 'Done', input: { value: text, readOnly: true, maxLength: 500 } }); }
}

/** One of a list, in a dialog: [{ value, name, about }]. Resolves to its value, or null. */
export function pickOne(title, options, text = '') {
  return new Promise((resolve) => {
    let picked = null;
    const dialog = h('dialog.ask', { onclose() { dialog.remove(); resolve(picked); } }, h('div.pick', {}, h('h2', {}, title), text && h('p', {}, text),
      options.map(({ value, name, about }) => h('button.button', { onclick() { picked = value; dialog.close(); } }, h('span', {}, name, about && h('small', {}, about)))),
      h('div.row.end', {}, h('button.button', { onclick: () => dialog.close() }, 'Cancel'))));
    document.body.append(dialog);
    dialog.showModal();
  });
}

/** Light, dark or whatever the system says. theme.js sets it when a page opens. */
export function themeSwitch() {
  let now = '';
  try { now = localStorage.getItem('theme') ?? ''; } catch { /* no storage */ }
  return h('select.theme', { 'aria-label': 'Light or dark', title: 'Light or dark', onchange() {
    document.documentElement.dataset.theme = this.value;
    try { if (this.value) localStorage.setItem('theme', this.value); else localStorage.removeItem('theme'); } catch { /* only for this page then */ }
  } }, [['', 'System colours'], ['light', 'Light'], ['dark', 'Dark']].map(([value, name]) => h('option', { value, selected: value === now }, name)));
}

export const logo = (small = false) => h('a.logo', { href: '/', class: small ? 'small' : '', 'aria-label': 'Syed’s Mega Quiz Night, start page' },
  h('img', { src: '/icon.svg', alt: '' }), h('span', {}, h('span.logo-top', {}, 'Syed’s '), h('span.logo-mega', {}, 'Mega'), h('span.logo-top', {}, ' Quiz Night')));
export const score = (n = 0) => (n < 0 ? `−${Math.abs(n).toLocaleString('en')}` : n.toLocaleString('en'));
