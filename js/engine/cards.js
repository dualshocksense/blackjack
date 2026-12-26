export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const SUITS = ['♠', '♥', '♦', '♣'];
export const SUIT_NAMES = { '♠': 'пики', '♥': 'черви', '♦': 'бубны', '♣': 'трефы' };
export const SUIT_IS_RED = { '♠': false, '♥': true, '♦': true, '♣': false };
export const SUIT_COLOR = { '♠': 'black', '♥': 'red', '♦': 'red', '♣': 'black' };

export function rankValue(r) {
  if (r === 'A') return 1;
  if (r === 'J' || r === 'Q' || r === 'K' || r === '10') return 10;
  return Number(r);
}

export function isRed(card) {
  return !!SUIT_IS_RED[card.s];
}

export function createDeck(deckIndex = 0) {
  const out = [];
  const tag = 'd' + deckIndex;
  for (const s of SUITS) {
    for (const r of RANKS) {
      out.push({ id: tag + '-' + s + '-' + r, r, s });
    }
  }
  return out;
}

export function cardLabel(card) {
  return card.r + card.s;
}

export function isCard(card) {
  return !!card && typeof card.r === 'string' && typeof card.s === 'string' && RANKS.includes(card.r) && SUITS.includes(card.s);
}
