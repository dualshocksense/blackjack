// Хост стола: владеет состоянием движка, чатом, подключениями PeerJS,
// rate limit, таймерами и сохранением в localStorage.
// PeerJS берётся лениво из globalThis.Peer (модуль импортируется в Node без window).
// Разделённая логика: host/broadcast.js, host/chat.js, host/connections.js.

import {
  createGame, addPlayer, dispatch, tick,
  deserializeHost, recoverFromReload,
} from '../engine/round.js';
import {
  PEER_PREFIX, buildPeerOptions, withPeerServer, RATE_LIMITS,
} from './config.js';
import { sanitizeName, generateCode, normalizeCode, MSG } from './protocol.js';
import {
  defaultStorage, storageGet, storageRemove, storageSet,
  buildInviteUrl, repairSeatBetting, makeSafeCall,
} from './storage.js';
import { openPeerOnce, peerErrorMessage } from './peerUtils.js';
import { STATE_KEY, SECRETS_KEY, HOST_ID } from './host/constants.js';
import { createBroadcaster } from './host/broadcast.js';
import { createChatModule } from './host/chat.js';
import { createConnections } from './host/connections.js';

/**
 * @param {object} opts
 * @param {string} opts.name
 * @param {string} [opts.code]
 * @param {boolean} [opts.fresh] — игнорировать сохранение в localStorage
 * @param {Storage|null} [opts.storage]
 * @param {Array} [opts.iceConfig]
 * @param {Function} opts.onSnapshot
 * @param {Function} [opts.onEvents]
 * @param {Function} [opts.onPrivate]
 * @param {Function} [opts.onError]
 * @param {Function} [opts.onStatus]
 * @param {Function} [opts.onChat]
 */
