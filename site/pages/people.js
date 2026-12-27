// For admins, on the start page: the invite link, and who has joined with it.
import { api, ask, copy, h, tryTo } from '../lib/dom.js';

export async function people() {
  const el = h('section.makers');
  async function refresh() {
    const { link, people: all } = await api('/api/people');
    el.replaceChildren(
      h('div.section-head', {}, h('h2', {}, 'Board makers'), h('div.row', {},
        h('button.button.primary', { onclick: () => copy(link, 'Invite link copied') }, 'Copy invite link'),
        h('button.button.quiet', { onclick: tryTo(async () => {
          if (!await ask('Replace the invite link?', { text: 'The old link stops working. Everyone who has joined stays.', yes: 'Replace' })) return;
          const { link: fresh } = await api('/api/invite', { method: 'POST', body: {} });
          await refresh();
          await copy(fresh, 'New invite link copied');
        }) }, 'Replace link'))),
      h('p.hint', {}, 'Anyone who opens the link and signs in with Google can make and host boards. Players don’t need it.'),
      all.length ? h('ul.makers-list', {}, all.map(person)) : h('p.hint', {}, 'Nobody has joined yet.'));
  }
  function person({ id, email, allowed, boards, bytes }) {
    const set = async (value) => { await api(`/api/people/${id}`, { method: 'PUT', body: { allowed: value } }); await refresh(); };
    return h('li', { class: allowed ? '' : 'out' },
      h('div', {}, h('strong', {}, email), h('p', {}, allowed ? `${boards} ${boards === 1 ? 'board' : 'boards'}, ${Math.ceil(bytes / 1e6)} MB of uploads` : 'Removed')),
      allowed
        ? h('button.button.quiet', { onclick: tryTo(async () => { if (await ask(`Remove ${email}?`, { text: 'They can’t make or host boards, and a game they’re hosting ends. Their boards are kept, and you can let them back in.', yes: 'Remove', danger: true })) await set(false); }) }, 'Remove')
        : h('button.button', { onclick: tryTo(() => set(true)) }, 'Let back in'));
  }
  await refresh();
  return el;
}
