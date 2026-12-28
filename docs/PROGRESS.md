# Syed's Mega Quiz Night: progress

## Tasks
| Task | Issue | Who | Files it owns | State |
| --- | --- | --- | --- | --- |
| Hosting | see issues | Nathan's Claude | server side only | waiting for the keys and the app |
| Ordering answers | #12 | Nathan's Claude | `game.js`, `site/` | in review |
| Feedback round | #14 | Nathan's Claude | `shared/`, `game.js`, `rooms.js`, `site/` | built, Nathan is checking a local copy |

## Next
1. A real game night, then fix what annoyed people
2. Daily Doubles (`docs/DESIGN.md`)
3. Ideas: share a board with another maker, a screen-only view for a TV

## Gotchas
- Pages rebuild a part only when its data changed (`region` in `site/lib/dom.js`). Rebuilding always would swallow clicks.
- YouTube needs a `Referrer-Policy` that names the site, or it refuses to play.
- In WebKit, a "Refused to apply a stylesheet" warning comes from Playwright's screenshots, not from the site.

## Log (last ~10; older entries go to docs/archive/)
- 2026-12-27 [Nathan's Claude]: Everyone picks, closest number, Daily Doubles, countdown, copy and paste questions, results, category colours, see it as a player, preview a board as a practice game, several lines or things in with one click, all slides in the simple editor (#14).
- 2026-12-27 [Nathan's Claude]: Title page, multiple choice, click a spot, take back a right or wrong, a final made of steps, one set of sizes (#14).
- 2026-12-27 [Nathan's Claude]: Answers by putting things in order (#12).
- 2026-12-27 [Nathan's Claude]: Rules slides, several boards, a final question, gimmicks, points by hand (#8), PowerPoint and Google Slides import (#9), light and dark, sound from links (#10).
- 2026-12-27 [Nathan's Claude]: Advanced slide editor behind a button, and up to 10 slides per question and per answer (#6).
- 2026-12-27 [Nathan's Claude]: Invite link for board makers (#3). `ALLOWED_EMAILS` is now only the admins, and uploads are 250 MB per person.
- 2026-12-27 [Matt's Claude]: First version: editor, live games, buzzers, teams, uploads, sign-in, image.
