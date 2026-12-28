// A practice game over the editor: the host's screen on the left, a player's on the right. It's a real game, so both behave as they
// will, but it isn't listed or kept (`trial` in server/rooms.js). Each screen is a page of its own in a frame.
import { api, h, toast, tryTo } from '../lib/dom.js';

const COMPUTER = 1180; // how wide a page thinks its screen is, at least, so it's laid out like on a computer
const PHONE = [390, 844];

export const openPractice = tryTo(async (board) => {
  const start = async () => (await api('/api/games', { method: 'POST', body: { board, trial: true } })).code;
  let code = await start();
  let phone = false;
  const pane = (name) => {
    const frame = h('iframe', { title: name, allow: 'autoplay; fullscreen' });
    // The logo and "Back to your boards" lead out of the game, so out of here
    frame.addEventListener('load', () => { const { pathname } = frame.contentWindow.location; if (!['blank', `/host/${code}`, `/${code}`].includes(pathname)) page.close(); });
    return { frame, box: h('div.practice-screen', {}, frame) };
  };
  const [host, player] = [pane('The host’s screen'), pane('The player’s screen')];
  function fit() {
    for (const { frame, box } of [host, player]) {
      const [w, tall] = [box.clientWidth, box.clientHeight];
      const small = phone && frame === player.frame;
      const width = small ? PHONE[0] : Math.max(COMPUTER, w);
      const scale = small ? Math.min(1, w / width, tall / PHONE[1]) : w / width;
      Object.assign(frame.style, { width: `${width}px`, height: `${small ? PHONE[1] : tall / scale}px`, scale, left: `${(w - width * scale) / 2}px` });
    }
  }
  const load = () => { host.frame.src = `/host/${code}`; player.frame.src = `/${code}?test`; };
  const view = h('button.button.dark', { onclick() { phone = !phone; this.textContent = phone ? 'Player on a computer' : 'Player on a phone'; fit(); } }, 'Player on a phone');
  const again = h('button.button.dark', { onclick: tryTo(async () => { code = await start(); load(); }) }, 'Start over');
  const sizes = new ResizeObserver(fit);
  const page = h('dialog.look.practice', { 'aria-label': 'Preview board', onclose() { sizes.disconnect(); page.remove(); api(`/api/games/${code}`, { method: 'DELETE' }).catch(() => {}); } },
    h('header.look-bar', {}, h('strong', {}, 'Preview board'), h('span.practice-note', {}, 'A practice game. Nothing here is kept.'), h('div.row', {}, view, again, h('button.button.primary', { onclick: () => page.close() }, 'Back to the editor'))),
    h('div.practice-screens', {}, h('section', {}, h('h2', {}, 'Host'), host.box), h('section', {}, h('h2', {}, 'Player'), player.box)));
  document.body.append(page);
  page.showModal();
  load();
  sizes.observe(host.box);
  sizes.observe(player.box);
  host.frame.addEventListener('load', () => host.frame.contentWindow.focus(), { once: true }); // so its keys work right away
  if (innerWidth < 700) toast('This is easier to see on a wider screen.');
});
