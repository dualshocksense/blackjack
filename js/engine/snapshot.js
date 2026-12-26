// Публичный снимок стола и приватный вид игрока (свои карты, пик, страховка, legality).
import { handValue } from './hand.js';
import { canHit, canStand, canDouble, canSplit, canSurrender } from './rules.js';
import { roundActive, activeHandInfo } from './state.js';

export function legalActions(state, id) {
  const out = [];
  const p = state.players[id];
  if (!p) return out;

  if (p.seat === null) {
    if (Object.values(state.players).some((x) => x.seat === null || x.seat === undefined) || true) {
      // место можно занять, если есть свободное
      const used = new Set(Object.values(state.players).filter((x) => x.seat !== null).map((x) => x.seat));
      for (let i = 0; i < 6; i++) if (!used.has(i)) { out.push('sit'); break; }
    }
  } else {
    if (state.phase !== 'lobby' && !(roundActive(state) && state.round.players[id])) out.push('standUp');
  }

  if (state.phase === 'lobby') {
    if (p.isHost) out.push('start');
  } else if (state.phase === 'betting' && p.seat !== null && state.pending[id]) {
    const pd = state.pending[id];
    if (!pd.ready && !pd.skipped) {
      out.push('bet.add');
      if (pd.main > 0) { out.push('bet.undo', 'bet.clear', 'bet.double', 'bet.ready', 'bet.skip'); }
      if (p.lastBet && p.lastBet.main > 0) out.push('bet.repeat');
      if (pd.main > 0 && p.bankroll >= 10) { out.push('bet.side.pp'); out.push('bet.side.p3'); }
      // behind bets
      if (p.bankroll >= 10) out.push('bet.behind');
    }
  } else if (state.phase === 'insurance' && state.round && state.round.players[id] && !state.round.insuranceDone[id]) {
    out.push('insurance:yes', 'insurance:no');
  } else if (state.phase === 'turns') {
    const a = activeHandInfo(state);
    if (a && a.id === id) {
      const { pr, hand } = a;
      if (hand.peek && !hand.peek.revealed) {
        out.push('reveal');
      } else {
        if (canHit(hand)) out.push('hit');
        if (canStand(hand)) out.push('stand');
        if (canDouble(hand) && p.bankroll >= hand.bet) out.push('double');
        if (canSplit(pr, hand, pr.hands.length) && p.bankroll >= hand.bet) out.push('split');
        if (canSurrender(hand)) out.push('surrender');
      }
    }
  } else if (state.phase === 'settle') {
    out.push('continue');
  }

  // банк
  const pd = state.pending[id];
  const inActive = state.round && state.round.players[id] && !['settle'].includes(state.phase);
  if (!inActive && !(pd && pd.main > 0)) {
    if (p.bankroll < 10) out.push('loan');
  }
  if (p.debt > 0 && p.bankroll > 0) out.push('repay');

  return out;
}

export function privateView(state, playerId) {
  const p = state.players[playerId];
  if (!p) return null;
  let peek = null;
  const r = state.round;
  if (r && state.phase === 'turns' && r.turnPos >= 0 && r.turnOrder[r.turnPos] === playerId) {
    const pr = r.players[playerId];
    const h = pr && pr.hands[pr.handIndex];
    if (h && h.peek && !h.peek.revealed) {
      peek = { hand: pr.handIndex, card: h.peek.card, endsAt: h.peek.endsAt };
    }
  }
  let insurance = null;
  if (r && state.phase === 'insurance' && r.players[playerId] && !r.insuranceDone[playerId]) {
    const hand0 = r.players[playerId].hands[0];
    const isBJ = handValue(hand0.cards).isBlackjack && !hand0.fromSplit;
    insurance = isBJ
      ? { kind: 'evenMoney', amount: hand0.bet, max: hand0.bet }
      : { kind: 'insurance', amount: Math.floor(hand0.bet / 2), max: Math.floor(hand0.bet / 2), affordable: p.bankroll >= Math.floor(hand0.bet / 2) };
  }
  return {
    playerId,
    legal: legalActions(state, playerId),
    pending: state.pending[playerId] ? { ...state.pending[playerId], stack: (state.pending[playerId].stack || []).slice() } : null,
    peek,
    insurance,
    behind: state.behindPending,
  };
}

