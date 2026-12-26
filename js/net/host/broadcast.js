// Рассылка хоста: снимки, события и приватные виды гостям,
// локальные колбэки, сохранение в localStorage, печать шуза.

import { publicSnapshot, privateView, serializeHost } from '../../engine/round.js';
import { commitShoe } from '../../engine/shoe.js';
import { MSG } from '../protocol.js';
import { storageSet } from '../storage.js';
import { HOST_ID, STATE_KEY, SECRETS_KEY } from './constants.js';

export function createBroadcaster(ctx) {
  const { s, storage } = ctx;
  const safeCall = ctx.safeCall;

  function persist() {
    if (s.destroyed) return;
    storageSet(storage, STATE_KEY, serializeHost(s.state));
  }

  function persistSecrets() {
    if (s.destroyed) return;
    const obj = {};
    for (const [pid, tok] of s.secrets) obj[pid] = tok;
    storageSet(storage, SECRETS_KEY, JSON.stringify(obj));
  }

  function trySend(rec, obj) {
    if (!rec || rec.closed || !rec.conn) return;
    try { rec.conn.send(obj); } catch { /* соединение уже закрыто — обработает close */ }
  }

  function boundRecords() {
    const out = [];
    for (const rec of s.conns) if (rec.bound && !rec.closed) out.push(rec);
    return out;
  }

  function buildSnapshot(seqVal) {
    const snap = publicSnapshot(s.state);
    snap.seq = seqVal;
    snap.chat = s.chat.slice();
    return snap;
  }

  function scheduleCommit() {
    if (s.committing || s.destroyed) return;
    if (!s.state.shoe || s.state.shoe.hash !== null) return;
    s.committing = true;
    const shoe = s.state.shoe;
    commitShoe(shoe).then(() => {
      s.committing = false;
      if (s.destroyed) return;
      if (s.state.shoe === shoe) {
        broadcast([]);
      } else if (s.state.shoe && s.state.shoe.hash === null) {
        scheduleCommit();
      }
    }).catch((err) => {
      s.committing = false;
      console.error('[net:host] commitShoe failed', err);
      safeCall(ctx.onError, { code: 'commit', message: 'Не удалось запечатать колоду. Игра продолжается.' });
    });
  }

  function broadcast(events = []) {
    if (s.destroyed) return;
    s.seq++;
    const serverNow = Date.now();
    const snap = buildSnapshot(s.seq);
    const meta = { seq: s.seq, mode: 'host' };
    const list = boundRecords();
    const chatCopy = s.chat.slice();

    for (const rec of list) {
      trySend(rec, { t: MSG.STATE, seq: s.seq, state: snap, chat: chatCopy, serverNow });
    }
    if (events.length) {
      for (const rec of list) trySend(rec, { t: MSG.EVENTS, seq: s.seq, events });
    }
    for (const rec of list) {
      const view = privateView(s.state, rec.playerId);
      const viewJson = JSON.stringify(view);
      if (viewJson !== s.lastPrivateJson.get(rec.playerId)) {
        s.lastPrivateJson.set(rec.playerId, viewJson);
        trySend(rec, { t: MSG.PRIVATE, seq: s.seq, view });
      }
    }

    // Локальные колбэки хоста — синхронно и в том же порядке.
    const hostView = privateView(s.state, HOST_ID);
    const hostViewJson = JSON.stringify(hostView);
    const hostPrivateChanged = hostViewJson !== s.lastHostPrivateJson;
    s.lastHostPrivateJson = hostViewJson;
    safeCall(ctx.onSnapshot, snap, meta);
    if (events.length) safeCall(ctx.onEvents, events.slice(), meta);
    if (hostPrivateChanged && hostView) safeCall(ctx.onPrivate, hostView, meta);

    persist();
    scheduleCommit();
  }

  function broadcastChat() {
    if (s.destroyed) return;
    s.seq++;
    const chatCopy = s.chat.slice();
    for (const rec of boundRecords()) trySend(rec, { t: MSG.CHAT, seq: s.seq, chat: chatCopy });
    safeCall(ctx.onChat, chatCopy.slice());
  }

  return { persist, persistSecrets, trySend, boundRecords, buildSnapshot, broadcast, broadcastChat, scheduleCommit };
}