// Общие помощники сетевых модулей: localStorage, ссылка-приглашение
// и восстановление мест после переподключения.

/** Колбэк-обёртка с единым префиксом лога '[net:<tag>] callback error'. */
export function makeSafeCall(tag) {
  return function safeCall(fn, ...args) {
    if (typeof fn !== 'function') return;
    try { fn(...args); } catch (err) { console.error('[net:' + tag + '] callback error', err); }
  };
}

export function defaultStorage() {
  try {
    const s = globalThis.localStorage;
    if (s && typeof s.getItem === 'function' && typeof s.setItem === 'function') return s;
  } catch { /* localStorage недоступен */ }
  return null;
}

export function storageGet(storage, key) {
  if (!storage) return null;
  try { return storage.getItem(key); } catch { return null; }
}

export function storageSet(storage, key, value) {
  if (!storage) return;
  try { storage.setItem(key, value); } catch { /* переполнение квоты игнорируем */ }
}

export function storageRemove(storage, key) {
  if (!storage) return;
  try { storage.removeItem(key); } catch { /* ignore */ }
}

export function buildInviteUrl(code) {
  const loc = globalThis.location;
  if (!loc) return '?room=' + code;
  const origin = loc.origin || ((loc.protocol || 'https:') + '//' + (loc.host || ''));
  return origin + (loc.pathname || '/') + '?room=' + encodeURIComponent(code);
}

/** Чинит пропуск хода после переподключения в фазе ставок (движок ставит skipped отключённым). */
export function repairSeatBetting(state, id) {
  const p = state.players[id];
  const pd = state.pending[id];
  if (!p || !pd) return false;
  if (state.phase === 'betting' && pd.skipped && !pd.main && p.bankroll >= state.config.minBet) {
    pd.skipped = false;
    pd.ready = false;
    return true;
  }
  return false;
}