// Приём ставок: фишки, побочные ставки, «за спиной», повтор, готовность и пропуск.
import { CHIPS } from './bank.js';
import { emit, seatOrder, timersOf } from './state.js';
import { fail } from './errors.js';
import { startRound } from './deal.js';
import {
  ownBehindTotal, refundMain, refundOwnBehind, refundIncomingBehind, clampSides,
} from './wallet.js';

export function allBettingDone(state) {
  const ids = seatOrder(state);
  if (!ids.length) return false;
  return ids.every((id) => {
    const pd = state.pending[id];
    return !pd || pd.ready || pd.skipped;
  });
}

export function lastBetUpdate(state, id) {
  const p = state.players[id];
  const pd = state.pending[id];
  if (p && pd) p.lastBet = { main: pd.main, pp: pd.pp, p3: pd.p3 };
}

export function beginBetting(state, now, events) {
  state.phase = 'betting';
  state.phaseStartedAt = now;
  state.phaseEndsAt = now + timersOf(state).betting;
  state.round = null;
  state.pending = {};
  state.behindPending = {};
  for (const id of seatOrder(state)) {
    const p = state.players[id];
    state.pending[id] = {
      main: 0, pp: 0, p3: 0, ready: false, skipped: (!p.connected || p.bankroll < state.config.minBet), stack: [],
    };
  }
  emit(events, { type: 'phase', phase: 'betting' });
}

