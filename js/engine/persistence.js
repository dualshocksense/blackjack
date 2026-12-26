// Сохранение состояния стола и восстановление после перезагрузки хоста.
import { emit } from './state.js';
import { refundMain, refundOwnBehind } from './wallet.js';
import { beginBetting } from './betting.js';

export function serializeHost(state) {
  return JSON.stringify(state);
}

export function deserializeHost(json) {
  const s = typeof json === 'string' ? JSON.parse(json) : json;
  if (!s || s.v !== 1 || typeof s.phase !== 'string' || !s.players) throw new Error('Некорректное сохранение стола');
  return s;
}

/**
 * Восстановление после перезагрузки хоста: незаконченный раунд отменяется,
 * все ставки возвращаются игрокам, стол переходит в фазу betting.
 */
export function recoverFromReload(state, now = Date.now()) {
  const s = structuredClone(state);
  const events = [];
  // 1) незакрытые ставки в фазе betting
  for (const id of Object.keys(s.pending || {})) refundMain(s, id);
  for (const id of Object.keys(s.players)) refundOwnBehind(s, id);
  s.behindPending = {};
  s.pending = {};
  // 2) активный раунд
  if (s.round) {
    if (['dealing', 'insurance', 'turns', 'dealer'].includes(s.phase)) {
      for (const id of s.round.participants) {
        const p = s.players[id];
        const pr = s.round.players[id];
        if (!p || !pr) continue;
        if (pr.insurance > 0) p.bankroll += pr.insurance;
        p.bankroll += (pr.sideBets?.pp || 0) + (pr.sideBets?.p3 || 0);
        for (const hand of pr.hands) {
          p.bankroll += hand.bet;
          for (const b of hand.behind) { const bp = s.players[b.fromId]; if (bp) bp.bankroll += b.amount; }
        }
      }
    }
    s.round = null;
  }
  s.settleInfo = null;
  // 3) все считаются отключёнными до переподключения
  for (const p of Object.values(s.players)) p.connected = false;
  if (s.phase !== 'lobby') {
    beginBetting(s, now, events);
    emit(events, { type: 'recovered' });
  }
  return { state: s, events };
}