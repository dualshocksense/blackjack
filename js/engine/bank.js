export const CHIPS = [10, 50, 100, 500, 1000];
export const START_BANKROLL = 5000;
export const LOAN_AMOUNT = 1000;
export const BET_STEP = 10;

import { emit } from './state.js';
import { fail } from './errors.js';

/** Банковское действие игрока: займ или погашение долга. */
export function bankAction(state, playerId, action) {
  const s = structuredClone(state);
  const events = [];
  const p = s.players[playerId];
  if (!p) fail('Игрок не найден', 'E_NO_PLAYER');
  if (action.type === 'loan') {
    const pd = s.pending[playerId];
    if (pd && pd.main > 0) fail('Сначала снимите ставку или дождитесь расчёта', 'E_LOAN');
    const active = s.round && s.round.players[playerId] && !['settle'].includes(s.phase);
    if (active) fail('Заём доступен между раздачами', 'E_LOAN');
    if (!applyLoan(p)) fail('Заём доступен, только если в банке меньше 10 фишек', 'E_LOAN');
    emit(events, { type: 'loan', playerId, amount: LOAN_AMOUNT });
    return { state: s, events };
  }
  if (action.type === 'repay') {
    const amount = action.amount == null ? Math.min(p.bankroll, p.debt) : action.amount;
    if (!Number.isInteger(amount) || amount <= 0) fail('Сумма погашения должна быть положительной', 'E_REPAY');
    if (p.debt <= 0) fail('Долга нет', 'E_REPAY');
    if (amount > p.bankroll) fail('Не хватает фишек для погашения', 'E_REPAY');
    if (amount > p.debt) fail('Сумма больше долга', 'E_REPAY');
    const paid = applyRepay(p, amount);
    emit(events, { type: 'repay', playerId, amount: paid });
    return { state: s, events };
  }
  fail('Неизвестное банковское действие', 'E_ACTION');
}

export function emptyStats() {
  return { played: 0, won: 0, best: 0, streak: 0, bestStreak: 0, net: 0 };
}

export function newPlayer({ id, name, seat = null, isHost = false, bankroll = START_BANKROLL }) {
  return {
    id,
    name,
    seat,
    bankroll,
    debt: 0,
    stats: emptyStats(),
    lastBet: { main: 0, pp: 0, p3: 0 },
    connected: true,
    isHost,
    achievements: [],
  };
}

/** Взять в долг у заведения. Доступно, когда в банке меньше минимальной ставки (10). */
export function applyLoan(player, amount = LOAN_AMOUNT) {
  if (player.bankroll >= BET_STEP) return false;
  player.bankroll += amount;
  player.debt += amount;
  return true;
}

/** Погасить долг из банка. Возвращает фактически уплаченную сумму. */
export function applyRepay(player, amount) {
  const pay = Math.max(0, Math.min(Math.floor(amount), player.bankroll, player.debt));
  if (pay <= 0) return 0;
  player.bankroll -= pay;
  player.debt -= pay;
  return pay;
}

/**
 * Обновить личную статистику после раунда.
 * result: { profit (чистый итог раунда), wagered (ставка раунда) , won:boolean }
 */
export function updateStats(player, result) {
  const s = player.stats;
  s.played += 1;
  s.net += result.profit;
  if (result.profit > 0) {
    s.won += 1;
    s.streak += 1;
    if (s.streak > s.bestStreak) s.bestStreak = s.streak;
    if (result.profit > s.best) s.best = result.profit;
  } else if (result.profit < 0) {
    s.streak = 0;
  }
  // при ничье (profit===0) серия не рвётся и не растёт
  return s;
}
