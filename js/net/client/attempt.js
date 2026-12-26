// Одна попытка подключения клиента к хосту: новый Peer, DataConnection,
// hello-сообщение и ожидание приветствия либо таймаут/ошибки.

import { PEER_PREFIX } from '../config.js';
import { PROTOCOL_VERSION, MSG } from '../protocol.js';

export const P2P_MESSAGE = 'Не удалось установить соединение с ведущим. P2P-соединение блокируется вашей сетью — попробуйте другую сеть или мобильный интернет.';

function detach(conn, peer) {
  if (conn) {
    try { conn.removeAllListeners?.(); } catch { /* ignore */ }
    try { conn.close(); } catch { /* ignore */ }
  }
  if (peer) {
    try { peer.removeAllListeners?.(); } catch { /* ignore */ }
    try { peer.destroy(); } catch { /* ignore */ }
  }
}

export function createAttemptRunner(ctx) {
  const { s } = ctx;
  const safeCall = ctx.safeCall;

  function closeActiveSocket() {
    s.generation++;
    const c = s.activeConn;
    const p = s.activePeer;
    s.activeGen = 0;
    s.activeConn = null;
    s.activePeer = null;
    s.activeReady = false;
    s.buffered = [];
    detach(c, p);
  }

  function startAttempt(timeoutMs) {
    return new Promise((resolve) => {
      const gen = ++s.generation;
      let settled = false;
      let conn = null;
      let peer = null;

      function finish(res) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (s.pending && s.pending.gen === gen) s.pending = null;
        if (!res.ok) {
          detach(conn, peer);
          if (s.activeGen === gen) { s.activeGen = 0; s.activeConn = null; s.activePeer = null; }
        } else {
          s.activeGen = gen;
          s.activePeer = peer;
          s.activeConn = conn;
          s.activeReady = false;
          s.buffered = [];
        }
        resolve(res);
      }

      function fail(reason, extra) {
        finish({ ok: false, reason, ...(extra || {}) });
      }

      const timer = setTimeout(() => fail('timeout'), Math.max(1, timeoutMs));
      if (timer && typeof timer.unref === 'function') timer.unref();
      s.pending = { gen, finish };

      function handleData(data) {
        if (gen !== s.generation) return;
        if (!settled) {
          if (data && typeof data === 'object' && data.t === MSG.WELCOME) {
            finish({ ok: true, msg: data });
          }
          return;
        }
        if (gen !== s.activeGen) return;
        ctx.processActiveData(data);
      }

      function handleClose() {
        if (gen !== s.generation) return;
        if (!settled) { fail('close'); return; }
        if (gen !== s.activeGen) return;
        ctx.onConnectionLost();
      }

      function handleConnError(err) {
        if (gen !== s.generation) return;
        const type = (err && err.type) || 'webrtc';
        if (!settled) { fail('error', { type }); return; }
        if (gen !== s.activeGen) return;
        ctx.onConnectionLost();
      }

      function handlePeerError(err) {
        if (gen !== s.generation) return;
        const type = (err && err.type) || 'peer-error';
        if (!settled) {
          if (type === 'peer-unavailable') fail('peer-unavailable', { type });
          else fail('error', { type });
          return;
        }
        if (gen !== s.activeGen) return;
        if (type === 'peer-unavailable') { ctx.onConnectionLost(); return; }
        safeCall(ctx.onError, { code: type, message: P2P_MESSAGE });
      }

      function handlePeerDisconnected() {
        if (gen !== s.generation) return;
        // Сигнальный сервер отвалился; P2P-канал может продолжать работать.
        try { peer.reconnect(); } catch { /* ignore */ }
      }

      try {
        peer = new ctx.PeerCtor(ctx.peerOptions);
      } catch (err) {
        finish({ ok: false, reason: 'error', type: 'webrtc' });
        return;
      }

      peer.on('open', () => {
        if (gen !== s.generation || settled) return;
        try {
          conn = peer.connect(PEER_PREFIX + ctx.code, { reliable: true, serialization: 'json' });
        } catch (err) {
          fail('error', { type: 'webrtc' });
          return;
        }
        conn.on('open', () => {
          if (gen !== s.generation || settled) return;
          const hello = { t: MSG.HELLO, v: PROTOCOL_VERSION, name: ctx.name };
          if (s.token) hello.token = s.token;
          try { conn.send(hello); } catch (err) { fail('error', { type: 'webrtc' }); }
        });
        conn.on('data', handleData);
        conn.on('close', handleClose);
        conn.on('error', handleConnError);
      });
      peer.on('error', handlePeerError);
      peer.on('disconnected', handlePeerDisconnected);
      peer.on('close', () => {
        if (gen !== s.generation) return;
        if (!settled) fail('close');
        else if (gen === s.activeGen) ctx.onConnectionLost();
      });
    });
  }

  return { startAttempt, closeActiveSocket };
}