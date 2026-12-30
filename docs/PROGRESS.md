# Syed's Mega Quiz Night: progress

## Tasks
| Task | Issue | Who | Files it owns | State |
| --- | --- | --- | --- | --- |
| Hosting | see issues | Nathan's Claude | server side only | waiting for the keys and the app |

## Next
1. A real game night, then fix what annoyed people
2. Ideas: share a board with another maker, a screen-only view for a TV

## Gotchas
- Pages rebuild a part only when its data changed (`region` in `site/lib/dom.js`). Rebuilding always would swallow clicks.
- YouTube needs a `Referrer-Policy` that names the site, or it refuses to play.
- In WebKit, a "Refused to apply a stylesheet" warning comes from Playwright's screenshots, not from the site.
- `selectionchange` also comes from input fields. Check `e.target`, or redrawing a field on it goes round forever.

## Log (last ~10; older entries go to docs/archive/)
- 2026-12-29 [Nathan's Claude]: Undo and redo for every change in the board editor. Unused uploads are kept a day from when they were last used, not from the upload (#36).
- 2026-12-29 [Nathan's Claude]: Drag a square onto another in the editor to swap the questions. Points stay with the squares, titles follow (#34).
- 2026-12-29 [Nathan's Claude]: The simple editor can put an image above full-size text (#32).
- 2026-12-29 [Matt's Claude]: A YouTube sound never shows the video's picture: own Play button in previews, and slow loading isn't taken for blocked (#30).
- 2026-12-29 [Matt's Claude]: The advanced editor has a formatting row like Google Slides: typed text sizes, alignment per line, zoom, shortcuts (#28).
- 2026-12-28 [Matt's Claude]: In the final the host can change the wager rules, set or bar anyone's wager, and change what a question is worth (#26).
- 2026-12-28 [Matt's Claude]: A category can have a picture with its name, or instead of it (#24).
- 2026-12-28 [Matt's Claude]: Answers and slide text hold 2000 characters for long lists, and the boxes grow (#22).
- 2026-12-28 [Matt's Claude]: Players can choose a picture when they join, for that game: lobby, scores, buzzes, results (#20).
- 2026-12-27 [Nathan's Claude]: An upload that gets cut off is sent again, up to 6 times over 50 seconds (#18).
- 2026-12-27 [Nathan's Claude]: Import follows "Show answer" buttons, finds a "Final" button under the squares, drops buttons that only change slides, keeps stretched backgrounds (#16).
- 2026-12-27 [Nathan's Claude]: Everyone picks, closest number, Daily Doubles, countdown, copy and paste questions, results, category colours, see it as a player, preview a board as a practice game, several lines or things in with one click, all slides in the simple editor (#14).
- 2026-12-27 [Nathan's Claude]: Title page, multiple choice, click a spot, take back a right or wrong, a final made of steps, one set of sizes (#14).
