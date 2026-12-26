// Соединения гостей: рукопожатие с токеном, приватное приветствие,
// incoming-сообщения, отключение и 60-секундное окно удаления места.

import {
  addPlayer, setConnected, removePlayer, dispatch, privateView,
} from '../../engine/round.js';
import {
  PROTOCOL_VERSION, MSG, validateClientMessage,
  randomPlayerId, randomToken,
  RateLimiter, SlidingWindowLimiter, ChatRateLimiter,
} from '../protocol.js';
import { RATE_LIMITS, CHAT_LIMITS } from '../config.js';
import { repairSeatBetting } from '../storage.js';
import { HOST_ID } from './constants.js';

export function createConnections(ctx) {
  const { s } = ctx;
  const broadcaster = ctx.broadcaster;
  const persistSecrets = ctx.persistSecrets;

  let connCounter = 0;

  function bindConn(rec, playerId) {
    rec.bound = true;
    rec.playerId = playerId;
    s.byPlayer.set(playerId, rec);
  }

  function closeConn(rec, replaced = false) {
    if (!rec || rec.closed) return;
    rec.closed = true;
    if (rec.replaced !== undefined) rec.replaced = replaced;
    if (rec.helloTimer) { clearTimeout(rec.helloTimer); rec.helloTimer = null; }
    s.conns.delete(rec);
    if (rec.bound && s.byPlayer.get(rec.playerId) === rec) {
      if (!replaced) s.byPlayer.delete(rec.playerId);
    }
    try { rec.conn.close(); } catch { /* ignore */ }
  }

  function clearRemoval(playerId) {
    const t = s.removalTimers.get(playerId);
    if (t) { clearTimeout(t); s.removalTimers.delete(playerId); }
  }

  function scheduleRemoval(playerId) {
    clearRemoval(playerId);
    const t = setTimeout(() => {
      s.removalTimers.delete(playerId);
      if (s.destroyed) return;
      if (s.byPlayer.has(playerId)) return;
      const p = s.state.players[playerId];
      if (p && p.connected) return;
      const res = removePlayer(s.state, playerId);
      s.state = res.state;
      s.disconnectedAt.delete(playerId);
      if (s.secrets.has(playerId)) {
        const tok = s.secrets.get(playerId);
        s.secrets.delete(playerId);
        s.tokenToPlayer.delete(tok);
        persistSecrets();
      }
      broadcaster.broadcast(res.events);
    }, RATE_LIMITS.reconnectWindowMs);
    if (t && typeof t.unref === 'function') t.unref();
    s.removalTimers.set(playerId, t);
  }

  function handleDisconnect(playerId) {
    const p = s.state.players[playerId];
    if (!p) return;
    const res = setConnected(s.state, playerId, false);
    s.state = res.state;
    s.disconnectedAt.set(playerId, Date.now());
    broadcaster.broadcast(res.events);
    scheduleRemoval(playerId);
  }

  function forgetSecret(playerId) {
    const tok = s.secrets.get(playerId);
    if (tok !== undefined) {
      s.secrets.delete(playerId);
      s.tokenToPlayer.delete(tok);
      persistSecrets();
    }
  }

  function onConnClose(rec) {
    if (rec.closed) return;
    closeConn(rec);
    if (s.destroyed) return;
    if (rec.bound && s.byPlayer.get(rec.playerId) === undefined) {
      // Соединение было активным для игрока — игрок отключился.
      if (!rec.replaced && s.state.players[rec.playerId]) handleDisconnect(rec.playerId);
    }
  }

  function sendWelcome(rec, playerId, token, resumed) {
    const welcomeSeq = s.seq;
    const snap = broadcaster.buildSnapshot(welcomeSeq);
    const view = privateView(s.state, playerId);
    s.lastPrivateJson.set(playerId, JSON.stringify(view));
    const p = s.state.players[playerId];
    broadcaster.trySend(rec, {
      t: MSG.WELCOME,
      v: PROTOCOL_VERSION,
      playerId,
      token,
      seq: welcomeSeq,
      state: snap,
      private: view,
      chat: s.chat.slice(),
      serverNow: Date.now(),
      seat: p ? p.seat : null,
      hostName: (s.state.players[HOST_ID] && s.state.players[HOST_ID].name) || ctx.name,
      resumed: !!resumed,
      code: s.state.code,
    });
  }

  function handleHello(rec, msg) {
    const helloName = msg.name;
    const token = msg.token || null;
    const ts = Date.now();
    if (rec.helloTimer) { clearTimeout(rec.helloTimer); rec.helloTimer = null; }

    if (token) {
      const pid = s.tokenToPlayer.get(token);
      if (pid && s.secrets.get(pid) === token && s.state.players[pid]) {
        const p = s.state.players[pid];
        if (!p.connected) {
          const since = s.disconnectedAt.get(pid);
          if (since !== undefined && ts - since <= RATE_LIMITS.reconnectWindowMs) {
            const old = s.byPlayer.get(pid);
            if (old && old !== rec) {
              old.replaced = true;
              closeConn(old, true);
            }
            const res = setConnected(s.state, pid, true);
            s.state = res.state;
            repairSeatBetting(s.state, pid);
            clearRemoval(pid);
            s.disconnectedAt.delete(pid);
            bindConn(rec, pid);
            sendWelcome(rec, pid, token, true);
            broadcaster.broadcast(res.events);
            return;
          }
          // окно переподключения истекло — токен больше не действует
          forgetSecret(pid);
        } else {
          // уже подключён: заменяем старое соединение
          const old = s.byPlayer.get(pid);
          if (old && old !== rec) {
            old.replaced = true;
            closeConn(old, true);
          }
          bindConn(rec, pid);
          sendWelcome(rec, pid, token, true);
          broadcaster.broadcast([]);
          return;
        }
      }
    }

    // новый игрок
    let pid;
    do { pid = randomPlayerId(); } while (s.state.players[pid] || s.secrets.has(pid));
    const tok = randomToken(16);
    const res = addPlayer(s.state, { id: pid, name: helloName }, { now: ts });
    s.state = res.state;
    s.secrets.set(pid, tok);
    s.tokenToPlayer.set(tok, pid);
    persistSecrets();
    if (s.byPlayer.has(pid)) {
      const old = s.byPlayer.get(pid);
      if (old) closeConn(old, true);
    }
    bindConn(rec, pid);
    sendWelcome(rec, pid, tok, false);
    broadcaster.broadcast(res.events);
  }

  function handleGuestAction(rec, msg) {
    if (msg.a.type === 'start' && rec.playerId !== HOST_ID) {
      broadcaster.trySend(rec, { t: MSG.ERROR, id: msg.id, code: 'E_HOST', message: 'Начать игру может только ведущий.' });
      return;
    }
    let res;
    try {
      res = dispatch(s.state, { ...msg.a, playerId: rec.playerId }, { now: Date.now() });
    } catch (err) {
      if (err && err.name === 'GameError') {
        broadcaster.trySend(rec, { t: MSG.ERROR, id: msg.id, code: err.code || 'E_RULE', message: err.message });
      } else {
        console.error('[net:host] dispatch failed', err);
        broadcaster.trySend(rec, { t: MSG.ERROR, id: msg.id, code: 'internal', message: 'Не удалось выполнить действие. Попробуйте ещё раз.' });
      }
      return;
    }
    s.state = res.state;
    broadcaster.broadcast(res.events);
  }

  function onConnData(rec, raw) {
    if (s.destroyed || rec.closed) return;
    const ts = Date.now();

    if (!rec.spam.allow(ts)) {
      broadcaster.trySend(rec, { t: MSG.ERROR, code: 'rate-limit', message: 'Слишком много сообщений. Соединение закрыто.' });
      // отдаём шанс отправить ошибку, затем закрываем
      setTimeout(() => { if (!s.destroyed) closeConn(rec); }, 50);
      return;
    }
    if (!rec.limiter.allow(ts)) {
      broadcaster.trySend(rec, { t: MSG.ERROR, code: 'rate-limit', message: 'Слишком часто. Немного подождите.' });
      return;
    }

    const checked = validateClientMessage(raw);
    if (!checked.ok) {
      broadcaster.trySend(rec, { t: MSG.ERROR, code: checked.error.code, message: checked.error.message });
      return;
    }
    const msg = checked.msg;

    if (msg.t === MSG.PING) {
      broadcaster.trySend(rec, { t: MSG.PONG, ts: msg.ts });
      return;
    }

    if (!rec.bound) {
      if (msg.t === MSG.HELLO) { handleHello(rec, msg); return; }
      broadcaster.trySend(rec, { t: MSG.ERROR, code: 'no-hello', message: 'Сначала представьтесь.' });
      return;
    }

    switch (msg.t) {
      case MSG.ACTION: handleGuestAction(rec, msg); break;
      case MSG.CHAT: ctx.chat.handleGuestChat(rec, msg); break;
      case MSG.REACTION: ctx.chat.handleGuestReaction(rec, msg); break;
      case MSG.BYE:
        if (rec.helloTimer) { clearTimeout(rec.helloTimer); rec.helloTimer = null; }
        // намеренный выход: сразу отключаем и запускаем 60-секундный таймер удаления
        closeConn(rec);
        if (rec.playerId && !s.byPlayer.has(rec.playerId) && s.state.players[rec.playerId]) {
          handleDisconnect(rec.playerId);
        }
        break;
      default:
        broadcaster.trySend(rec, { t: MSG.ERROR, code: 'bad-message', message: 'Неожиданное сообщение' });
        break;
    }
  }

  function onIncomingConnection(conn) {
    if (s.destroyed) { try { conn.close(); } catch { /* ignore */ } return; }
    connCounter++;
    const rec = {
      id: connCounter,
      conn,
      bound: false,
      playerId: null,
      closed: false,
      replaced: false,
      limiter: new RateLimiter({ capacity: RATE_LIMITS.capacity, refillPerSec: RATE_LIMITS.refillPerSec }),
      spam: new SlidingWindowLimiter({ limit: RATE_LIMITS.spamMessages, windowMs: RATE_LIMITS.spamWindowMs }),
      chatLimiter: new ChatRateLimiter({ limit: CHAT_LIMITS.messages, windowMs: CHAT_LIMITS.windowMs }),
      helloTimer: null,
    };
    s.conns.add(rec);
    rec.helloTimer = setTimeout(() => {
      rec.helloTimer = null;
      if (!rec.bound && !rec.closed) closeConn(rec);
    }, RATE_LIMITS.helloTimeoutMs);
    if (rec.helloTimer && typeof rec.helloTimer.unref === 'function') rec.helloTimer.unref();

    conn.on('data', (data) => onConnData(rec, data));
    conn.on('close', () => onConnClose(rec));
    conn.on('error', () => onConnClose(rec));
  }

  function destroyConns() {
    for (const rec of [...s.conns]) {
      if (rec.helloTimer) clearTimeout(rec.helloTimer);
      rec.closed = true;
      try { rec.conn.close(); } catch { /* ignore */ }
    }
    s.conns.clear();
    s.byPlayer.clear();
  }

  return {
    onIncomingConnection,
    handleDisconnect,
    scheduleRemoval,
    destroyConns,
    persistSecrets,
  };
}