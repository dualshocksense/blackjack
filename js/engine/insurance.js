// Страховка: ответ игрока и переход к ходам или раскрытию блэкджека дилера.
import { handValue } from './hand.js';
import { emit } from './state.js';
import { fail } from './errors.js';
import { beginTurns } from './turns.js';
import { revealAndSettle } from './settle.js';

export function answerInsurance(state, id, take, ctx, events) {
  const r = state.round;
  if (!r || state.phase !== 'insurance') fail('Сейчас страховка не предлагается', 'E_PHASE');
  if (!r.players[id]) fail('Вы не участвуете в этой раздаче', 'E_NOT_PARTICIPANT');
  if (r.insuranceDone[id]) fail('Вы уже ответили на страховку', 'E_DONE');
  const p = state.players[id];
  const pr = r.players[id];
  const hand0 = pr.hands[0];
  const isBJ = !hand0.fromSplit && handValue(hand0.cards).isBlackjack;
  if (take) {
    if (isBJ) {
      hand0.evenMoney = true;
      emit(events, { type: 'evenMoney', playerId: id, amount: hand0.bet });
    } else {
      const ins = Math.floor(hand0.bet / 2);
      if (hand0.bet % 2 !== 0) fail('Страховка недоступна для нечётной ставки', 'E_INSURANCE');
      if (p.bankroll < ins) fail(`Не хватает ${ins - p.bankroll} фишек на страховку`, 'E_FUNDS');
      p.bankroll -= ins;
      pr.insurance = ins;
      emit(events, { type: 'insurance', playerId: id, amount: ins });
    }
  }
  r.insuranceDone[id] = true;
  if (r.insuranceOrder.every((x) => r.insuranceDone[x])) resolveInsurance(state, ctx, events);
}

export function resolveInsurance(state, ctx, events) {
  const r = state.round;
  for (const id of r.insuranceOrder) r.insuranceDone[id] = true;
  if (handValue(r.dealer.cards).isBlackjack) {
    emit(events, { type: 'say', key: 'dealer_blackjack' });
    revealAndSettle(state, ctx, events);
  } else {
    beginTurns(state, ctx, events);
  }
}