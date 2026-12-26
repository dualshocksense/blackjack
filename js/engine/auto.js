// Авто-действия: когда игрок отключился или время вышло, его рука доигрывается.
import { emit, activeHandInfo } from './state.js';
import { secureRng } from './shoe.js';
import { refundMain, refundOwnBehind, refundIncomingBehind } from './wallet.js';
import { answerInsurance } from './insurance.js';
import { advanceTurn, doReveal } from './turns.js';
import { lastBetUpdate } from './betting.js';

export function autoStandPlayer(state, id, ctx) {
  const r = state.round;
  if (!r || !r.players[id]) return;
  const events = [];
  const pr = r.players[id];
  if (state.phase === 'insurance' && r.insuranceOrder.includes(id) && !r.insuranceDone[id]) {
    answerInsurance(state, id, false, { now: ctx.now, rng: ctx.rng ?? secureRng }, events);
    if (state.round !== r) return;
  }
  if (state.phase !== 'turns') return;
  for (let guard = 0; guard < 16; guard++) {
    const a = activeHandInfo(state);
    if (!a || a.id !== id) break;
    const hand = a.hand;
    if (hand.peek && !hand.peek.revealed) {
      doReveal(state, { now: ctx.now, rng: ctx.rng ?? secureRng }, events, a);
    } else {
      hand.finished = true; hand.stood = true;
      advanceTurn(state, { now: ctx.now, rng: ctx.rng ?? secureRng }, events);
    }
  }
}

export function autoReady(state, id, events) {
  const p = state.players[id];
  const pd = state.pending[id];
  if (!pd || pd.ready || pd.skipped) return;
  if (!p.connected) { refundMain(state, id); refundOwnBehind(state, id); refundIncomingBehind(state, id); pd.skipped = true; return; }
  if (pd.main >= state.config.minBet) {
    pd.ready = true;
    lastBetUpdate(state, id);
    emit(events, { type: 'bet', playerId: id, op: 'ready', main: pd.main, auto: true });
  } else {
    refundMain(state, id);
    refundOwnBehind(state, id);
    refundIncomingBehind(state, id);
    pd.skipped = true;
    emit(events, { type: 'bet', playerId: id, op: 'skip', auto: true });
  }
}