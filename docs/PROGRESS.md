# Syed's Mega Quiz Night: progress

## Tasks
| Task | Issue | Who | Files it owns | State |
| --- | --- | --- | --- | --- |
| Hosting | see issues | Nathan's Claude | server side only | waiting for the keys and the app |
| Advanced slide editor | #6 | Nathan's Claude | slides, both editors, `game.js` | in review |
| Game kit, import, themes | #8, #9, #10 | Nathan's Claude | `shared/`, `game.js`, `site/` | in review, on top of #6 |

## Next
1. A real game night, then fix what annoyed people
2. Daily Doubles (`docs/DESIGN.md`)
3. Ideas: share a board with another maker, a screen-only view for a TV

## Gotchas
- Pages rebuild a part only when its data changed (`region` in `site/lib/dom.js`). Rebuilding always would swallow clicks.
- YouTube needs a `Referrer-Policy` that names the site, or it refuses to play.
- In WebKit, a "Refused to apply a stylesheet" warning comes from Playwright's screenshots, not from the site.

## Log (last ~10; older entries go to docs/archive/)
- 2026-12-27 [Nathan's Claude]: Rules slides, several boards, a final question, gimmicks, points by hand (#8), PowerPoint and Google Slides import (#9), light and dark, sound from links (#10).
- 2026-12-27 [Nathan's Claude]: Advanced slide editor behind a button, and up to 10 slides per question and per answer (#6).
- 2026-12-27 [Nathan's Claude]: Invite link for board makers (#3). `ALLOWED_EMAILS` is now only the admins, and uploads are 250 MB per person.
- 2026-12-27 [Matt's Claude]: First version: editor, live games, buzzers, teams, uploads, sign-in, image.
