// The live connection to a game, and the server's clock. Everything that should happen at the same moment for everyone, and
// every buzz, is timed on that clock (server/rooms.js).

export function connect(code, role, { state, message = () => {}, status = () => {} }) {
  let ws;
  let tries = 0;
  let over = false;
  let samples = []; // { offset, trip }
  let offset = 0;
  let lastHeard = 0;

  const send = (data) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data)); };
  const sync = () => send({ t: 'sync', c: performance.now() });
  function learn({ c, s }) {
    const trip = performance.now() - c;
    // The quickest round trip says the most: the least of it can have been waiting on one side
    samples = [...samples, { offset: s - (c + trip / 2), trip }].slice(-12);
    offset = samples.reduce((best, x) => (x.trip < best.trip ? x : best)).offset;
  }

  function open() {
    ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/live?code=${code}&role=${role}`);
    ws.onopen = () => {
      tries = 0;
      samples = [];
      status('on');
      for (let i = 0; i < 6; i++) setTimeout(sync, i * 120);
      message({ t: 'open' });
    };
    ws.onmessage = ({ data }) => {
      lastHeard = performance.now();
      const m = JSON.parse(data);
      if (m.t === 'ping') send({ t: 'pong', n: m.n });
      else if (m.t === 'sync') learn(m);
      else if (m.t === 'state') state(m.state);
      else {
        if (m.t === 'refused' || m.t === 'closed') over = true;
        message(m);
      }
    };
    ws.onclose = () => {
      if (over) return;
      status('off');
      setTimeout(open, Math.min(4000, 300 * 2 ** tries++) * (0.7 + Math.random() * 0.6));
    };
  }
  open();
  setInterval(() => {
    sync();
    // A dropped connection can look open for minutes. The server is never quiet this long
    if (ws.readyState === WebSocket.OPEN && performance.now() - lastHeard > 12_000) ws.close();
  }, 4000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });

  return {
    send,
    /** The server's time now, or at an event's own moment, which is a little earlier than when its handler runs. */
    now: (at = performance.now()) => at + offset,
    stop() { over = true; ws.close(); },
  };
}

/** Calls `work` at a moment on the server's clock. A new call replaces the one before. */
export function alarm(live) {
  let timer;
  return (at, work) => {
    clearTimeout(timer);
    if (at === Infinity) return;
    const wait = at - live.now();
    if (wait <= 0) work(); else timer = setTimeout(work, wait);
  };
}
