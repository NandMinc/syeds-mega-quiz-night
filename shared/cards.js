// Gimmicks: items and classes that a board's maker makes up. Used by the server and the pages.
//
// card = { id, name, text, kind: 'item'|'class', deal, uses, does: [{ type, n, always? }] }
// `uses` 0 means any number of times. An `always` effect works by itself for whoever holds the card; the others happen when it's
// used. A card that does nothing by itself is fine: the text says what it's for, and the host does the rest by hand.

export const CARD_LIMITS = { cards: 24, name: 40, text: 300, does: 4, uses: 20 };
export const KINDS = { item: 'Item', class: 'Class' };
export const DEALS = { all: 'Everyone gets one', random: 'One at random each', choose: 'Players choose one', host: 'The host hands it out' };
/** `target`: whoever uses it picks another player. `clue`: only works while a question is up. `always`: may work by itself. */
export const EFFECTS = {
  join: { name: 'Bring someone along', about: 'They win or lose the same points on this question', target: true, clue: true },
  win: { name: 'Multiply what you win', unit: '×', n: 2, least: 0, most: 10, step: 0.25, clue: true, always: true },
  lose: { name: 'Multiply what you lose', unit: '×', n: 0, least: 0, most: 10, step: 0.25, clue: true, always: true },
  again: { name: 'Buzz again', about: 'After a wrong answer, or when blocked', clue: true },
  block: { name: 'Block someone', about: 'They can’t buzz on this question', target: true, clue: true },
  points: { name: 'Get points', unit: 'points', n: 200, least: -10_000, most: 10_000, step: 50 },
  take: { name: 'Take points from someone', unit: 'points', n: 200, least: 0, most: 10_000, step: 50, target: true },
};
export const PRESETS = [
  { name: 'Bring a friend', text: 'Answer together with someone. You both win or lose the points.', kind: 'item', deal: 'all', uses: 1, does: [{ type: 'join' }] },
  { name: 'Double or nothing', text: 'This question counts double for you, right or wrong.', kind: 'item', deal: 'random', uses: 1, does: [{ type: 'win', n: 2 }, { type: 'lose', n: 2 }] },
  { name: 'Shield', text: 'A wrong answer on this question costs you nothing.', kind: 'item', deal: 'random', uses: 1, does: [{ type: 'lose', n: 0 }] },
  { name: 'Pickpocket', text: 'Take 200 points from someone.', kind: 'item', deal: 'random', uses: 1, does: [{ type: 'take', n: 200 }] },
  { name: 'Silence', text: 'Someone can’t buzz on this question.', kind: 'item', deal: 'random', uses: 1, does: [{ type: 'block' }] },
  { name: 'High roller', text: 'You win one and a half times the points, and lose double.', kind: 'class', deal: 'choose', uses: 0, does: [{ type: 'win', n: 1.5, always: true }, { type: 'lose', n: 2, always: true }] },
  { name: 'Second wind', text: 'Twice a game, buzz again after a wrong answer.', kind: 'class', deal: 'choose', uses: 2, does: [{ type: 'again' }] },
  { name: 'Something else', text: 'Say what it does. The host makes it happen.', kind: 'item', deal: 'host', uses: 1, does: [] },
];

const onUse = (card) => card.does.filter((x) => !x.always);
export const isUsable = (card) => onUse(card).length > 0 || card.does.length === 0;
export const needsTarget = (card) => onUse(card).some((x) => EFFECTS[x.type].target);
export const needsClue = (card) => onUse(card).some((x) => EFFECTS[x.type].clue);
export const effectWords = ({ type, n, always }) => { const { name, unit } = EFFECTS[type]; return `${name}${unit === '×' ? ` ×${n}` : unit ? ` (${n})` : ''}${always ? ', always' : ''}`; };

export function cleanCards(cards, { wrong, text }) {
  if (cards === undefined) return [];
  if (!Array.isArray(cards) || cards.length > CARD_LIMITS.cards) throw wrong(`A board has at most ${CARD_LIMITS.cards} gimmicks.`);
  const ids = new Set();
  return cards.map((card) => {
    if (card === null || typeof card !== 'object' || typeof card.id !== 'string' || !/^[\w-]{1,16}$/.test(card.id) || ids.has(card.id)) throw wrong('A gimmick is broken.');
    ids.add(card.id);
    if (!Object.hasOwn(KINDS, card.kind) || !Object.hasOwn(DEALS, card.deal) || !Number.isInteger(card.uses) || card.uses < 0 || card.uses > CARD_LIMITS.uses) throw wrong('A gimmick is broken.');
    if (!Array.isArray(card.does) || card.does.length > CARD_LIMITS.does) throw wrong(`A gimmick has at most ${CARD_LIMITS.does} effects.`);
    return {
      id: card.id, name: text(card.name, CARD_LIMITS.name, 'A gimmick’s name').trim() || 'Gimmick', text: text(card.text, CARD_LIMITS.text, 'A gimmick’s text'), kind: card.kind, deal: card.deal, uses: card.uses,
      does: card.does.map((x) => {
        if (!Object.hasOwn(EFFECTS, x?.type ?? '')) throw wrong('A gimmick does something unknown.');
        const { unit, least, most, always } = EFFECTS[x.type];
        if (unit && !(Number.isFinite(x.n) && x.n >= least && x.n <= most)) throw wrong(`“${EFFECTS[x.type].name}” goes from ${least} to ${most}.`);
        return { type: x.type, ...(unit ? { n: Math.round(x.n * 100) / 100 } : {}), ...(always && x.always === true ? { always: true } : {}) };
      }),
    };
  });
}
