// Оркестратор движка: диспетчер действий и тик таймеров.
// Состояние, ставки, раздача, ходы, расчёт и снимки — в отдельных модулях engine/.
import { secureRng } from './shoe.js';
import {
  emit, seatOrder, roundActive, activeHandInfo, makeCtx,
} from './state.js';
import { fail } from './errors.js';
import { bankAction } from './bank.js';
import { beginBetting, allBettingDone, bettingAction } from './betting.js';
import { startRound } from './deal.js';
import { answerInsurance } from './insurance.js';
import { turnAction, advanceTurn, doReveal } from './turns.js';
import { autoReady } from './auto.js';
import { refundMain, refundOwnBehind, refundIncomingBehind } from './wallet.js';

export { GameError } from './errors.js';
export { DEFAULT_TIMERS, createGame, seatOrder } from './state.js';
export { addPlayer, removePlayer, setConnected } from './players.js';
export { bankAction } from './bank.js';
export { publicSnapshot, privateView, legalActions } from './snapshot.js';
export { serializeHost, deserializeHost, recoverFromReload } from './persistence.js';

export function dispatch(state, action, ctx0) {
  const ctx = makeCtx(ctx0);
  const s = structuredClone(state);
  const events = [];
  const playerId = action.playerId;

  switch (action.type) {
    case 'start': {
      if (s.phase !== 'lobby') fail('Игра уже идёт', 'E_PHASE');
      if (!seatOrder(s).length) fail('За столом пока никого нет', 'E_EMPTY');
      beginBetting(s, ctx.now, events);
      return { state: s, events };
    }
    case 'continue': {
      if (s.phase !== 'settle') fail('Сейчас не этап расчёта', 'E_PHASE');
      beginBetting(s, ctx.now, events);
      return { state: s, events };
    }
    case 'sit': {
      const p = s.players[playerId];
      if (!p) fail('Игрок не найден', 'E_NO_PLAYER');
      if (p.seat !== null) fail('Вы уже за столом', 'E_SEAT');
      const seat = action.seat;
      if (!Number.isInteger(seat) || seat < 0 || seat > 5) fail('Неверный номер места', 'E_SEAT');
      if (Object.values(s.players).some((x) => x.seat === seat)) fail('Место уже занято', 'E_SEAT');
      p.seat = seat;
      p.connected = true;
      if (s.phase === 'betting') {
        s.pending[playerId] = { main: 0, pp: 0, p3: 0, ready: false, skipped: p.bankroll < s.config.minBet, stack: [] };
      }
      emit(events, { type: 'player', id: playerId, seat });
      return { state: s, events };
    }
    case 'standUp': {
      const p = s.players[playerId];
      if (!p) fail('Игрок не найден', 'E_NO_PLAYER');
      if (p.seat === null) fail('Вы уже зритель', 'E_SEAT');
      if (roundActive(s) && s.round.players[playerId]) fail('Нельзя встать посреди раздачи', 'E_BUSY');
      if (s.pending[playerId]) { refundMain(s, playerId); delete s.pending[playerId]; }
      refundOwnBehind(s, playerId);
      refundIncomingBehind(s, playerId);
      // если игрок ставил за спиной на других — вернуть (выше), свои входящие ставки остаются на руке-цели
      p.seat = null;
      if (s.phase === 'betting') {
        // если все остальные уже готовы — запускаем раздачу
        const ids = seatOrder(s);
        if (!ids.length) beginBetting(s, ctx.now, events);
        else if (ids.every((id) => !s.pending[id] || s.pending[id].ready || s.pending[id].skipped)) {
          if (allBettingDone(s)) { const started = startRound(s, ctx, events); if (!started) beginBetting(s, ctx.now, events); }
        }
      }
      emit(events, { type: 'player', id: playerId, seat: null });
      return { state: s, events };
    }
    case 'loan':
    case 'repay': {
      return bankAction(s, playerId, action);
    }
    default:
      break;
  }

  if (action.type === 'bet') {
    if (s.phase !== 'betting') fail('Ставки принимаются только перед раздачей', 'E_PHASE');
    bettingAction(s, playerId, action, ctx, events);
    return { state: s, events };
  }

  if (action.type === 'insurance') {
    if (s.phase !== 'insurance') fail('Сейчас страховка не предлагается', 'E_PHASE');
    answerInsurance(s, playerId, !!action.take, ctx, events);
    return { state: s, events };
  }

  if (['hit', 'stand', 'double', 'split', 'surrender', 'reveal'].includes(action.type)) {
    if (s.phase !== 'turns') fail('Сейчас не время хода', 'E_PHASE');
    turnAction(s, playerId, action, ctx, events);
    return { state: s, events };
  }

  fail('Неизвестное действие', 'E_ACTION');
}

export function tick(state, now) {
  const s = structuredClone(state);
  const events = [];
  for (let guard = 0; guard < 32; guard++) {
    if (!(s.phaseEndsAt && now >= s.phaseEndsAt)) break;
    if (s.phase === 'betting') {
      for (const id of seatOrder(s)) autoReady(s, id, events);
      if (!allBettingDone(s)) { break; }
      const ctx = { now, rng: secureRng };
      const started = startRound(s, ctx, events);
      if (!started) {
        if (seatOrder(s).length === 0) { s.phase = 'lobby'; s.phaseEndsAt = 0; emit(events, { type: 'phase', phase: 'lobby' }); break; }
        beginBetting(s, now, events);
        break;
      }
      if (s.phase === 'settle' || s.phase === 'lobby') {
        if (s.phase === 'settle') continue;
        break;
      }
      break;
    }
    if (s.phase === 'insurance') {
      const r = s.round;
      for (const id of r.insuranceOrder) if (!r.insuranceDone[id]) { emit(events, { type: 'timeout', playerId: id, what: 'insurance' }); answerInsurance(s, id, false, { now, rng: secureRng }, events); }
      break;
    }
    if (s.phase === 'turns') {
      const a = activeHandInfo(s);
      if (!a) break;
      const ctx = { now, rng: secureRng };
      if (a.hand.peek && !a.hand.peek.revealed) {
        if (now >= a.hand.peek.endsAt) { emit(events, { type: 'timeout', playerId: a.id, what: 'reveal' }); doReveal(s, ctx, events, a); continue; }
        break; // ждём владельца
      }
      emit(events, { type: 'timeout', playerId: a.id, what: 'stand' });
      a.hand.finished = true; a.hand.stood = true;
      advanceTurn(s, ctx, events);
      continue;
    }
    if (s.phase === 'settle') {
      beginBetting(s, now, events);
      break;
    }
    break;
  }
  return { state: s, events };
}