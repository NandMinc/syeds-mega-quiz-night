# Syed's Mega Quiz Night: progress

## Tasks
| Task | Issue | Who | Files it owns | State |
| --- | --- | --- | --- | --- |
| First version | - | Matt's Claude | everything | in review |
| Hosting | see issues | Nathan's Claude | server side only | waiting for the keys and the app |
| Invite link for board makers | #3 | Nathan's Claude | sign-in, `people.js` | in review |

## Next
1. A real game night, then fix what annoyed people
2. Special events: final round, Daily Doubles (`docs/DESIGN.md`)
3. Ideas: share a board with another maker, more than one board in a game, a screen-only view for a TV, animations

## Gotchas
- Pages rebuild a part only when its data changed (`region` in `site/lib/dom.js`). Rebuilding always would swallow clicks.
- YouTube needs a `Referrer-Policy` that names the site, or it refuses to play.
- In WebKit, a "Refused to apply a stylesheet" warning comes from Playwright's screenshots, not from the site.

## Log (last ~10; older entries go to docs/archive/)
- 2026-12-27 [Nathan's Claude]: Invite link for board makers (#3). `ALLOWED_EMAILS` is now only the admins, and uploads are 250 MB per person.
- 2026-12-27 [Matt's Claude]: First version: editor, live games, buzzers, teams, uploads, sign-in, image.
