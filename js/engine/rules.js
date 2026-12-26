import { rankValue, SUIT_IS_RED } from './cards.js';
import { handValue, isPairByValue } from './hand.js';

/* ---------- Perfect Pairs ---------- */
export function evalPerfectPairs(c1, c2) {
  if (!c1 || !c2) return { key: 'none', name: 'Не пара', mult: 0 };
  if (c1.r === c2.r) {
    if (c1.s === c2.s) return { key: 'perfect', name: 'Идеальная пара', mult: 25 };
    if (SUIT_IS_RED[c1.s] === SUIT_IS_RED[c2.s]) return { key: 'color', name: 'Пара одного цвета', mult: 12 };
    return { key: 'mixed', name: 'Пара разных цветов', mult: 6 };
  }
  return { key: 'none', name: 'Не пара', mult: 0 };
}

/* ---------- 21+3 ---------- */
// Стрит из трёх карт: A-2-3 и Q-K-A (без «через туза» K-A-2).
export function rankOrder(r) {
  if (r === 'A') return 1;
  if (r === 'J') return 11;
  if (r === 'Q') return 12;
  if (r === 'K') return 13;
  return Number(r);
}
export function isStraight3(r1, r2, r3) {
  const vals = [rankOrder(r1), rankOrder(r2), rankOrder(r3)].sort((a, b) => a - b);
  // A-2-3
  if (vals[0] === 1 && vals[1] === 2 && vals[2] === 3) return true;
  // Q-K-A: туз как 14
  if (vals[0] === 1 && vals[1] === 12 && vals[2] === 13) return true;
  return vals[1] === vals[0] + 1 && vals[2] === vals[1] + 1;
}

export function eval21plus3(c1, c2, c3) {
  if (!c1 || !c2 || !c3) return { key: 'none', name: 'Нет комбинации', mult: 0 };
  const cards = [c1, c2, c3];
  const sameRank = c1.r === c2.r && c2.r === c3.r;
  const sameSuit = c1.s === c2.s && c2.s === c3.s;
  const straight = isStraight3(c1.r, c2.r, c3.r);
  if (sameRank && sameSuit) return { key: 'suitedTrips', name: 'Трипс в масть', mult: 100 };
  if (sameSuit && straight) return { key: 'straightFlush', name: 'Стрит-флеш', mult: 40 };
  if (sameRank) return { key: 'trips', name: 'Тройка', mult: 30 };
  if (straight) return { key: 'straight', name: 'Стрит', mult: 10 };
  if (sameSuit) return { key: 'flush', name: 'Флеш', mult: 5 };
  return { key: 'none', name: 'Нет комбинации', mult: 0 };
}

/* ---------- Доступность действий ---------- */
// hand — объект руки раунда: { cards, doubled, fromSplit, splitAces, finished, stood, surrendered, bust, evenMoney }
export function canHit(hand) {
  return !!hand && !hand.finished && !hand.stood && !hand.surrendered && !hand.bust && !hand.splitAces;
}
export function canStand(hand) {
  return !!hand && !hand.finished && !hand.stood && !hand.surrendered && !hand.bust && !hand.splitAces;
}
export function canDouble(hand) {
  return !!hand && hand.cards.length === 2 && !hand.finished && !hand.doubled && !hand.splitAces && !hand.surrendered;
}
export function canSplit(pr, hand, handsCount) {
  if (!hand || hand.cards.length !== 2 || hand.finished || hand.surrendered) return false;
  if (handsCount >= 4) return false;
  return isPairByValue(hand.cards);
}
export function canSurrender(hand) {
  if (!hand) return false;
  return !hand.finished && !hand.fromSplit && hand.cards.length === 2 && !hand.doubled && !hand.surrendered;
}

export function handIs21(cards) {
  return handValue(cards).value === 21;
}