export function bettingAction(state, id, action, ctx, events) {
  const now = ctx.now;
  const p = state.players[id];
  if (!p) fail('Игрок не найден', 'E_NO_PLAYER');
  if (p.seat === null || !state.pending[id]) fail('Сначала займите место за столом', 'E_NO_SEAT');
  const pd = state.pending[id];
  const cfg = state.config;
  const op = action.op;

  if (op === 'add') {
    const amount = action.amount;
    if (!Number.isInteger(amount) || !CHIPS.includes(amount)) fail('Такой фишки нет', 'E_CHIP');
    if (pd.main + amount > cfg.maxBet) fail(`Максимальная ставка — ${cfg.maxBet} фишек. Уберите лишние фишки`, 'E_MAX');
    if (p.bankroll < amount) fail(`Не хватает ${amount - p.bankroll} фишек. Уменьшите ставку`, 'E_FUNDS');
    p.bankroll -= amount;
    pd.main += amount;
    pd.stack.push(amount);
    pd.ready = false;
    pd.skipped = false;
    emit(events, { type: 'bet', playerId: id, op: 'add', amount, main: pd.main });
    return;
  }
  if (op === 'undo') {
    if (!pd.main) fail('Ставка пуста', 'E_BET');
    const amount = pd.stack.length ? pd.stack.pop() : Math.min(pd.main, 10);
    pd.main -= amount;
    p.bankroll += amount;
    pd.ready = false;
    clampSides(state, id);
    if (pd.main === 0) refundIncomingBehind(state, id);
    emit(events, { type: 'bet', playerId: id, op: 'undo', amount, main: pd.main });
    return;
  }
  if (op === 'clear') {
    const sum = refundMain(state, id);
    refundOwnBehind(state, id);
    refundIncomingBehind(state, id);
    pd.ready = false;
    pd.skipped = p.bankroll < cfg.minBet ? true : false;
    emit(events, { type: 'bet', playerId: id, op: 'clear', amount: sum });
    return;
  }
  if (op === 'repeat') {
    const lb = p.lastBet || { main: 0, pp: 0, p3: 0 };
    if (!lb.main) fail('Повторить нечего: вы ещё не делали ставок', 'E_REPEAT');
    const ownBehind = ownBehindTotal(state, id);
    const available = p.bankroll + pd.main + pd.pp + pd.p3;
    const main = Math.min(lb.main, cfg.maxBet);
    if (main < cfg.minBet) fail(`Минимальная ставка — ${cfg.minBet} фишек`, 'E_MIN');
    const pp = Math.min(lb.pp, main);
    const p3 = Math.min(lb.p3, main);
    const cost = main + pp + p3;
    if (available < cost) {
      // пробуем ужать побочные, затем основную
      if (available < main) fail(`Не хватает ${cost - available} фишек. Уменьшите ставку`, 'E_FUNDS');
    }
    refundMain(state, id);
    let left = available;
    const m = Math.min(main, left); left -= m;
    const a = Math.min(pp, left, m); left -= a;
    const b = Math.min(p3, left, m); left -= b;
    p.bankroll = left - ownBehind;
    pd.main = m; pd.pp = a; pd.p3 = b;
    pd.stack = [];
    let rem = m; while (rem > 0) { const c = CHIPS.filter((x) => x <= rem).pop(); pd.stack.push(c); rem -= c; }
    pd.ready = false;
    if (pd.skipped) pd.skipped = false;
    emit(events, { type: 'bet', playerId: id, op: 'repeat', amount: m, main: pd.main });
    return;
  }
  if (op === 'double') {
    if (!pd.main) fail('Сначала поставьте ставку', 'E_BET');
    if (pd.main * 2 > cfg.maxBet) fail(`После удвоения ставка превысит максимум ${cfg.maxBet} фишек`, 'E_MAX');
    if (p.bankroll < pd.main) fail(`Не хватает ${pd.main - p.bankroll} фишек для удвоения`, 'E_FUNDS');
    p.bankroll -= pd.main;
    pd.main *= 2;
    pd.stack = [pd.main];
    pd.ready = false;
    emit(events, { type: 'bet', playerId: id, op: 'double', amount: pd.main / 2, main: pd.main });
    return;
  }
  if (op === 'side') {
    const kind = action.kind;
    if (kind !== 'pp' && kind !== 'p3') fail('Неизвестная побочная ставка', 'E_SIDE');
    const amount = action.amount;
    if (!Number.isInteger(amount) || amount <= 0 || amount % 10 !== 0) fail('Побочная ставка кратна 10 фишкам', 'E_SIDE');
    if (!pd.main) fail('Побочная ставка доступна только вместе с основной', 'E_SIDE_MAIN');
    const next = pd[kind] + amount;
    if (next > pd.main) fail(`Побочная ставка не может превышать основную (${pd.main} фишек)`, 'E_SIDE_MAX');
    if (next > cfg.maxBet) fail(`Максимальная побочная ставка — ${cfg.maxBet} фишек`, 'E_MAX');
    if (p.bankroll < amount) fail(`Не хватает ${amount - p.bankroll} фишек. Уменьшите ставку`, 'E_FUNDS');
    p.bankroll -= amount;
    pd[kind] = next;
    pd.ready = false;
    emit(events, { type: 'bet', playerId: id, op: 'side', kind, amount, total: next });
    return;
  }
  if (op === 'behind') {
    // ставка за спиной на руку соседа (в фазе betting)
    const targetId = action.targetId;
    const amount = action.amount;
    if (!Number.isInteger(amount) || !CHIPS.includes(amount)) fail('Такой фишки нет', 'E_CHIP');
    if (targetId === id) fail('Нельзя ставить на свою руку', 'E_BEHIND');
    const tpd = state.pending[targetId];
    if (!tpd || !tpd.main) fail('У соседа пока нет основной ставки', 'E_BEHIND');
    if (tpd.skipped) fail('Сосед пропускает эту раздачу', 'E_BEHIND');
    const cur = (state.behindPending[targetId] || []).filter((b) => b.fromId === id).reduce((s, b) => s + b.amount, 0);
    if (cur + amount > cfg.maxBet) fail(`Ставка за спиной ограничена ${cfg.maxBet} фишками`, 'E_MAX');
    if (p.bankroll < amount) fail(`Не хватает ${amount - p.bankroll} фишек. Уменьшите ставку`, 'E_FUNDS');
    p.bankroll -= amount;
    (state.behindPending[targetId] ||= []).push({ fromId: id, amount });
    emit(events, { type: 'bet', playerId: id, op: 'behind', targetId, amount });
    return;
  }
  if (op === 'ready') {
    if (pd.main < cfg.minBet) fail(`Минимальная ставка — ${cfg.minBet} фишек`, 'E_MIN');
    pd.ready = true;
    pd.skipped = false;
    lastBetUpdate(state, id);
    emit(events, { type: 'bet', playerId: id, op: 'ready', main: pd.main });
    if (allBettingDone(state)) startRound(state, ctx, events);
    return;
  }
  if (op === 'skip') {
    refundMain(state, id);
    refundOwnBehind(state, id);
    refundIncomingBehind(state, id);
    pd.ready = false;
    pd.skipped = true;
    emit(events, { type: 'bet', playerId: id, op: 'skip' });
    if (allBettingDone(state)) {
      const started = startRound(state, ctx, events);
      if (!started) beginBetting(state, now, events);
    }
    return;
  }
  fail('Неизвестное действие ставки', 'E_ACTION');
}