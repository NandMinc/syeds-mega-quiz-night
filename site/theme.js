// Loaded before the page is drawn, so a picked theme doesn't flash. Without one, the system decides. The switch is in lib/dom.js.
try { document.documentElement.dataset.theme = localStorage.getItem('theme') ?? ''; } catch { /* no storage: the system decides */ }
