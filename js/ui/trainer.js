// Тренажёр: базовая стратегия для правил клуба, счёт Hi-Lo по видимым картам
// и текст подсказки для дока.

import { handValue } from '../engine/hand.js';
import { rankValue } from '../engine/cards.js';

const ACTION_TEXT = { hit: 'Взять', stand: 'Хватить', double: 'Удвоить', split: 'Разделить', surrender: 'Сдаться' };

function fallbackFromDouble(cards) {
  const v = handValue(cards);
  if (v.soft) return v.value >= 19 ? 'stand' : 'hit';
  return v.value >= 18 ? 'stand' : 'hit';
}

/**
 * Базовая стратегия для правил клуба: 6 колод, S17, DAS, поздняя сдача, сплит до 4 рук.
 * @param {Array} cards — карты руки
 * @param {number} up — открытая карта дилера: 2..10, туз = 11
 * @param {{canDouble?:boolean, canSplit?:boolean, canSurrender?:boolean}} opts
 * @returns {'hit'|'stand'|'double'|'split'|'surrender'}
 */
export function basicStrategy(cards, up, opts = {}) {
  const canDouble = !!opts.canDouble;
  const canSplit = !!opts.canSplit;
  const canSurrender = !!opts.canSurrender;
  const twoCards = cards.length === 2;
  const v = handValue(cards);
  const upIdx = up >= 11 ? 10 : up - 2; // 0..9 → 2..10,A
  const isPair = twoCards && Math.min(10, rankValue(cards[0].r)) === Math.min(10, rankValue(cards[1].r));
  const dbl = (fallback) => (canDouble && twoCards ? 'double' : fallback);

  // пары
  if (isPair && canSplit) {
    const rv = Math.min(10, rankValue(cards[0].r));
    if (rv === 1 || rv === 8) return 'split';
    if (rv === 10) return 'stand';
    if (rv === 9) {
      if (up === 7 || up === 10 || up === 11) return 'stand';
      return 'split';
    }
    if (rv === 7) return upIdx <= 5 ? 'split' : 'hit';
    if (rv === 6) return upIdx <= 4 ? 'split' : 'hit';
    if (rv === 5) return upIdx <= 7 ? dbl('hit') : 'hit'; // пятёрки не делим: играем как 10
    if (rv === 4) return (up === 5 || up === 6) ? 'split' : 'hit';
    if (rv === 3 || rv === 2) return upIdx <= 5 ? 'split' : 'hit';
  }

  // поздняя сдача: только первые две карты, жёсткие 15 против 10 и 16 против 9, 10, туза
  if (canSurrender && twoCards && !v.soft) {
    if (v.value === 16 && (up === 9 || up === 10 || up === 11)) return 'surrender';
    if (v.value === 15 && up === 10) return 'surrender';
  }

  // мягкие суммы
  if (v.soft) {
    const val = v.value;
    if (val >= 20) return 'stand';
    if (val === 19) return 'stand';
    if (val === 18) {
      if (upIdx <= 4) return dbl('stand');
      if (upIdx <= 7) return 'stand';
      return 'hit';
    }
    if (val === 17) return (upIdx >= 1 && upIdx <= 4) ? dbl('hit') : 'hit';
    if (val === 16 || val === 15) return (upIdx >= 2 && upIdx <= 4) ? dbl('hit') : 'hit';
    if (val === 14 || val === 13) return (upIdx >= 3 && upIdx <= 4) ? dbl('hit') : 'hit';
    return 'hit';
  }

  // жёсткие суммы
  const total = v.value;
  if (total >= 17) return 'stand';
  if (total === 16 || total === 15 || total === 13 || total === 12) {
    return upIdx <= 4 ? 'stand' : 'hit';
  }
  if (total === 14) return upIdx <= 4 ? 'stand' : 'hit';
  if (total === 11) return dbl('hit');
  if (total === 10) return (upIdx <= 7) ? dbl('hit') : 'hit';
  if (total === 9) return (upIdx >= 1 && upIdx <= 4) ? dbl('hit') : 'hit';
  return 'hit';
}

/** Подсказка тренажёра для активной руки; текст или null. */
export function trainerAdvice(app) {
  const snap = app.snapshot;
  if (!snap || snap.phase !== 'turns' || !snap.round) return null;
  const round = snap.round;
  if (round.activeId !== app.myId) return null;
  const pr = round.players[app.myId];
  if (!pr) return null;
  const hand = pr.hands[pr.handIndex];
  if (!hand) return null;
  const pv = app.privateView || {};
  const cards = hand.cards.filter((c) => c && !c.hidden);
  if (pv.peek && pv.peek.hand === pr.handIndex) return { peek: true };
  const up = round.dealer && round.dealer.upValue;
  if (!up || cards.length < 2) return null;
  const legal = pv.legal || [];
  const action = basicStrategy(cards, up, {
    canDouble: legal.includes('double'),
    canSplit: legal.includes('split'),
    canSurrender: legal.includes('surrender'),
  });
  return { action, text: ACTION_TEXT[action], total: handValue(cards).value };
}

/* ======================= Hi-Lo ======================= */

export function hiLoValue(rank) {
  const rv = rankValue(rank);
  if (rv >= 2 && rv <= 6) return 1;
  if (rv >= 10 || rv === 1) return -1;
  return 0;
}

/** Пересчитать счёт по видимым картам текущего раунда (новые карты учитываются один раз). */
export function updateCount(app) {
  const snap = app.snapshot;
  if (!snap) return { running: 0, trueCount: 0, decksLeft: 6 };
  const si = snap.shoeInfo || {};
  const shoeKey = si.shuffleNo || 1;
  if (!app.count || app.count.shoeKey !== shoeKey) {
    app.count = { shoeKey, seen: new Set(), running: 0 };
  }
  const c = app.count;
  const add = (card) => {
    if (!card || card.hidden || !card.r || !card.s) return;
    const key = card.id || (card.r + card.s);
    if (c.seen.has(key)) return;
    c.seen.add(key);
    c.running += hiLoValue(card.r);
  };
  const round = snap.round;
  if (round) {
    for (const card of round.dealer.cards) add(card);
    for (const pr of Object.values(round.players)) {
      for (const h of pr.hands) for (const card of h.cards) add(card);
    }
    const pv = app.privateView;
    if (pv && pv.peek && pv.peek.card) add(pv.peek.card);
  }
  const remaining = Math.max(0, (si.total || 312) - (si.played || 0));
  const decksLeft = Math.max(0.5, remaining / 52);
  const trueCount = c.running / decksLeft;
  return { running: c.running, trueCount, decksLeft, seen: c.seen.size };
}

/** Текст тренажёра для дока (HTML). */
export function trainerHtml(app) {
  const advice = trainerAdvice(app);
  const count = updateCount(app);
  const tc = (count.trueCount >= 0 ? '+' : '−') + Math.abs(count.trueCount).toFixed(1).replace('.', ',');
  const rc = (count.running >= 0 ? '+' : '−') + Math.abs(count.running);
  let left = '';
  if (advice && advice.peek) left = 'Карта после удвоения: <b>откройте её</b> и решите по сумме.';
  else if (advice) left = `Совет: <b>${advice.text}</b> <span class="trainer-note">(${advice.total})</span>`;
  else if (app.snapshot && app.snapshot.phase === 'betting') left = 'Счёт пересчитывается по видимым картам.';
  return `${left ? `<span>${left}</span>` : ''}<span>Hi-Lo: <b>${rc}</b> · истинный <b>${tc}</b></span>`;
}
