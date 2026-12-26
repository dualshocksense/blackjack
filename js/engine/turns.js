// Ход игроков: очерёдность, ходы (hit/stand/double/split/surrender/reveal) и фаза дилера.
import { rankValue } from './cards.js';
import { handValue, dealerShouldHit } from './hand.js';
import { canHit, canStand, canDouble, canSplit, canSurrender } from './rules.js';
import { emit, timersOf, drawFromShoe, activeHandInfo, makeHand } from './state.js';
import { fail } from './errors.js';
import { settleRound } from './settle.js';

export function beginTurns(state, ctx, events) {
  const now = ctx.now;
  const r = state.round;
  state.phase = 'turns';
  state.phaseStartedAt = now;
  r.turnOrder = r.participants.filter((id) => r.players[id].hands.some((h) => !h.finished));
  r.turnPos = -1;
  r.turnStartedAt = now;
  emit(events, { type: 'phase', phase: 'turns' });
  if (!r.turnOrder.length) { dealerPhase(state, ctx, events); return; }
  advanceTurn(state, ctx, events, true);
}

export function advanceTurn(state, ctx, events, fromStart = false) {
  const now = ctx.now;
  const r = state.round;
  if (state.phase !== 'turns') return;
  let id, pr;
  if (!fromStart && r.turnPos >= 0) {
    id = r.turnOrder[r.turnPos];
    pr = r.players[id];
    let idx = pr.handIndex;
    while (idx < pr.hands.length && pr.hands[idx].finished) idx++;
    if (idx < pr.hands.length) {
      pr.handIndex = idx;
      r.turnStartedAt = now;
      state.phaseEndsAt = now + timersOf(state).turn;
      emit(events, { type: 'turn', id, hand: idx });
      return;
    }
  }
  // следующий игрок
  for (let tp = r.turnPos + 1; tp < r.turnOrder.length; tp++) {
    const cid = r.turnOrder[tp];
    const cpr = r.players[cid];
    const idx = cpr.hands.findIndex((h) => !h.finished);
    if (idx >= 0) {
      r.turnPos = tp;
      cpr.handIndex = idx;
      r.turnStartedAt = now;
      state.phaseEndsAt = now + timersOf(state).turn;
      emit(events, { type: 'turn', id: cid, hand: idx });
      return;
    }
  }
  // все закончили
  r.turnPos = r.turnOrder.length;
  dealerPhase(state, ctx, events);
}

export function dealerPhase(state, ctx, events) {
  const now = ctx.now;
  const r = state.round;
  state.phase = 'dealer';
  state.phaseStartedAt = now;
  state.phaseEndsAt = 0;
  emit(events, { type: 'phase', phase: 'dealer' });
  if (!r.dealer.holeRevealed) {
    r.dealer.holeRevealed = true;
    emit(events, { type: 'reveal', to: { kind: 'dealer', index: 1 }, card: r.dealer.cards[1] });
  }
  while (dealerShouldHit(r.dealer.cards)) {
    const { card } = drawFromShoe(state, ctx, events, false);
    r.dealer.cards.push(card);
    emit(events, { type: 'dealt', to: { kind: 'dealer' }, hidden: false, card });
  }
  settleRound(state, ctx, events);
}

function activeTurn(state, id) {
  const a = activeHandInfo(state);
  if (!a) fail('Сейчас не ваша очередь хода', 'E_NOT_TURN');
  if (a.id !== id) fail('Сейчас ходит другой игрок', 'E_NOT_TURN');
  return a;
}

function doReveal(state, ctx, events, info) {
  const { pr, hand, handIndex } = info;
  const id = activeHandInfo(state).id;
  hand.peek.revealed = true;
  hand.finished = true;
  hand.stood = true;
  emit(events, { type: 'reveal', to: { kind: 'player', id, hand: handIndex }, card: hand.peek.card });
  advanceTurn(state, ctx, events);
}

export { activeTurn, doReveal };