function snapshotHand(hand) {
  const hidePeek = hand.peek && !hand.peek.revealed;
  const cards = hand.cards.map((c, i) => (hidePeek && i === hand.cards.length - 1 ? { hidden: true } : c));
  return {
    cards,
    bet: hand.bet,
    doubled: hand.doubled,
    fromSplit: hand.fromSplit,
    splitAces: hand.splitAces,
    finished: hand.finished,
    stood: hand.stood,
    surrendered: hand.surrendered,
    bust: hand.bust,
    evenMoney: hand.evenMoney,
    peek: hand.peek ? (hand.peek.revealed ? { hidden: false, card: hand.peek.card } : { hidden: true }) : null,
    behind: hand.behind.map((b) => ({ fromId: b.fromId, amount: b.amount })),
    behindResults: hand.behindResults || null,
    result: hand.result ? { outcome: hand.result.outcome, profit: hand.result.profit, returned: hand.result.returned, label: hand.result.label } : null,
  };
}

export function publicSnapshot(state) {
  const players = Object.values(state.players)
    .sort((a, b) => {
      const sa = a.seat === null ? 99 : a.seat;
      const sb = b.seat === null ? 99 : b.seat;
      return sa - sb || String(a.id).localeCompare(String(b.id));
    })
    .map((p) => ({
      id: p.id, name: p.name, seat: p.seat, bankroll: p.bankroll, debt: p.debt,
      stats: { ...p.stats }, connected: !!p.connected, isHost: !!p.isHost,
      achievements: (p.achievements || []).slice(), lastBet: { ...p.lastBet },
    }));

  const pending = {};
  for (const [id, pd] of Object.entries(state.pending || {})) {
    pending[id] = { main: pd.main, pp: pd.pp, p3: pd.p3, ready: !!pd.ready, skipped: !!pd.skipped };
  }
  const behindPending = {};
  for (const [t, arr] of Object.entries(state.behindPending || {})) if (arr.length) behindPending[t] = arr.map((b) => ({ fromId: b.fromId, amount: b.amount }));

  let round = null;
  if (state.round) {
    const r = state.round;
    const playersR = {};
    for (const id of r.participants) {
      const pr = r.players[id];
      if (!pr) continue;
      playersR[id] = {
        hands: pr.hands.map(snapshotHand),
        handIndex: pr.handIndex,
        initialCards: (pr.initialCards || []).slice(),
        sideBets: { ...pr.sideBets },
        sideResults: pr.sideResults,
        insurance: pr.insurance,
        insuranceResult: pr.insuranceResult,
        behind: pr.behind.map((b) => ({ fromId: b.fromId, amount: b.amount })),
        behindAsBettor: pr.behindAsBettor || 0,
        result: pr.result,
        active: (state.phase === 'turns' || state.phase === 'insurance') && r.turnOrder[r.turnPos] === id,
      };
    }
    const dealerCards = r.dealer.cards.map((c, i) => (i === 1 && !r.dealer.holeRevealed ? { hidden: true } : c));
    round = {
      no: r.no,
      participants: r.participants.slice(),
      dealer: { cards: dealerCards, holeRevealed: r.dealer.holeRevealed, upValue: r.dealer.cards[0] ? handValue([r.dealer.cards[0]]).value : null },
      players: playersR,
      turnOrder: r.turnOrder.slice(),
      turnPos: r.turnPos,
      activeId: state.phase === 'turns' && r.turnPos >= 0 ? (r.turnOrder[r.turnPos] || null) : null,
      turnStartedAt: r.turnStartedAt,
      insuranceOrder: r.insuranceOrder.slice(),
      insuranceDone: { ...r.insuranceDone },
      startedAt: r.startedAt,
    };
  }

  return {
    v: 1,
    code: state.code,
    phase: state.phase,
    phaseEndsAt: state.phaseEndsAt,
    phaseStartedAt: state.phaseStartedAt,
    serverNow: Date.now(),
    roundNo: state.roundNo,
    config: {
      decks: state.config.decks, minBet: state.config.minBet, maxBet: state.config.maxBet,
      timers: { ...state.config.timers },
    },
    players,
    pending,
    behindPending,
    shoeInfo: state.shoe ? {
      decks: state.shoe.decks, played: state.shoe.pos, total: state.shoe.cards.length, cut: state.shoe.cut,
      shuffleNo: state.shoe.shuffleNo, hash: state.shoe.hash,
    } : null,
    revealedShoe: state.revealedShoe || null,
    round,
    settleInfo: state.settleInfo || null,
  };
}