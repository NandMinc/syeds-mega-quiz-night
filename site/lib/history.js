// Undo and redo for the board editor: the whole board as text, before and after each change.

const MOST_STEPS = 100;
const MOST_SIZE = 40e6; // characters in all. A big imported board can be a million
const PAUSE = 1000; // ms without typing after which more typing is a new step

/** `start` is the board as text, and `place` what's open. */
export function makeHistory(start, place) {
  let [now, at] = [start, place];
  let [undos, redos] = [[], []]; // { text, from, to }: the board on the other side of a change, and what was open before and after it
  let [group, last] = [null, 0];
  function trim() {
    let size = 0;
    let keep = 0;
    while (keep < Math.min(undos.length, MOST_STEPS) && (size += undos.at(-1 - keep).text.length) <= MOST_SIZE) keep++;
    undos = keep ? undos.slice(-keep) : [];
  }
  function travel(from, to, back) {
    const step = from.pop();
    if (!step) return null;
    to.push({ ...step, text: now });
    [now, at, group] = [step.text, back ? step.from : step.to, null];
    return { text: now, place: at };
  }
  return {
    /** What's open now, without a change to the board. */
    open(place) { at = place; },
    /**
     * After a change. Changes with the same `key` in a row are one step: always if it `stays` (a dialog), or while typing
     * goes on. Returns whether anything is different.
     */
    note(text, place, { key = null, stays = false, time = Date.now() } = {}) {
      if (text === now) return false;
      const same = key !== null && group === key && undos.length && (stays || time - last < PAUSE);
      if (same) {
        undos.at(-1).to = place;
        // Back to how it was before the step
        if (undos.at(-1).text === text) { undos.pop(); group = null; } else group = key;
      } else {
        undos.push({ text: now, from: at, to: place });
        group = key;
      }
      [now, at, last, redos] = [text, place, time, []];
      trim();
      return true;
    },
    undo: () => travel(undos, redos, true),
    redo: () => travel(redos, undos, false),
    get canUndo() { return undos.length > 0; },
    get canRedo() { return redos.length > 0; },
  };
}
