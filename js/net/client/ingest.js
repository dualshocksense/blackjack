// Приём данных от хоста: снимки, события, приватный вид, чат, ошибки,
// приветствие и перевод серверного времени в местное.

import { MSG } from '../protocol.js';
import { storageSet } from '../storage.js';

/* ======================= перевод времени ======================= */

export function translateSnapshot(raw, seqVal, offset) {
  const s = structuredClone(raw);
  if (typeof s.phaseEndsAt === 'number' && s.phaseEndsAt) s.phaseEndsAt += offset;
  if (typeof s.phaseStartedAt === 'number' && s.phaseStartedAt) s.phaseStartedAt += offset;
  if (s.round) {
    if (typeof s.round.turnStartedAt === 'number' && s.round.turnStartedAt) s.round.turnStartedAt += offset;
    if (typeof s.round.startedAt === 'number' && s.round.startedAt) s.round.startedAt += offset;
  }
  s.seq = seqVal;
  s.serverNow = Date.now();
  return s;
}

export function translatePrivate(view, offset) {
  if (!view || typeof view !== 'object') return view;
  const v = structuredClone(view);
  if (v.peek && typeof v.peek.endsAt === 'number' && v.peek.endsAt) v.peek.endsAt += offset;
  return v;
}

/* ======================= приём после подключения ======================= */

export function createIngest(ctx) {
  const { s } = ctx;
  const safeCall = ctx.safeCall;

  function processActiveData(data) {
    if (!data || typeof data !== 'object') return;
    if (!s.activeReady) { s.buffered.push(data); return; }
    const t = data.t;

    if (t === MSG.STATE) {
      const seqVal = Number(data.seq);
      if (!Number.isFinite(seqVal) || !data.state || typeof data.state !== 'object') return;
      if (seqVal < s.lastSeq) return;
      s.lastSeq = seqVal;
      if (typeof data.serverNow === 'number') s.timeOffset = Date.now() - data.serverNow;
      const snap = translateSnapshot(data.state, seqVal, s.timeOffset);
      safeCall(ctx.onSnapshot, snap, { seq: seqVal, mode: 'client' });
      return;
    }

    if (t === MSG.EVENTS) {
      const seqVal = Number(data.seq);
      if (!Number.isFinite(seqVal) || !Array.isArray(data.events)) return;
      if (seqVal <= s.lastEventsSeq) return;
      if (seqVal < s.lastSeq) return;
      s.lastEventsSeq = seqVal;
      if (data.events.length) safeCall(ctx.onEvents, data.events.slice(), { seq: seqVal, mode: 'client' });
      return;
    }

    if (t === MSG.PRIVATE) {
      const seqVal = Number(data.seq);
      if (Number.isFinite(seqVal) && seqVal < s.lastSeq) return;
      const view = translatePrivate(data.view, s.timeOffset);
      if (view == null) return;
      const j = JSON.stringify(view);
      if (j === s.lastPrivateJson) return;
      s.lastPrivateJson = j;
      safeCall(ctx.onPrivate, view, { seq: Number.isFinite(seqVal) ? seqVal : s.lastSeq, mode: 'client' });
      return;
    }

    if (t === MSG.CHAT) {
      const seqVal = Number(data.seq);
      if (Number.isFinite(seqVal) && seqVal < s.lastSeq) return;
      if (!Array.isArray(data.chat)) return;
      const j = JSON.stringify(data.chat);
      if (j === s.lastChatJson) return;
      s.lastChatJson = j;
      s.chat = data.chat.slice();
      safeCall(ctx.onChat, s.chat.slice());
      return;
    }

    if (t === MSG.ERROR) {
      const err = {
        code: typeof data.code === 'string' ? data.code : 'error',
        message: typeof data.message === 'string' && data.message ? data.message : 'Не удалось выполнить действие',
      };
      if (data.id !== undefined) err.id = data.id;
      safeCall(ctx.onError, err);
      return;
    }

    if (t === MSG.HOST_SHUTDOWN) {
      if (!s.destroyed) ctx.onConnectionLost();
      return;
    }

    // pong и прочее игнорируем
  }

  function handleWelcome(msg, isReconnect) {
    if (!msg || typeof msg !== 'object' || typeof msg.playerId !== 'string'
      || !msg.state || typeof msg.state !== 'object') {
      safeCall(ctx.onError, { code: 'bad-message', message: 'Ведущий прислал некорректные данные. Попробуйте войти снова.' });
      if (!s.destroyed) ctx.onConnectionLost();
      return;
    }
    s.runToken++;
    if (typeof msg.serverNow === 'number' && Number.isFinite(msg.serverNow)) {
      s.timeOffset = Date.now() - msg.serverNow;
    }
    s.playerId = msg.playerId;
    ctx.transport.playerId = s.playerId;
    if (typeof msg.token === 'string' && msg.token) {
      s.token = msg.token;
      storageSet(ctx.storage, ctx.tokenKey, s.token);
    }
    const seqVal = Number.isFinite(msg.seq) ? msg.seq : (Number(msg.state.seq) || 0);
    s.lastSeq = seqVal;
    s.lastEventsSeq = seqVal;
    s.lastChatJson = null;
    s.lastPrivateJson = null;
    s.chat = [];

    const meta = { seq: seqVal, mode: 'client' };
    const snap = translateSnapshot(msg.state, seqVal, s.timeOffset);
    safeCall(ctx.onSnapshot, snap, meta);

    if (msg.private !== undefined) {
      const view = msg.private === null ? null : translatePrivate(msg.private, s.timeOffset);
      if (view) {
        s.lastPrivateJson = JSON.stringify(view);
        safeCall(ctx.onPrivate, view, meta);
      } else {
        s.lastPrivateJson = 'null';
      }
    }

    if (Array.isArray(msg.chat)) {
      s.chat = msg.chat.slice();
      s.lastChatJson = JSON.stringify(s.chat);
      safeCall(ctx.onChat, s.chat.slice());
    }

    s.activeReady = true;
    const queued = s.buffered;
    s.buffered = [];
    for (const data of queued) processActiveData(data);
    ctx.setStatus('connected', {
      playerId: s.playerId,
      seat: msg.seat == null ? null : msg.seat,
      hostName: typeof msg.hostName === 'string' ? msg.hostName : '',
      resumed: !!msg.resumed,
      reconnected: !!isReconnect,
      code: ctx.code,
    });
  }

  return { processActiveData, handleWelcome };
}