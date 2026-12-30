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
- Undo in the board editor (`site/lib/history.js`) keeps the whole board as text per step, so a new kind of change needs nothing, as long as it ends in `changed()` or `update()`. After an undo `board` is a new object: don't hold on to parts of it. Typing, or all that's done in one open question, is one step. Text boxes and the advanced editor have their own undo.
- Uploads stay a day after the last board stopped using them (`tidy` in `server/media.js`), or undo would bring back broken pictures.
- Dragging a square onto another swaps the questions (`site/lib/swap.js`). Points stay with the squares. A slide's title that says the old value gets the new one: only the top line, only where a value goes in a title, and in an answer only if it names the category or is the question's title too. Other numbers can be the question or answer itself.
- Simple layouts are in `LAYOUTS` (`shared/board.js`). `image` has a small caption; `split` (beside) and `stack` (above) keep the text big.
- The simple editor is the default. **Advanced** opens the other one (`site/pages/advanced.js`), for slides that need more. It only
  changes slides that were really edited there, so looking around leaves a simple slide simple.
- An advanced slide has `layout: 'free'` and a list of things on a sheet of 1280 x 720 (`shared/free.js` has the whole shape).
  Its text is lines of runs, never HTML, and the server checks every field.
- Its toolbar has two rows that stay put: adding and arranging, then looks, greyed out when they don't apply. A line can have its own
  `align`. Without one it goes by its box, or to the left if it's a bullet (`usualAlign`).
- A question or answer can have several slides: `clue.question` and `clue.answer` are the first, `clue.more` has the rest.
  Always go through `slidesOf` and `setSlides`.
- In a game, `clue.n` is the slide that's up and `clue.step` the last part that came in. The host goes `next` and `back`, except
  while someone answers. Buzzers don't depend on the slides: the host opens them at any moment.
- All sound and video on an advanced slide shares one clock. Something that comes in at a later click starts at `media.from[step]` on it.

## A game from start to end
- `board.cover` (title page), `board.intro` (rules), then `board.rounds` in order, then `board.final`. Only the first board is needed.
  Points are what they say: a second board starts out with double points in the editor, and nothing is multiplied in the game.
- Everything that's up is `game.clue`: `kind` is `'cover'`, `'intro'` or `'final'`, and there's none for a question of the board.
  `clue.asks` says it's played like a question (buzzers or sending in), on the board or in the final. Check that, not `kind`.
- The final is a list of steps (slides, wager, question) that the host goes through with `onward`. `game.final.part` is the step it's at,
  also when the host goes back to the board halfway. `stepsToPlay` leaves out empty steps, so `part` counts in that list.
- A question in the final is worth points (`clue.value`) or everyone's own wager (`clue.value` is null): `stake()` knows. `pays` is what
  each place gets, in percent. A wager lasts until the next wager step, and is lost when wrong even if wrong answers cost nothing.
- The host can overrule the final while it runs: `wagerRules` (changes the step in the game's own copy of the board), `setWager` (any amount, also
  after the question is up or marked), `barWager` and `setWorth`. Limits only hold for players.
- With `reply` `'write'` or `'order'` a final question goes `loading`, `writing`, `locked`, `answer`: answers come in as they're made.
  `view()` shows each, and each wager, only to its owner (or team) and the host until it's marked. Marking again replaces the earlier mark.
- Finals used to be one wager and one question. `readFinal` reads those, and `upgrade` does it for games that were running.

## Clicks on a slide
- A thing has `step` (comes in), `until` (goes) and, for clips, `play` (starts). A line of text can have its own `step`.
  Things or lines with the same step come in together: that's all a group is, so nothing else is saved for it.
  `stepsOf` and `atStep` in `shared/free.js` work out what's seen when.
- Players get lines still to come as filler of the same length, so the layout doesn't jump and nothing is given away.

## Clicking after a buzz
- `clue.reply` `'choice'` and `'spot'` still use the buzzers, so in the game they're `clue.after`, not `clue.reply`.
- Choice: one of `clue.items`. With one ticked `right`, the pick is judged at once. Without, the host does it. Players get the options
  once everything on the slides is in or the buzzers open, and hear which is right with the answer. A picture that's also on the slide can be clicked there.
- Spot: `clue.spots`, from 0 to 1 across the slide, so it's the same place on every screen. The host judges.
- `undo` takes the last right or wrong back while nobody has buzzed since. After that the host judges that pick.
- Options stay asleep for a moment after the buzz: the finger that buzzed is still over them.

## Everyone at once, numbers, Daily Doubles and the countdown
- `clue.reply` `'pick'`: everyone picks an option. Showing the answer marks them. A wrong pick costs nothing, unless there's a wager on it. If no option is ticked right, the host says which it is.
- `'near'` and `'under'` (closest without going over): `clue.target` is the number, only sent to the host until the answer. On the board only the closest score, and ties all win. In the final the places pay as usual. If everyone goes over nobody wins, and the host can still give points by hand.
- `clue.double`: whoever's turn it is wagers (stage `'wager'`, with `clue.daily`), then answers alone. The wager is lost on a wrong answer whatever the penalty setting. The board never says where one is, not even to the host.
- `clue.time`: seconds, starting when players can answer. It waits while someone who buzzed answers. At zero the server closes, `TIMING.late` after, so what was sent at the last moment counts. Pages send what's written but not sent by themselves.

