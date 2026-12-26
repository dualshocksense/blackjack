// Клиент (гость) стола: подключается к хосту через PeerJS, шлёт намерения,
// принимает снимки/события/приватный вид/чат, переподключается по токену.
// PeerJS берётся лениво из globalThis.Peer (модуль импортируется в Node без window).
// Разделённая логика: client/ingest.js (приём и приветствие), client/attempt.js (одна попытка).

import {
  buildPeerOptions, withPeerServer, CLIENT_LIMITS, REACTIONS,
} from './config.js';
import { MSG, sanitizeName, sanitizeChat, normalizeCode } from './protocol.js';
import {
  defaultStorage, storageGet, storageSet, makeSafeCall,
} from './storage.js';
import { createIngest } from './client/ingest.js';
import { createAttemptRunner, P2P_MESSAGE } from './client/attempt.js';

const TIMEOUT_MESSAGE = 'Не удалось связаться с ведущим. Возможно, сеть блокирует P2P-соединение. Попробуйте другую сеть или мобильный интернет.';
const OFFLINE_MESSAGE = 'Связь с ведущим потеряна, переподключаемся…';

/**
 * @param {object} opts
 * @param {string} opts.code — код комнаты
 * @param {string} opts.name
 * @param {string} [opts.token]
 * @param {Storage|null} [opts.storage]
 * @param {Array} [opts.iceConfig]
 * @param {Function} opts.onSnapshot
 * @param {Function} [opts.onEvents]
 * @param {Function} [opts.onPrivate]
 * @param {Function} [opts.onError]
 * @param {Function} [opts.onStatus]
 * @param {Function} [opts.onChat]
 */