export function turnAction(state, id, action, ctx, events) {
  const now = ctx.now;
  const p = state.players[id];
  const r = state.round;
  const a = activeTurn(state, id);
  const { pr, hand, handIndex } = a;

  if (hand.peek && !hand.peek.revealed) {
    if (action.type !== 'reveal') fail('Сначала откройте карту после удвоения', 'E_PEEK');
    doReveal(state, ctx, events, a);
    return;
  }

  switch (action.type) {
    case 'hit': {
      if (!canHit(hand)) fail('Взятие карты сейчас недоступно', 'E_HIT');
      const { card } = drawFromShoe(state, ctx, events, false);
      hand.cards.push(card);
      emit(events, { type: 'dealt', to: { kind: 'player', id, hand: handIndex }, hidden: false, card });
      const v = handValue(hand.cards);
      if (v.isBust) {
        hand.bust = true; hand.finished = true;
        emit(events, { type: 'say', key: 'bust' });
        advanceTurn(state, ctx, events);
      } else if (v.value === 21) {
        hand.finished = true; hand.stood = true;
        advanceTurn(state, ctx, events);
      } else {
        r.turnStartedAt = now;
        state.phaseEndsAt = now + timersOf(state).turn;
      }
      return;
    }
    case 'stand': {
      if (!canStand(hand)) fail('Сейчас нельзя остановиться', 'E_STAND');
      hand.finished = true; hand.stood = true;
      emit(events, { type: 'action', playerId: id, action: 'stand', hand: handIndex });
      advanceTurn(state, ctx, events);
      return;
    }
    case 'surrender': {
      if (!canSurrender(hand)) fail('Сдаться можно только на первых двух картах, до сплита и удвоения', 'E_SURRENDER');
      hand.surrendered = true; hand.finished = true;
      emit(events, { type: 'action', playerId: id, action: 'surrender', hand: handIndex });
      advanceTurn(state, ctx, events);
      return;
    }
    case 'double': {
      if (!canDouble(hand)) fail('Удвоение доступно только на двух картах', 'E_DOUBLE');
      if (p.bankroll < hand.bet) fail(`Не хватает ${hand.bet - p.bankroll} фишек для удвоения`, 'E_FUNDS');
      p.bankroll -= hand.bet;
      hand.bet *= 2;
      hand.doubled = true;
      pr.doubled = true;
      const { card } = drawFromShoe(state, ctx, events, true);
      hand.cards.push(card);
      hand.peek = { card, endsAt: now + timersOf(state).peek, revealed: false };
      state.phaseEndsAt = hand.peek.endsAt;
      emit(events, { type: 'action', playerId: id, action: 'double', hand: handIndex });
      emit(events, { type: 'dealt', to: { kind: 'player', id, hand: handIndex }, hidden: true });
      return;
    }
    case 'split': {
      if (!canSplit(pr, hand, pr.hands.length)) fail('Разделить можно только две карты равного достоинства, не более 4 рук', 'E_SPLIT');
      if (p.bankroll < hand.bet) fail(`Не хватает ${hand.bet - p.bankroll} фишек для разделения`, 'E_FUNDS');
      p.bankroll -= hand.bet;
      const [c1, c2] = hand.cards;
      const isAces = rankValue(c1.r) === 1 && rankValue(c2.r) === 1;
      const hA = makeHand([c1], hand.bet, { fromSplit: true, splitAces: isAces, behind: hand.behind });
      const hB = makeHand([c2], hand.bet, { fromSplit: true, splitAces: isAces });
      pr.hands.splice(handIndex, 1, hA, hB);
      emit(events, { type: 'split', playerId: id, hand: handIndex });
      const cA = drawFromShoe(state, ctx, events, false);
      hA.cards.push(cA.card);
      emit(events, { type: 'dealt', to: { kind: 'player', id, hand: handIndex }, hidden: false, card: cA.card });
      const cB = drawFromShoe(state, ctx, events, false);
      hB.cards.push(cB.card);
      emit(events, { type: 'dealt', to: { kind: 'player', id, hand: handIndex + 1 }, hidden: false, card: cB.card });
      if (isAces) {
        hA.finished = true; hA.stood = true; hB.finished = true; hB.stood = true;
      } else {
        // 21 на разделённой руке не блэкджек, но рука автоматически завершена
        if (handValue(hA.cards).value === 21) { hA.finished = true; hA.stood = true; }
        if (handValue(hB.cards).value === 21) { hB.finished = true; hB.stood = true; }
      }
      r.turnStartedAt = now;
      state.phaseEndsAt = now + timersOf(state).turn;
      if (hA.finished) advanceTurn(state, ctx, events);
      else emit(events, { type: 'turn', id, hand: handIndex });
      return;
    }
    case 'reveal': {
      fail('Сейчас открывать нечего', 'E_REVEAL');
      return;
    }
    default:
      fail('Неизвестное действие', 'E_ACTION');
  }
}