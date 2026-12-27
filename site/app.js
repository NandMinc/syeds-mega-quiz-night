// Which page an address is. Each page is a module with one function that fills #app.
import { h } from './lib/dom.js';

const app = document.getElementById('app');
const [, first = '', second = ''] = location.pathname.split('/');
try {
  if (!first || first === 'invite') await (await import('./pages/home.js')).home(app);
  else if (first === 'edit') await (await import('./pages/editor.js')).editor(app, second);
  else if (first === 'host') await (await import('./pages/host.js')).host(app, second.toUpperCase());
  else await (await import('./pages/play.js')).play(app, first.toUpperCase());
} catch (error) {
  console.error(error);
  app.replaceChildren(h('main.message', {}, h('h1', {}, 'That didn’t work'), h('p', {}, error.message), h('a.button.primary', { href: '/' }, 'Back to the start')));
}
