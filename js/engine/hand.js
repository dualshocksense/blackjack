import { rankValue } from './cards.js';

/**
 * Стоимость руки. Тузы считаются как 11, пока не перебор, иначе как 1.
 * isBlackjack — ровно две карты и 21 (натуральный блэкджек).
 */
export function handValue(cards) {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    if (c.r === 'A') {
      aces++;
      total += 11;
    } else {
      total += rankValue(c.r);
    }
  }
  let soft = aces > 0;
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  if (aces === 0) soft = false;
  return {
    value: total,
    soft: soft && total <= 21,
    isBust: total > 21,
    isBlackjack: cards.length === 2 && total === 21,
  };
}

/** Пара по достоинству (10/J/Q/K — одна «десятка»). */
export function isPairByValue(cards) {
  if (cards.length !== 2) return false;
  return rankValue(cards[0].r) === rankValue(cards[1].r);
}

/** Dилер стоит на всех 17, включая мягкие (S17). */
export function dealerShouldHit(cards) {
  return handValue(cards).value < 17;
}
