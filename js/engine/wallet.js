// Возврат фишек: основные ставки, побочные и ставки «за спиной».
export function ownBehindTotal(state, id) {
  let sum = 0;
  for (const t of Object.keys(state.behindPending)) {
    for (const b of state.behindPending[t]) if (b.fromId === id) sum += b.amount;
  }
  return sum;
}

export function refundOwnBehind(state, id) {
  const p = state.players[id];
  if (!p) return 0;
  let sum = 0;
  for (const t of Object.keys(state.behindPending)) {
    const arr = state.behindPending[t];
    for (const b of arr) if (b.fromId === id) { sum += b.amount; p.bankroll += b.amount; }
    state.behindPending[t] = arr.filter((b) => b.fromId !== id);
  }
  return sum;
}

export function refundIncomingBehind(state, targetId) {
  const arr = state.behindPending[targetId] || [];
  for (const b of arr) { const bp = state.players[b.fromId]; if (bp) bp.bankroll += b.amount; }
  delete state.behindPending[targetId];
  return arr;
}

export function refundMain(state, id) {
  const p = state.players[id];
  const pd = state.pending[id];
  if (!p || !pd) return 0;
  const sum = pd.main + pd.pp + pd.p3;
  p.bankroll += sum;
  pd.main = 0; pd.pp = 0; pd.p3 = 0; pd.stack = [];
  return sum;
}

export function clampSides(state, id) {
  const p = state.players[id];
  const pd = state.pending[id];
  if (!p || !pd) return;
  for (const k of ['pp', 'p3']) {
    if (pd[k] > pd.main) { const d = pd[k] - pd.main; pd[k] = pd.main; p.bankroll += d; }
  }
}