export async function createClientTransport(opts = {}) {
  const {
    onSnapshot, onEvents, onPrivate, onError, onStatus, onChat,
  } = opts;
  const safeCall = makeSafeCall('client');
  const code = normalizeCode(opts.code);
  if (!code) throw new Error('Не указан код стола. Проверьте код приглашения.');
  const name = sanitizeName(opts.name);
  const storage = opts.storage !== undefined ? opts.storage : defaultStorage();
  const tokenKey = 'bj_token_' + code;
  const peerOptions = withPeerServer(buildPeerOptions(opts.iceConfig));
  const PeerCtor = globalThis.Peer;

  if (typeof PeerCtor !== 'function') {
    const message = 'Не удалось загрузить сетевой модуль PeerJS. Проверьте интернет или играйте одному.';
    safeCall(onError, { code: 'no-peer', message });
    throw new Error(message);
  }

  const s = {
    destroyed: false,
    finished: false, // терминальное состояние: not-found / rejected / исчерпаны попытки
    status: 'connecting',
    generation: 0,
    pending: null, // { gen, finish } — идёт рукопожатие
    activeGen: 0,
    activeConn: null,
    activePeer: null,
    activeReady: false,
    buffered: [],
    lastSeq: -1,
    lastEventsSeq: -1,
    lastChatJson: null,
    lastPrivateJson: null,
    chat: [],
    timeOffset: 0,
    runToken: 0,
    msgCounter: 0,
    playerId: '',
    token: typeof opts.token === 'string' && opts.token ? opts.token : (storageGet(storage, tokenKey) || null),
  };

  const waiters = new Set();
  const ctx = {
    s, code, name, peerOptions, PeerCtor, storage, tokenKey, safeCall,
    onSnapshot, onEvents, onPrivate, onError, onStatus, onChat,
    setStatus: null, onConnectionLost: null, processActiveData: null,
    transport: null,
  };

  const ingest = createIngest(ctx);
  const attempt = createAttemptRunner(ctx);
  ctx.processActiveData = ingest.processActiveData;
  ctx.onConnectionLost = onConnectionLost;
  ctx.setStatus = setStatus;

  function setStatus(next, info) {
    s.status = next;
    safeCall(onStatus, next, info || {});
  }

  function wait(ms) {
    return new Promise((resolve) => {
      const entry = { resolve, timer: null };
      entry.timer = setTimeout(() => {
        waiters.delete(entry);
        resolve();
      }, Math.max(0, ms));
      waiters.add(entry);
    });
  }

  function cancelWaiters() {
    for (const w of [...waiters]) {
      clearTimeout(w.timer);
      waiters.delete(w);
      w.resolve();
    }
  }

  /* ======================= потеря связи / переподключение ======================= */

  function onConnectionLost() {
    if (s.destroyed || s.finished) return;
    attempt.closeActiveSocket();
    s.runToken++;
    setStatus('host-lost', { message: 'Связь с ведущим потеряна. Ждём ведущего…' });
    runReconnect().catch((err) => console.error('[net:client] reconnect failed', err));
  }

  async function runReconnect() {
    const myRun = ++s.runToken;
    let netReported = false;
    for (let attemptNo = 1; attemptNo <= CLIENT_LIMITS.reconnectAttempts; attemptNo++) {
      if (s.destroyed || s.finished || myRun !== s.runToken) return;
      setStatus('reconnecting', { attempt: attemptNo, message: 'Переподключаемся к ведущему…' });
      await wait(CLIENT_LIMITS.reconnectDelayMs);
      if (s.destroyed || s.finished || myRun !== s.runToken) return;
      const res = await attempt.startAttempt(CLIENT_LIMITS.attemptTimeoutMs);
      if (s.destroyed || s.finished || myRun !== s.runToken) {
        if (res.ok) attempt.closeActiveSocket();
        return;
      }
      if (res.ok) {
        ingest.handleWelcome(res.msg, true);
        return;
      }
      if (res.reason === 'error' && !netReported) {
        netReported = true;
        safeCall(onError, { code: res.type || 'network', message: P2P_MESSAGE });
      }
    }
    if (s.destroyed || s.finished || myRun !== s.runToken) return;
    attempt.closeActiveSocket();
    s.finished = true;
    const message = 'Не удалось восстановить связь с ведущим. Возможно, стол закрыт.';
    setStatus('host-lost', { message });
    safeCall(onError, { code: 'host-lost', message });
  }

  /* ======================= первичное подключение ======================= */

  function failInitialTimeout() {
    attempt.closeActiveSocket();
    s.finished = true;
    setStatus('not-found', { code: 'timeout' });
    safeCall(onError, { code: 'timeout', message: TIMEOUT_MESSAGE });
  }

  function failNotFound() {
    attempt.closeActiveSocket();
    s.finished = true;
    const message = `Стол с кодом ${code} не найден. Проверьте код приглашения.`;
    setStatus('not-found', { code: 'not-found' });
    safeCall(onError, { code: 'not-found', message });
  }

  function failRejected(type) {
    attempt.closeActiveSocket();
    s.finished = true;
    setStatus('rejected', { code: type || 'webrtc', message: P2P_MESSAGE });
  }

  async function runInitial() {
    const deadline = Date.now() + CLIENT_LIMITS.connectTimeoutMs;
    let unavailable = 0;
    let errors = 0;
    let netReported = false;
    while (!s.destroyed && !s.finished) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) { failInitialTimeout(); return; }
      const res = await attempt.startAttempt(remaining);
      if (s.destroyed) {
        if (res.ok) attempt.closeActiveSocket();
        return;
      }
      if (s.finished) {
        if (res.ok) attempt.closeActiveSocket();
        return;
      }
      if (res.ok) { ingest.handleWelcome(res.msg, false); return; }
      if (res.reason === 'timeout') { failInitialTimeout(); return; }
      if (res.reason === 'peer-unavailable') {
        unavailable++;
        if (unavailable > CLIENT_LIMITS.retryUnavailableAttempts) { failNotFound(); return; }
        await wait(CLIENT_LIMITS.retryDelayMs);
        continue;
      }
      // ошибка сети/WebRTC или закрытие до приветствия
      if (!netReported) {
        netReported = true;
        safeCall(onError, { code: res.type || 'network', message: P2P_MESSAGE });
      }
      errors++;
      if (errors >= 3) { failRejected(res.type); return; }
      await wait(CLIENT_LIMITS.retryDelayMs);
    }
  }

  /* ======================= исходящие ======================= */

  function canSend() {
    if (s.destroyed || s.finished) {
      safeCall(onError, { code: 'closed', message: 'Соединение закрыто. Войдите в стол заново.' });
      return false;
    }
    if (!s.activeConn || s.activeConn.open === false || s.status !== 'connected') {
      safeCall(onError, { code: 'offline', message: OFFLINE_MESSAGE });
      return false;
    }
    return true;
  }

  function send(action) {
    if (!canSend()) return;
    if (!action || typeof action !== 'object' || Array.isArray(action)) {
      safeCall(onError, { code: 'bad-message', message: 'Некорректное действие' });
      return;
    }
    try {
      s.msgCounter++;
      s.activeConn.send({ t: MSG.ACTION, id: s.msgCounter, a: action });
    } catch (err) {
      safeCall(onError, { code: 'offline', message: OFFLINE_MESSAGE });
    }
  }

  function sendChat(text) {
    if (!canSend()) return;
    const clean = sanitizeChat(text);
    if (!clean) return;
    try {
      s.msgCounter++;
      s.activeConn.send({ t: MSG.CHAT, id: s.msgCounter, text: clean });
    } catch (err) {
      safeCall(onError, { code: 'offline', message: OFFLINE_MESSAGE });
    }
  }

  function sendReact(reaction, toPlayerId) {
    if (!canSend()) return;
    if (typeof reaction !== 'string' || !REACTIONS.includes(reaction)) {
      safeCall(onError, { code: 'bad-message', message: 'Неизвестная реакция' });
      return;
    }
    try {
      s.msgCounter++;
      s.activeConn.send({
        t: MSG.REACTION,
        id: s.msgCounter,
        reaction,
        to: typeof toPlayerId === 'string' ? toPlayerId : null,
      });
    } catch (err) {
      safeCall(onError, { code: 'offline', message: OFFLINE_MESSAGE });
    }
  }

  function destroy() {
    if (s.destroyed) return;
    s.destroyed = true;
    s.finished = true;
    s.runToken++;
    s.generation++;
    cancelWaiters();
    if (s.pending) {
      const p = s.pending;
      s.pending = null;
      try { p.finish({ ok: false, reason: 'cancelled' }); } catch { /* ignore */ }
    }
    attempt.closeActiveSocket();
    setStatus('closed', {});
  }

  const transport = {
    mode: 'client',
    playerId: '',
    code,
    name,
    get state() { return s.status; },
    send,
    chat: sendChat,
    react: sendReact,
    destroy,
  };
  ctx.transport = transport;

  setStatus('connecting', { code, message: 'Подключаемся к столу…' });
  runInitial().catch((err) => console.error('[net:client] initial connect failed', err));
  return transport;
}