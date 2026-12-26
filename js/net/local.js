// Локальный транспорт (одиночная игра): без сети, без PeerJS, без DOM.
// Ведёт состояние движка, тикает таймеры и эмитит колбэки в том же порядке, что и сеть:
// onSnapshot → onEvents → onPrivate → onChat.

import {
  createGame, addPlayer, dispatch, tick, publicSnapshot, privateView,
} from '../engine/round.js';
import { commitShoe } from '../engine/shoe.js';
import { sanitizeName } from './protocol.js';

function safeCall(fn, ...args) {
  if (typeof fn !== 'function') return;
  try { fn(...args); } catch (err) { console.error('[net:local] callback error', err); }
}

const PLAYER_ID = 'host';
const TICK_MS = 200;

/**
 * @param {object} opts
 * @param {string} [opts.name]
 * @param {(snapshot, meta)=>void} opts.onSnapshot
 * @param {(events, meta)=>void} [opts.onEvents]
 * @param {(view, meta)=>void} [opts.onPrivate]
 * @param {(err: {code:string, message:string})=>void} [opts.onError]
 * @param {(status:string, info?:object)=>void} [opts.onStatus]
 */
export async function createLocalTransport(opts = {}) {
  const { onSnapshot, onEvents, onPrivate, onError, onStatus } = opts;
  const name = sanitizeName(opts.name);

  const now = Date.now();
  let state = createGame({ code: 'LOCAL', now });
  state = addPlayer(state, { id: PLAYER_ID, name, isHost: true }, { now }).state;
  state = dispatch(state, { type: 'start', playerId: PLAYER_ID }, { now }).state;

  let seq = 0;
  let destroyed = false;
  let committing = false;
  let lastPrivateJson = null;
  let timer = null;

  function snapshotFor(seqVal) {
    const snap = publicSnapshot(state);
    snap.seq = seqVal;
    return snap;
  }

  function emitAll(events, { withSnapshot = true, withEvents = true } = {}) {
    if (destroyed) return;
    if (withSnapshot) seq++;
    const meta = { seq, mode: 'local' };
    const snap = snapshotFor(seq);
    if (withSnapshot) safeCall(onSnapshot, snap, meta);
    if (withEvents && events && events.length) safeCall(onEvents, events.slice(), meta);
    const view = privateView(state, PLAYER_ID);
    const viewJson = JSON.stringify(view);
    if (viewJson !== lastPrivateJson) {
      lastPrivateJson = viewJson;
      if (view) safeCall(onPrivate, view, meta);
    }
  }

  function scheduleCommit() {
    if (committing || destroyed) return;
    if (!state.shoe || state.shoe.hash !== null) return;
    committing = true;
    const shoe = state.shoe;
    commitShoe(shoe).then(() => {
      committing = false;
      if (destroyed) return;
      if (state.shoe === shoe) {
        emitAll([], { withSnapshot: true, withEvents: false });
      } else if (state.shoe && state.shoe.hash === null) {
        scheduleCommit();
      }
    }).catch((err) => {
      committing = false;
      console.error('[net:local] commitShoe failed', err);
      safeCall(onError, { code: 'commit', message: 'Не удалось запечатать колоду. Игра продолжается.' });
    });
  }

  function send(action) {
    if (destroyed) return;
    if (!action || typeof action !== 'object' || Array.isArray(action)) {
      safeCall(onError, { code: 'bad-message', message: 'Некорректное действие' });
      return;
    }
    let result;
    try {
      result = dispatch(state, { ...action, playerId: PLAYER_ID }, { now: Date.now() });
    } catch (err) {
      if (err && err.name === 'GameError') {
        safeCall(onError, { code: err.code || 'E_RULE', message: err.message });
      } else {
        console.error('[net:local] dispatch failed', err);
        safeCall(onError, { code: 'internal', message: 'Не удалось выполнить действие. Попробуйте ещё раз.' });
      }
      return;
    }
    state = result.state;
    emitAll(result.events);
    scheduleCommit();
  }

  function onTimer() {
    if (destroyed) return;
    try {
      const res = tick(state, Date.now());
      if (res.events && res.events.length) {
        state = res.state;
        emitAll(res.events);
      }
      scheduleCommit();
    } catch (err) {
      console.error('[net:local] tick failed', err);
    }
  }

  // Первичный снимок и приватный вид — синхронно до возврата транспорта.
  emitAll([], { withSnapshot: true, withEvents: false });
  scheduleCommit();
  timer = setInterval(onTimer, TICK_MS);
  if (timer && typeof timer.unref === 'function') timer.unref();
  safeCall(onStatus, 'connected', { mode: 'local' });

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (timer) { clearInterval(timer); timer = null; }
    safeCall(onStatus, 'closed', { mode: 'local' });
  }

  return {
    mode: 'local',
    playerId: PLAYER_ID,
    code: 'LOCAL',
    name,
    send,
    destroy,
  };
}
