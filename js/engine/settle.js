// Расчёт раздачи: результаты рук, побочные ставки, страховка и итоги вечера.
import { handValue } from './hand.js';
import { settleHand, settleSideBets, settleInsurance } from './payouts.js';
import { updateStats } from './bank.js';
import { emit, timersOf } from './state.js';

export function revealAndSettle(state, ctx, events) {
  const r = state.round;
  if (!r.dealer.holeRevealed) {
    r.dealer.holeRevealed = true;
    emit(events, { type: 'reveal', to: { kind: 'dealer', index: 1 }, card: r.dealer.cards[1] });
  }
  settleRound(state, ctx, events);
}

export function settleRound(state, ctx, events) {
  const now = ctx.now;
  const r = state.round;
  r.dealer.holeRevealed = true;
  const dealerCards = r.dealer.cards;
  const dealerVal = handValue(dealerCards);
  const dealerBJ = dealerVal.isBlackjack;

  const baseProfit = {};
  const behindProfitByBettor = {};
  const results = [];

  for (const id of r.participants) {
    const p = state.players[id];
    const pr = r.players[id];
    let total = 0;
    // побочные ставки
    pr.sideResults = settleSideBets(pr, dealerCards[0]);
    for (const k of ['pp', 'p3']) {
      const sr = pr.sideResults[k];
      if (sr) { p.bankroll += sr.returned; total += sr.profit; }
    }
    // страховка
    pr.insuranceResult = settleInsurance(pr.insurance, dealerBJ);
    if (pr.insurance > 0) { p.bankroll += pr.insuranceResult.returned; total += pr.insuranceResult.profit; }
    // руки
    for (const hand of pr.hands) {
      const res = settleHand(hand, dealerCards, { dealerBJ });
      hand.result = res;
      p.bankroll += res.returned;
      total += res.profit;
      hand.behindResults = [];
      for (const b of hand.behind) {
        const bettor = state.players[b.fromId];
        let bp;
        if (res.outcome === 'win' || res.outcome === 'blackjack') bp = b.amount;
        else if (res.outcome === 'push' || res.outcome === 'surrender') bp = 0;
        else bp = -b.amount;
        if (bettor) bettor.bankroll += b.amount + bp;
        hand.behindResults.push({ fromId: b.fromId, amount: b.amount, profit: bp });
        if (bp !== 0) behindProfitByBettor[b.fromId] = (behindProfitByBettor[b.fromId] || 0) + bp;
        emit(events, { type: 'behindResult', fromId: b.fromId, targetId: id, amount: b.amount, profit: bp });
      }
    }
    baseProfit[id] = total;
  }

  // второй проход: статистика и итоги (с учётом ставок за спиной)
  const removed = [];
  for (const id of r.participants) {
    const p = state.players[id];
    const pr = r.players[id];
    const bp = behindProfitByBettor[id] || 0;
    const total = baseProfit[id] + bp;
    pr.result = { profit: baseProfit[id], behindProfit: bp, totalProfit: total };
    updateStats(p, { profit: total });
    const summary = {
      playerId: id,
      name: p.name,
      seat: p.seat,
      totalProfit: total,
      profit: baseProfit[id],
      behindProfit: bp,
      hands: pr.hands.map((h) => ({ outcome: h.result.outcome, profit: h.result.profit, bet: h.bet, label: h.result.label })),
      sideResults: pr.sideResults,
      insuranceResult: pr.insurance > 0 ? pr.insuranceResult : null,
      handsCount: pr.hands.length,
    };
    results.push(summary);
    emit(events, { type: 'result', ...summary });
    if (p.leaveAfterRound) removed.push(id);
  }

  const anyWin = results.some((x) => x.totalProfit > 0);
  const anyBJ = results.some((x) => x.hands.some((h) => h.outcome === 'blackjack'));
  if (dealerVal.isBust && anyWin) emit(events, { type: 'say', key: 'dealer_bust' });
  else if (anyBJ) emit(events, { type: 'say', key: 'player_wins_bj' });
  else if (dealerBJ) emit(events, { type: 'say', key: 'dealer_blackjack' });
  else if (anyWin) emit(events, { type: 'say', key: 'player_win' });
  else emit(events, { type: 'say', key: 'dealer_win' });

  for (const id of removed) {
    const p = state.players[id];
    if (p.seat !== null && state.round) state.round.participants = state.round.participants.filter((x) => x !== id);
    if (p.leaveAfterRound) delete state.players[id];
  }

  state.settleInfo = {
    no: r.no,
    dealer: { cards: dealerCards.slice(), value: dealerVal.value, soft: dealerVal.soft, isBlackjack: dealerBJ, bust: dealerVal.isBust },
    results,
  };
  state.phase = 'settle';
  state.phaseStartedAt = now;
  state.phaseEndsAt = now + timersOf(state).settle;
  emit(events, { type: 'phase', phase: 'settle' });
}