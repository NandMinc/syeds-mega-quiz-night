// Start page: join a game, and your boards when you're signed in.
import { api, ask, h, paint, themeSwitch, toast, tryTo } from '../lib/dom.js';
import { people } from './people.js';

const PROBLEMS = {
  'not-invited': 'That Google account can’t make boards yet. Ask a friend who runs the site for the invite link. You can still join games.',
  'old-invite': 'That invite link doesn’t work any more. Ask for the new one.',
  removed: 'That Google account can’t make boards any more. You can still join games.',
  full: 'There’s no room for more board makers. Tell whoever runs the site.',
  'sign-in': 'Signing in didn’t work. Try again.',
};

export async function home(app) {
  const me = await api('/api/me');
  const byInvite = location.pathname.startsWith('/invite/');
  const issue = PROBLEMS[byInvite && !me.user && !me.invited ? 'old-invite' : new URLSearchParams(location.search).get('problem')];
  // The invite stays in the address until they're in: some apps' built-in browsers can't sign in, and it can be copied to a real one
  if (issue || (byInvite && me.user)) history.replaceState(null, '', '/');

  const code = h('input.code-input', { type: 'text', name: 'code', maxLength: 4, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, placeholder: 'ABCD', 'aria-label': 'Game code', oninput() { this.value = this.value.toUpperCase().replace(/[^A-Z]/g, ''); } });
  const join = h('form.join', {
    onsubmit: tryTo(async (event) => {
      event.preventDefault();
      if (code.value.length !== 4) { code.focus(); throw new Error('A game code is four letters.'); }
      await api(`/api/games/${code.value}`);
      location.href = `/${code.value}`;
    }),
  }, h('h2', {}, 'Join a game'), h('div.join-row', {}, code, h('button.button.primary.big', {}, 'Join')), h('p.hint', {}, 'The host has the code. You don’t need an account.'));

  const hero = h('header.hero', {}, h('div.hero-words', {}, h('h1.wordmark', {}, h('span', {}, 'Syed’s'), h('span.mega', {}, 'Mega'), h('span', {}, 'Quiz Night')), !me.user && h('p', {}, 'Build a board, share the code, and race your friends to the buzzer.')), join);
  const main = h('main.home');
  app.replaceChildren(hero, main);
  main.append(h('div.row.end', {}, themeSwitch()));
  if (issue) toast(issue, true);
  if (!me.user) {
    main.append(h('section.signin', {}, h('div', {}, h('h2', {}, me.invited ? 'You’re invited to make boards' : 'Make and host boards'), h('p', {}, 'Sign in to write questions with pictures, sound and video, then host them for your friends.'),
      me.invited && h('p', {}, 'If Google won’t let you sign in here, open this link in Safari or Chrome.')),
      h('div.row', {}, me.google && h('a.button.primary.big', { href: '/auth/google' }, 'Sign in with Google'), me.dev && h('a.button.big', { href: '/auth/dev' }, 'Sign in as local tester'))));
    return;
  }

  const list = h('div');
  main.append(h('div.section-head', {}, h('h2', {}, 'Your boards'), h('div.row', {},
    h('button.button.primary', { onclick: tryTo(async () => { location.href = `/edit/${(await api('/api/boards', { method: 'POST', body: {} })).id}`; }) }, 'New board'),
    h('button.button', { onclick: tryTo(async () => { (await import('./import.js')).openImport(); }) }, 'Import slides'),
    h('button.button.quiet', { title: me.user, onclick: tryTo(async () => { await fetch('/auth/logout', { method: 'POST' }); location.reload(); }) }, 'Sign out'))), list);

  async function refresh() {
    const { boards, games } = await api('/api/boards');
    list.replaceChildren(
      ...(games.length ? [h('div.running', {}, games.map((g) => h('div.running-game', {}, h('span', {}, h('strong', {}, g.title), ` is running. Code ${g.code}, ${g.players} ${g.players === 1 ? 'player' : 'players'}`),
        h('div.row', {}, h('a.button.primary', { href: `/host/${g.code}` }, 'Back to hosting'), h('button.button', { onclick: tryTo(async () => { if (await ask('End this game?', { text: 'Everyone in it is sent out. The scores so far are kept under the board’s results.', yes: 'End game', danger: true })) { await api(`/api/games/${g.code}`, { method: 'DELETE' }); await refresh(); } }) }, 'End')))))] : []),
      boards.length ? h('div.cards', {}, boards.map(card)) : h('div.empty', {}, h('h3', {}, 'No boards yet'), h('p', {}, 'Start with five categories, worth 100 to 500 points. You can change the size.')));
  }
  function card(b) {
    const { written: filled, questions: all } = b;
    const parts = [b.boards > 1 && `${b.boards} boards`, b.final && 'a final'].filter(Boolean).join(' and ');
    const mini = h('div.mini', { 'aria-hidden': 'true' }, Array.from({ length: b.rows }, (_, r) => b.filled.map((column, c) => h('i', { ...(column[r] ? paint(b.colors[c]) : { class: 'none' }) }))));
    mini.style.setProperty('--columns', b.filled.length);
    return h('article.card', {},
      h('a.card-main', { href: `/edit/${b.id}` }, mini, h('h3', {}, b.title), h('p', {}, filled === all ? `${all} questions, ready to play` : `${filled} of ${all} questions written`, parts && `. With ${parts}`)),
      h('div.card-actions', {},
        h('button.button.primary', { disabled: filled === 0, onclick: tryTo(async () => { location.href = `/host/${(await api('/api/games', { method: 'POST', body: { board: b.id } })).code}`; }) }, 'Host'),
        h('a.button', { href: `/edit/${b.id}` }, 'Edit'),
        b.games > 0 && h('button.button.quiet', { title: 'Scores of games played with this board', onclick: tryTo(async () => { (await import('./results.js')).openResults(b.id, b.title, refresh); }) }, 'Results'),
        h('button.button.quiet', { onclick: tryTo(async () => { await api('/api/boards', { method: 'POST', body: { copy: b.id } }); await refresh(); }) }, 'Copy'),
        h('button.button.quiet', { onclick: tryTo(async () => { if (await ask(`Delete “${b.title}”?`, { text: `The board and its questions${b.games ? ' and results' : ''} can’t be brought back.`, yes: 'Delete', danger: true })) { await api(`/api/boards/${b.id}`, { method: 'DELETE' }); await refresh(); } }) }, 'Delete')));
  }
  addEventListener('boards', () => refresh().catch(() => {})); // import.js made one
  await refresh();
  if (me.admin) main.append(await people());
}
