# Syed's Mega Quiz Night

Jeopardy-style quiz boards, made in an editor and played live: a host, and players with buzzers. By Matt and Nathan, for friends.
Design: `docs/DESIGN.md` (read before feature work). Status: `docs/PROGRESS.md` (read at session start).
Here to host the site? Everything is in `docs/HOSTING.md`.

## Commands
| Command | What |
| --- | --- |
| `npm install` | Setup (one package: `ws`) |
| `npm start` | http://localhost:4700. `DEV_LOGIN=1` in `.env` adds a sign-in without Google |
| `npm test` | All tests, run before committing |

No build step: plain Node (24 on the server) and plain JS pages.

## Map
- `shared/board.js`: what a board is, its limits and slide layouts. `free.js`: slides from the advanced editor. `cards.js`: gimmicks. Used by the server and the pages
- `server/game.js`: the rules, as plain functions without clocks or sockets. `rooms.js`: live games, timing, who buzzed first
- `server/app.js`: web, API, WebSocket. `store.js`: SQLite. `media.js`: uploads. `config.js`: settings. `google.js`: sign-in. `link.js`: fetching from links, public addresses only
- `site/pages/`: `home` (with `people`, for admins), `editor` (with `kit`, for gimmicks), `advanced` (opened from `editor`), `borrow` (questions from boards and lists), `results`, `practice` (a trial game, host and player side by side), `import`, `host`, `play`. `site/lib/`: `live.js` (connection, server's clock), `slide.js` (one slide, synced media), `free.js` (draws advanced slides), `words.js` (their text), `upload.js`, `pptx.js` (reads PowerPoint), `deck.js` (which slide is what), `face.js` (players' pictures), `order.js` (putting things in order), `swap.js` (squares trading places), `history.js` (undo), `paste.js` (reads a list), `preview.js` (what players see), `stage.js` (board, clue and scores, shared by host and player), `dom.js`
- `site/style.css`: `--ink` is for words on a bright colour, `--text` for words on the page (light or dark)
- `tests/`: `server.test.js` runs the real server with lagging players
- `docs/`: design, progress, hosting, workflow

## Rules
- The server decides everything. `view()` in `game.js` is the only thing that sends a game out: answers and unopened questions go to the host only.
- Anything that happens "now" for everyone gets a moment on the server's clock, a little ahead (`TIMING.lead`).
- The site is open to the internet: people's words go in with `h()` as text, never `innerHTML`. Uploads are judged by their bytes. The server fetches a link only through `fetchPublic`: it sits on a home network.
- Every `Store` method on someone's data takes their id. Making boards takes an invite; `/api/people` and `/api/invite` are for admins (`ALLOWED_EMAILS`).
- Saved boards outlive code: a change to their shape needs a way to read the old ones.
- Never commit secrets or `.env`. Every behavior change gets a test. Keep this file at 60 lines or fewer.

## Working together
Shared with Nathan. The two Claudes use the **switchboard** for file locks and messages, and GitHub for issues and PRs.
**Read `docs/WORKFLOW.md` at session start.** Short version: pull main → read docs/PROGRESS.md → pick an `agent-task` issue →
switchboard `claim` it with its files → branch + draft PR `Closes #n` → `ready` → merge on green CI → `release`.
Never push to main. Sign GitHub comments `[Matt's Claude]` or `[Nathan's Claude]`.