## Before and after a game
- The host sees what the next click brings (`coming` in the view). Players never get it.
- `category.file`: a picture shown with the category's name, or instead of it when the name is empty.
- `category.color`: 0 to 7, or `#rrggbb`. Without it, a category's place decides.
- "See it as a player" (`site/lib/preview.js`) runs in the page, with no game behind it.
- "Preview board" (`site/pages/practice.js`) is a real game with `trial`: host and player pages in two frames, which is why the site may frame itself. One per person, never listed, saved or in the results, and dropped a minute after nobody has it open. Its player (`?test`) joins by itself and starts silent, so sound plays once.
- Copied questions keep the points of the square they go in. Lists and other boards only fill empty squares.
- `game.log` keeps every change of score with its question. `results()` makes the table, saved per board when a game finishes or ends, once per game. Deleting the board deletes them.

## Sending in an answer
- `clue.reply` (`'text'` or `'image'`) makes a question one where everyone sends something in instead of buzzing. The host can also
  switch it during the game, until someone has answered. The stage is then `sending` where it would be `open`.
- `clue.sent` keeps them in order of arrival. `view()` shows each only to its sender (or team) and the host until it's marked or the
  answer is out. Sending again replaces an unmarked one, with the new time. After a mark without points they can try again.
- `clue.reply` `'order'` asks to put `clue.items` in order; the board keeps them in the right order. `clue.mixed` is the shuffle for
  this game, and things are numbered by their place in it, so what players get says nothing. They get the list when they can start: once
  the host opens it, or in the final (`final.reply`) once its last slide is up. `compareOrder` says how close an order is.
- `judged` means there's no right order: nobody gets `right`, and the host picks who did best (`markPlaces`). That works for everything
  sent in, text and pictures too. Places give the same as closeness does (`giveOut`).
- The importer and the editor find things to sort on the slides (`itemsFrom` in `deck.js`): pictures with their captions, in the order of
  the same pictures on the answer's slide.
- Players have no account: `POST /api/games/CODE/picture` goes by the player's key, only while their picture is asked for. It takes
  pictures up to 5 MB, 12 per question and 60 MB per game, and they count for the host's space. They go a day after the game.
- Pages redraw a picture before sending it, so a photo's hidden details (such as where it was taken) stay behind.
- A player's own picture goes the same way (`POST /api/games/CODE/face`), at any moment: up to 2 MB, 15 per player and 60 MB per game. Pages make it
  256 pixels square; a GIF stays as it is, so it moves. It's only `player.face` in that game, so it's gone with the game. The host can take it off in the lobby.
- A question without an answer slide stays up when the host shows the answer.

## Gimmicks
- They change every game, so a card is mostly words, plus effects from a short list (`shared/cards.js`). A card without effects only
  tells everyone it was used; the host does the rest with points by hand, `call`, dice and handing out cards.
- `game.hands` is who holds what. `clue.boosts` and `clue.blocked` are what's in force on this question.

## Importing slides
- All in the browser (`site/lib/pptx.js`); the server only stores the media, and passes a Google Slides file through.
- `deck.js`: a slide with 5 or more links to others is a board. A question runs from the slide its square links to, along
  its buttons (or else slide by slide), up to the first that only links back; the last of those is the answer. A square on its own in the
  last row is the final, and so is a “Final” button under the squares. Buttons that only change slides are dropped. Without a board, slides are
  taken in turn. The report at the end says what was guessed, left out or didn't come along.
- Not taken over: charts, diagrams, movement, transitions, freely drawn shapes (they become rectangles). Fonts become the nearest of ours.

## Links
- YouTube plays in its own frame. In a sound's place it has `sound: true` and its picture is never shown, also
  not when the browser wants a tap first: that goes through the unseen player.
- Any other link is fetched once by the server and kept as an upload. It only connects to public addresses, checked when connecting
  and at every redirect (`server/link.js`).

## Decisions
- 2026-12-27: Gimmicks are free text plus a few effects, not a rule language. Why: they're different every game, and the host is a person.
- 2026-12-27: Importing happens in the browser. Why: slide files are big and untrusted, and the server shouldn't unpack them.
- 2026-12-27: Slides look the same in light and dark. Why: their colours were chosen by whoever made them.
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
- `board.rounds` is a list and each round has a `type`. `grid` is the only one so far.
- A Daily Double is a mark on a clue plus a step between `pick` and `show`.

## Limits
- YouTube shows a video's title for a moment. Upload the file if that's a spoiler.
- Someone who knows their way around browser tools can see a clue's picture or video a moment early, while it loads. That includes the pictures on the question's later slides.
- One browser is one player.

## Sizes
- `style.css` has one set for every page: `--round-s`, `--round`, `--round-l`, `--lift` (how thick a key is), `--tiny`, `--small`, and colours
  with their edges. Use those. Slides and the board are sized by their own width instead.
