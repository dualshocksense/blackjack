// Раздача: проверка шуза, создание рук и начальная роздача всем участникам.
import { rankValue } from './cards.js';
import { createShoe, needsShuffle, revealShoe } from './shoe.js';
import { handValue } from './hand.js';
import { emit, seatOrder, timersOf, drawFromShoe, makeHand } from './state.js';
import { beginTurns } from './turns.js';
import { revealAndSettle } from './settle.js';

function ensureShoe(state, ctx, events) {
  if (!state.shoe) {
    state.shoe = createShoe({ decks: state.config.decks, penetration: state.config.penetration, rng: ctx.rng });
    emit(events, { type: 'shuffle', shuffleNo: state.shoe.shuffleNo, commitPending: true });
  } else if (needsShuffle(state.shoe)) {
    state.revealedShoe = { ...revealShoe(state.shoe), shuffleNo: state.shoe.shuffleNo };
    emit(events, { type: 'shuffleReveal', shuffleNo: state.shoe.shuffleNo });
    const prevNo = state.shoe.shuffleNo;
    state.shoe = createShoe({ decks: state.config.decks, penetration: state.config.penetration, rng: ctx.rng });
    state.shoe.shuffleNo = prevNo + 1;
    emit(events, { type: 'shuffle', shuffleNo: state.shoe.shuffleNo, commitPending: true });
  }
}

export function startRound(state, ctx, events) {
  const now = ctx.now;
  const participants = [];
  for (const id of seatOrder(state)) {
    const pd = state.pending[id];
    if (pd && pd.ready && !pd.skipped && pd.main > 0) participants.push(id);
  }
  if (!participants.length) return false;

  ensureShoe(state, ctx, events);
  state.roundNo += 1;
  const r = {
    no: state.roundNo,
    participants,
    players: {},
    dealer: { cards: [], holeRevealed: false },
    turnOrder: [],
    turnPos: -1,
    turnStartedAt: 0,
    insuranceOrder: participants.slice(),
    insuranceDone: {},
    startedAt: now,
  };
  const behindByTarget = state.behindPending || {};
  for (const id of participants) {
    const pd = state.pending[id];
    r.players[id] = {
      hands: [],
      handIndex: 0,
      initialCards: [],
      sideBets: { pp: pd.pp, p3: pd.p3 },
      sideResults: null,
      insurance: 0,
      insuranceResult: null,
      behind: [],
      result: null,
      doubled: false,
    };
  }

  state.phase = 'dealing';
  state.phaseStartedAt = now;
  state.phaseEndsAt = 0;
  state.round = r;
  state.settleInfo = null;
  state.pending = {};
  state.behindPending = {};
  emit(events, { type: 'phase', phase: 'dealing' });

  const dealOne = (to, hidden) => {
    const { card } = drawFromShoe(state, ctx, events, hidden);
    return card;
  };
  const first = {};
  for (const id of participants) {
    const c = dealOne({ kind: 'player', id }, false);
    first[id] = c;
    emit(events, { type: 'dealt', to: { kind: 'player', id, hand: 0 }, hidden: false, card: c });
  }
  const up = dealOne({ kind: 'dealer' }, false);
  r.dealer.cards.push(up);
  emit(events, { type: 'dealt', to: { kind: 'dealer' }, hidden: false, card: up });
  const second = {};
  for (const id of participants) {
    const c = dealOne({ kind: 'player', id }, false);
    second[id] = c;
    emit(events, { type: 'dealt', to: { kind: 'player', id, hand: 0 }, hidden: false, card: c });
  }
  const hole = drawFromShoe(state, ctx, events, true);
  r.dealer.cards.push(hole.card);
  emit(events, { type: 'dealt', to: { kind: 'dealer' }, hidden: true });

  for (const id of participants) {
    const pr = r.players[id];
    pr.initialCards = [first[id], second[id]];
    const hand = makeHand([first[id], second[id]], state.lastBets?.[id]?.main ?? 0);
    pr.hands.push(hand);
  }
  // Ставки основной руки берём из lastBet, зафиксированного при ready
  for (const id of participants) {
    const p = state.players[id];
    const pr = r.players[id];
    pr.hands[0].bet = p.lastBet.main;
    pr.handIndex = 0;
    // ставка за спиной на первую руку
    const arr = behindByTarget[id] || [];
    pr.hands[0].behind = arr.map((b) => ({ fromId: b.fromId, amount: b.amount }));
    // натуральный блэкджек — рука сразу завершена
    if (handValue(pr.hands[0].cards).isBlackjack) {
      pr.hands[0].finished = true;
      pr.hands[0].stood = true;
      emit(events, { type: 'say', key: 'player_blackjack' });
    }
  }

  const upCard = r.dealer.cards[0];
  const dealerBJ = handValue(r.dealer.cards).isBlackjack;
  if (upCard.r === 'A') {
    // страховка / равные деньги
    state.phase = 'insurance';
    state.phaseStartedAt = now;
    state.phaseEndsAt = now + timersOf(state).insurance;
    r.insuranceOrder = participants.slice();
    r.insuranceDone = {};
    emit(events, { type: 'phase', phase: 'insurance' });
    emit(events, { type: 'say', key: 'insurance' });
  } else if (rankValue(upCard.r) === 10) {
    if (dealerBJ) {
      emit(events, { type: 'say', key: 'dealer_blackjack' });
      revealAndSettle(state, ctx, events);
    } else {
      beginTurns(state, ctx, events);
    }
  } else {
    beginTurns(state, ctx, events);
  }
  return true;
}