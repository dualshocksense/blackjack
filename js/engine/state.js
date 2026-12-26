// Состояние игры и мелкие хелперы: создание игры, порядок мест, фазы, карта из шуза.
import { createShoe, drawCard, revealShoe, secureRng } from './shoe.js';

export const DEFAULT_TIMERS = { betting: 20000, turn: 20000, insurance: 10000, peek: 5000, settle: 5000 };
const DEFAULT_CONFIG = { decks: 6, penetration: 0.75, minBet: 10, maxBet: 1000 };

export function makeCtx(ctx = {}) {
  return { now: ctx.now ?? Date.now(), rng: ctx.rng ?? secureRng };
}

export function createGame(options = {}) {
  const timers = { ...DEFAULT_TIMERS, ...(options.timers || {}) };
  const config = {
    decks: options.decks ?? DEFAULT_CONFIG.decks,
    penetration: options.penetration ?? DEFAULT_CONFIG.penetration,
    minBet: options.minBet ?? DEFAULT_CONFIG.minBet,
    maxBet: options.maxBet ?? DEFAULT_CONFIG.maxBet,
    timers,
  };
  return {
    v: 1,
    code: options.code || 'LOCAL',
    createdAt: options.now ?? 0,
    config,
    phase: 'lobby',
    phaseEndsAt: 0,
    phaseStartedAt: 0,
    roundNo: 0,
    players: {},
    pending: {},
    behindPending: {},
    shoe: null,
    revealedShoe: null,
    round: null,
    settleInfo: null,
    lastSeq: 0,
  };
}

export function seatOrder(state) {
  return Object.values(state.players)
    .filter((p) => p.seat !== null && p.seat !== undefined)
    .sort((a, b) => a.seat - b.seat)
    .map((p) => p.id);
}

export function freeSeat(state) {
  const used = new Set(Object.values(state.players).filter((p) => p.seat !== null).map((p) => p.seat));
  for (let i = 0; i < 6; i++) if (!used.has(i)) return i;
  return null;
}

export function timersOf(state) { return state.config.timers; }

export function emit(events, ev) { events.push(ev); }

export function roundActive(state) {
  return state.round && ['dealing', 'insurance', 'turns', 'dealer'].includes(state.phase);
}

export function drawFromShoe(state, ctx, events, hidden) {
  const shoe = state.shoe;
  if (!shoe || shoe.pos >= shoe.cards.length) {
    // непредвиденное опустошение шуза посреди раздачи: раскрываем старый, тасуем новый
    const prevNo = shoe ? shoe.shuffleNo : 0;
    if (shoe) state.revealedShoe = { ...revealShoe(shoe), shuffleNo: shoe.shuffleNo };
    state.shoe = createShoe({ decks: state.config.decks, penetration: state.config.penetration, rng: ctx.rng });
    state.shoe.shuffleNo = prevNo + 1;
    emit(events, { type: 'shuffle', shuffleNo: state.shoe.shuffleNo, commitPending: true });
    emit(events, { type: 'shuffleReveal', shuffleNo: shoe ? shoe.shuffleNo : 0 });
  }
  const card = drawCard(state.shoe);
  return { card, hidden: !!hidden };
}

export function makeHand(cards, bet, extra = {}) {
  return {
    cards,
    bet,
    doubled: false,
    fromSplit: false,
    splitAces: false,
    finished: false,
    stood: false,
    surrendered: false,
    bust: false,
    evenMoney: false,
    peek: null,
    behind: [],
    result: null,
    ...extra,
  };
}

export function activeHandInfo(state) {
  const r = state.round;
  if (!r || state.phase !== 'turns' || r.turnPos < 0) return null;
  const id = r.turnOrder[r.turnPos];
  const pr = r.players[id];
  if (!pr) return null;
  const hand = pr.hands[pr.handIndex];
  return { id, pr, hand, handIndex: pr.handIndex };
}