export async function createHostTransport(opts = {}) {
  const {
    onSnapshot, onEvents, onPrivate, onError, onStatus, onChat,
  } = opts;
  const safeCall = makeSafeCall('host');
  const name = sanitizeName(opts.name);
  const storage = opts.storage !== undefined ? opts.storage : defaultStorage();
  const fresh = opts.fresh === true;

  const now = Date.now();
  const s = {
    storage,
    state: null,
    destroyed: false,
    seq: 0,
    chat: [],
    secrets: new Map(), // playerId -> token
    tokenToPlayer: new Map(), // token -> playerId
    disconnectedAt: new Map(), // playerId -> ts
    removalTimers: new Map(), // playerId -> timeout id
    conns: new Set(),
    byPlayer: new Map(), // playerId -> rec
    lastPrivateJson: new Map(), // playerId -> JSON last sent privateView
    lastHostPrivateJson: null,
    committing: false,
  };

  let initialEvents = [];
  let restored = false;

  if (!fresh) {
    const raw = storageGet(storage, STATE_KEY);
    if (raw) {
      try {
        s.state = deserializeHost(raw);
        restored = true;
      } catch (err) {
        console.error('[net:host] не удалось прочитать сохранение стола', err);
        s.state = null;
      }
    }
  }

  if (restored) {
    const rec = recoverFromReload(s.state, now);
    s.state = rec.state;
    initialEvents = rec.events.slice();
    if (!s.state.players[HOST_ID]) {
      const add = addPlayer(s.state, { id: HOST_ID, name, isHost: true }, { now });
      s.state = add.state;
      initialEvents.push(...add.events);
    } else {
      s.state.players[HOST_ID].name = name;
      s.state.players[HOST_ID].isHost = true;
    }
    s.state.players[HOST_ID].connected = true;
    repairSeatBetting(s.state, HOST_ID);
    // Восстановленные гости считаются отключёнными с этого момента: 60 секунд на переподключение по токену.
    for (const id of Object.keys(s.state.players)) {
      if (id !== HOST_ID && !s.state.players[id].connected) s.disconnectedAt.set(id, now);
    }
  } else {
    const startCode = normalizeCode(opts.code) || generateCode();
    s.state = createGame({ code: startCode, now });
    const add = addPlayer(s.state, { id: HOST_ID, name, isHost: true }, { now });
    s.state = add.state;
    initialEvents = add.events.slice();
  }

  // Секреты гостей живут отдельно от состояния движка и никогда не попадают в снимок.
  if (restored) {
    const rawSec = storageGet(storage, SECRETS_KEY);
    if (rawSec) {
      try {
        const parsed = JSON.parse(rawSec);
        if (parsed && typeof parsed === 'object') {
          for (const [pid, tok] of Object.entries(parsed)) {
            if (typeof tok === 'string' && tok.length >= 8 && s.state.players[pid]) {
              s.secrets.set(pid, tok);
              s.tokenToPlayer.set(tok, pid);
            }
          }
        }
      } catch { /* повреждённые секреты игнорируем */ }
    }
  } else {
    storageRemove(storage, SECRETS_KEY);
  }

  // ---------- модули ----------
  const ctx = {
    s, storage, name, safeCall, onSnapshot, onEvents, onPrivate, onError, onStatus, onChat,
    broadcaster: null, persistSecrets: null, trySend: null, broadcastChat: null, chat: null,
  };
  const broadcaster = createBroadcaster(ctx);
  ctx.broadcaster = broadcaster;
  ctx.persistSecrets = broadcaster.persistSecrets;
  ctx.trySend = broadcaster.trySend;
  ctx.broadcastChat = broadcaster.broadcastChat;
  const chat = createChatModule(ctx);
  ctx.chat = chat;
  const connections = createConnections(ctx);

  // ---------- Peer ----------
  const PeerCtor = globalThis.Peer;
  if (typeof PeerCtor !== 'function') {
    const message = 'Не удалось загрузить сетевой модуль PeerJS. Проверьте интернет или играйте одному.';
    safeCall(onError, { code: 'no-peer', message });
    throw new Error(message);
  }

  const peerOptions = withPeerServer(buildPeerOptions(opts.iceConfig));
  let code = normalizeCode(s.state.code) || generateCode();
  s.state.code = code;
  let peer = null;
  {
    const tried = [];
    let attemptCode = code;
    let opened = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const res = await openPeerOnce(PeerCtor, PEER_PREFIX + attemptCode, peerOptions);
      if (res.ok) { opened = res; code = attemptCode; break; }
      if (res.type === 'unavailable-id') {
        tried.push(attemptCode);
        do { attemptCode = generateCode(); } while (tried.includes(attemptCode) || attemptCode === code);
        continue;
      }
      const message = peerErrorMessage(res.type);
      safeCall(onError, { code: res.type || 'peer-error', message });
      throw new Error(message);
    }
    if (!opened) {
      const message = 'Не удалось открыть стол: не получилось подобрать свободный код. Попробуйте ещё раз.';
      safeCall(onError, { code: 'unavailable-id', message });
      throw new Error(message);
    }
    peer = opened.peer;
    s.state.code = code;
  }

  // ---------- peer события ----------
  peer.on('connection', connections.onIncomingConnection);

  peer.on('error', (err) => {
    if (s.destroyed) return;
    const type = (err && err.type) || 'error';
    if (type === 'unavailable-id') {
      safeCall(onError, { code: 'unavailable-id', message: 'Код стола уже занят. Перезагрузите страницу, чтобы получить новый код.' });
      return;
    }
    safeCall(onError, { code: type, message: peerErrorMessage(type) });
    safeCall(onStatus, 'reconnecting', { message: peerErrorMessage(type) });
  });

  peer.on('disconnected', () => {
    if (s.destroyed) return;
    safeCall(onStatus, 'reconnecting', { message: 'Связь с сервером PeerJS потеряна, переподключаемся…' });
    try { peer.reconnect(); } catch { /* ignore */ }
  });

  peer.on('open', () => {
    if (s.destroyed) return;
    safeCall(onStatus, 'connected', { code: s.state.code });
  });

  // ---------- локальный игрок-хост ----------
  function send(action) {
    if (s.destroyed) return;
    if (!action || typeof action !== 'object' || Array.isArray(action)) {
      safeCall(onError, { code: 'bad-message', message: 'Некорректное действие' });
      return;
    }
    let res;
    try {
      res = dispatch(s.state, { ...action, playerId: HOST_ID }, { now: Date.now() });
    } catch (err) {
      if (err && err.name === 'GameError') {
        safeCall(onError, { code: err.code || 'E_RULE', message: err.message });
      } else {
        console.error('[net:host] dispatch failed', err);
        safeCall(onError, { code: 'internal', message: 'Не удалось выполнить действие. Попробуйте ещё раз.' });
      }
      return;
    }
    s.state = res.state;
    broadcaster.broadcast(res.events);
  }

  // ---------- старт ----------
  broadcaster.persist();
  broadcaster.persistSecrets();
  // первичный снимок и приватный вид — синхронно до возврата транспорта
  broadcaster.broadcast(initialEvents);
  safeCall(onStatus, 'connected', { code: s.state.code });

  // Восстановленные гости считаются отключёнными: 60 секунд на переподключение по токену.
  if (restored) {
    for (const id of Object.keys(s.state.players)) {
      if (id !== HOST_ID && !s.state.players[id].connected) connections.scheduleRemoval(id);
    }
  }

  // ---------- таймер ----------
  const tickTimer = setInterval(() => {
    if (s.destroyed) return;
    try {
      const res = tick(s.state, Date.now());
      if (res.events && res.events.length) {
        s.state = res.state;
        broadcaster.broadcast(res.events);
      } else if (s.state.shoe && s.state.shoe.hash === null) {
        broadcaster.scheduleCommit();
      }
    } catch (err) {
      console.error('[net:host] tick failed', err);
    }
  }, RATE_LIMITS.tickMs);
  if (tickTimer && typeof tickTimer.unref === 'function') tickTimer.unref();

  // ---------- destroy ----------
  function destroy() {
    if (s.destroyed) return;
    broadcaster.persist();
    broadcaster.persistSecrets();
    for (const rec of [...s.conns]) {
      if (rec.bound && !rec.closed) broadcaster.trySend(rec, { t: MSG.HOST_SHUTDOWN });
    }
    s.destroyed = true;
    clearInterval(tickTimer);
    for (const t of s.removalTimers.values()) clearTimeout(t);
    s.removalTimers.clear();
    connections.destroyConns();
    try { peer.removeAllListeners?.(); } catch { /* ignore */ }
    try { peer.destroy(); } catch { /* ignore */ }
    safeCall(onStatus, 'closed', { code: s.state.code });
  }

  const inviteUrl = buildInviteUrl(code);

  return {
    mode: 'host',
    playerId: HOST_ID,
    code,
    name,
    inviteUrl,
    send,
    chat: chat.hostChat,
    react: chat.hostReact,
    destroy,
  };
}