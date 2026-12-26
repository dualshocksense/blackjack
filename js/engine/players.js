// Игроки: посадка за стол, выход и статус соединения (с авто-действиями при обрыве).
import { newPlayer } from './bank.js';
import { emit, freeSeat, makeCtx, activeHandInfo } from './state.js';
import { refundMain, refundOwnBehind, refundIncomingBehind } from './wallet.js';
import { autoStandPlayer } from './auto.js';
import { answerInsurance } from './insurance.js';

export function addPlayer(state, { id, name, isHost = false, bankroll }, ctx0) {
  const ctx = makeCtx(ctx0);
  const s = structuredClone(state);
  const events = [];
  if (s.players[id]) return { state: s, events };
  const seat = freeSeat(s);
  const p = newPlayer({ id, name, seat, isHost, bankroll });
  p.connected = true;
  s.players[id] = p;
  if (s.phase === 'betting') {
    s.pending[id] = { main: 0, pp: 0, p3: 0, ready: false, skipped: p.bankroll < s.config.minBet, stack: [] };
  }
  emit(events, { type: 'player', id, seat });
  return { state: s, events };
}

export function removePlayer(state, id) {
  const s = structuredClone(state);
  const events = [];
  const p = s.players[id];
  if (!p) return { state: s, events };
  // ставки в фазе betting
  if (s.pending[id]) { refundMain(s, id); delete s.pending[id]; }
  refundOwnBehind(s, id);
  refundIncomingBehind(s, id);
  if (s.round && s.round.players[id] && !['settle'].includes(s.phase)) {
    // игрок в активном раунде: доигрываем его руки как stand, удаляем после расчёта
    p.connected = false;
    p.leaveAfterRound = true;
    autoStandPlayer(s, id);
    emit(events, { type: 'player', id, seat: null });
    return { state: s, events };
  }
  if (s.round && s.round.players[id]) p.leaveAfterRound = true;
  if (p.seat !== null) emit(events, { type: 'player', id, seat: null });
  delete s.players[id];
  return { state: s, events };
}

export function setConnected(state, id, connected) {
  const s = structuredClone(state);
  const events = [];
  const p = s.players[id];
  if (!p) return { state: s, events };
  const was = p.connected;
  p.connected = !!connected;
  if (!p.connected && was) {
    // авто-действия при обрыве
    const a = activeHandInfo(s);
    if (a && a.id === id) autoStandPlayer(s, id, makeCtx({}));
    if (s.phase === 'insurance' && s.round && s.round.players[id] && !s.round.insuranceDone[id]) {
      answerInsurance(s, id, false, makeCtx({}), events);
    }
  }
  emit(events, { type: 'connection', id, connected: !!connected });
  return { state: s, events };
}