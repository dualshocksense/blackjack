import { handValue } from './hand.js';
import { evalPerfectPairs, eval21plus3 } from './rules.js';

/**
 * Итог руки против дилера.
 * hand: { cards, bet (итоговая ставка на руку, уже с учётом удвоения), doubled, fromSplit, surrendered, evenMoney }
 * Возвращает { outcome, profit, returned }.
 *   profit   — чистое изменение капитала (ставка уже списана при размещении);
 *   returned — сколько фишек возвращается в банк игрока (bet + profit).
 */
export function settleHand(hand, dealerCards, { dealerBJ = false } = {}) {
  const bet = hand.bet;
  const pv = handValue(hand.cards);
  const playerBJ = !hand.fromSplit && pv.isBlackjack && !hand.doubled;

  if (hand.evenMoney) {
    // «Равные деньги»: 1:1 независимо от того, блэкджек ли у дилера.
    return { outcome: 'win', profit: bet, returned: bet * 2, label: 'Равные деньги' };
  }
  if (hand.surrendered) {
    if (bet % 2 !== 0) throw new Error('Ставка для сдачи должна быть чётной');
    const profit = -bet / 2;
    return { outcome: 'surrender', profit, returned: bet / 2, label: 'Сдача' };
  }

  if (playerBJ && dealerBJ) {
    return { outcome: 'push', profit: 0, returned: bet, label: 'Ничья (блэкджек у обоих)' };
  }
  if (playerBJ) {
    const profit = Math.floor((bet * 3) / 2);
    return { outcome: 'blackjack', profit, returned: bet + profit, label: 'Блэкджек' };
  }
  if (dealerBJ) {
    return { outcome: 'lose', profit: -bet, returned: 0, label: 'Блэкджек дилера' };
  }
  if (pv.isBust) {
    return { outcome: 'lose', profit: -bet, returned: 0, label: 'Перебор' };
  }
  const dv = handValue(dealerCards);
  if (dv.isBust) {
    return { outcome: 'win', profit: bet, returned: bet * 2, label: 'Перебор дилера' };
  }
  if (pv.value > dv.value) {
    return { outcome: 'win', profit: bet, returned: bet * 2, label: 'Победа' };
  }
  if (pv.value < dv.value) {
    return { outcome: 'lose', profit: -bet, returned: 0, label: 'Поражение' };
  }
  return { outcome: 'push', profit: 0, returned: bet, label: 'Ничья' };
}

/**
 * Побочные ставки. pr: { initialCards, sideBets:{pp,p3} }, dealerUpcard.
 * Возвращает { pp, p3 } или null для отсутствующих ставок.
 */
export function settleSideBets(pr, dealerUpcard) {
  const out = { pp: null, p3: null };
  const cards = pr.initialCards || (pr.hands && pr.hands[0] ? pr.hands[0].cards : []);
  const sb = pr.sideBets || { pp: 0, p3: 0 };
  if (sb.pp > 0) {
    const r = evalPerfectPairs(cards[0], cards[1]);
    const profit = sb.pp * r.mult;
    out.pp = { ...r, stake: sb.pp, profit, returned: sb.pp + profit };
  }
  if (sb.p3 > 0) {
    const r = eval21plus3(cards[0], cards[1], dealerUpcard);
    const profit = sb.p3 * r.mult;
    out.p3 = { ...r, stake: sb.p3, profit, returned: sb.p3 + profit };
  }
  return out;
}

/** Страховка: ставка insurance (половина основной). Платит 2:1 при блэкджеке дилера. */
export function settleInsurance(insurance, dealerBJ) {
  if (!insurance) return { stake: 0, profit: 0, returned: 0 };
  if (dealerBJ) return { stake: insurance, profit: insurance * 2, returned: insurance * 3 };
  return { stake: insurance, profit: -insurance, returned: 0 };
}
