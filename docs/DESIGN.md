# Syed's Mega Quiz Night: design

## Goal
Friends make Jeopardy-style boards and play them together from different places, with questions appearing together and fair buzzers.

## How a buzz is decided
1. Each page works out the server's clock from quick round trips (`site/lib/live.js`), and says at what moment its button went down.
2. The server measures each page's delay itself. It cuts a claimed moment to what that delay allows, so nobody can claim to have
   pressed long ago, and never accepts one in the future.
3. The first press to arrive starts a short wait (40 to 300 ms, by the slowest player's delay). Then the earliest press wins.
4. Pressing before the buzzers open locks yours for half a second.

## How things stay together
- A picked clue is `loading` first: pages get its picture, sound or video (not its words) and say when they have it. When all have,
  or after 6 s, the server sets a moment 200 ms ahead, and every page uncovers it then.
- Sound and video are "at this moment, at this position". Pages check themselves every second and jump if they're off.
- A buzz pauses them for everyone. A wrong answer plays on.

## Two editors
- The simple editor is the default. **Advanced** opens the other one (`site/pages/advanced.js`), for slides that need more. It only
  changes slides that were really edited there, so looking around leaves a simple slide simple.
- An advanced slide has `layout: 'free'` and a list of things on a sheet of 1280 x 720 (`shared/free.js` has the whole shape).
  Its text is lines of runs, never HTML, and the server checks every field.
- A question or answer can have several slides: `clue.question` and `clue.answer` are the first, `clue.more` has the rest.
  Always go through `slidesOf` and `setSlides`.
- In a game, `clue.n` is the slide that's up and `clue.step` the last part that came in. The host goes `next` and `back`, except
  while someone answers. Buzzers don't depend on the slides: the host opens them at any moment.
- All sound and video on an advanced slide shares one clock. Something that comes in at a later click starts at `media.from[step]` on it.

## Decisions
- 2026-12-27: The simple editor stays the default, with the advanced one behind a button. Why: most questions are a line of text, and a full slide editor would be in the way.
- 2026-12-27: Board makers sign in with Google, from a list. Players need only a code. Why: uploads and private answers need an owner; friends shouldn't need an account to play.
- 2026-12-27: WebSockets and plain JS, one package. Why: low delay, and nothing to build or keep up to date.
- 2026-12-27: Running games are saved, and pages reconnect by themselves. Why: an update of the site shouldn't end a game.
- 2026-12-27: A game plays a copy of the board. Why: editing during a game can't break it.
- 2026-12-27: YouTube is driven by messages to its frame, without its script. Why: no outside code runs on the site.
- 2026-12-27: Uploads have unguessable names and are open to anyone who has one. Why: players have no account.
- 2026-12-27: Board makers join with an invite link, then Google sign-in. `ALLOWED_EMAILS` is only the admins. Why: dozens of people, and nobody should collect their emails.
- 2026-12-27: Someone removed is remembered, and at most 100 people can join. Why: the link alone mustn't undo a removal, or fill the disk if it gets around.

## Room for special events
- `board.rounds` is a list and each round has a `type`. Only one `grid` round is allowed for now (`cleanBoard`). A final round is a
  new type there, with its own phase in `game.js` next to `board` and `clue`, and its own editor part.
- A Daily Double is a mark on a clue plus a step between `pick` and `show`.

## Limits
- YouTube shows a video's title for a moment. Upload the file if that's a spoiler.
- Someone who knows their way around browser tools can see a clue's picture or video a moment early, while it loads. That includes the pictures on the question's later slides.
- One browser is one player.
