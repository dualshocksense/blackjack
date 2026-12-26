// Колбэки транспорта игрового экрана: снимки, события, приватный вид,
// ошибки и статусы соединения. Состояние app и отрисовка приходят из game.js.

import { renderOverlay } from './table.js';
import * as anim from './animations.js';
import { processEvents } from './events.js';
import { updateCount } from './features.js';
import { announce, toast, renderTopbar } from './shell.js';

const PHASE_ANNOUNCE = {
  betting: 'Приём ставок.',
  dealing: 'Дилер раздаёт карты.',
  insurance: 'Страховка. Нужно решить, брать ли страховку.',
  dealer: 'Дилер набирает карты.',
  settle: 'Расчёт ставок.',
  lobby: 'Стол в ожидании.',
};

/**
 * @param {object} ctx { app, els, controls, chat, api, hooks, enterGame, syncPeekCard, checkRevealedShoe, renderAll }
 */
export function createTransportHandlers(ctx) {
  const { app, els, controls, chat, api, hooks, enterGame, syncPeekCard, checkRevealedShoe, renderAll } = ctx;

  function handleSnapshot(snap, meta = {}) {
    if (!snap) return;
    const seq = Number.isFinite(meta.seq) ? meta.seq : Number(snap.seq);
    if (Number.isFinite(seq)) app.lastSeq = seq;
    if (!app.transport) { app.snapshot = snap; return; }
    if (!app.activeTable) {
      app.snapshot = snap;
      enterGame();
      return;
    }
    app.snapshot = snap;
    app.busy = false;
    app.conn = app.conn || {};
    if (app.mode === 'client' && app.conn.status !== 'connected') {
      // снимок пришёл раньше статуса — связь есть
      app.conn = { ...app.conn, status: 'connected' };
    }
    anim.finishAll();
    updateCount(app);
    renderAll();

    const phase = snap.phase;
    if (phase !== app.lastPhase) {
      app.lastPhase = phase;
      let msg = PHASE_ANNOUNCE[phase] || '';
      if (phase === 'turns' && snap.round) {
        const active = snap.players.find((p) => p.id === snap.round.activeId);
        if (snap.round.activeId === app.myId) msg = 'Ваш ход.';
        else if (active) msg = `Ходит ${active.name}.`;
      }
      if (msg) announce(msg);
    }
    if (snap.revealedShoe) checkRevealedShoe();
  }

  function handleEvents(events, meta = {}) {
    if (!Array.isArray(events) || !events.length) return;
    if (!app.transport || !app.activeTable) {
      app.earlyEvents.push(...events);
      return;
    }
    processEvents(events, app, els, api);
    void meta;
  }

  function handlePrivate(view, meta = {}) {
    if (!view) return;
    app.privateView = view;
    app.busy = false;
    if (!app.transport || !app.activeTable) return;
    updateCount(app);
    syncPeekCard();
    controls.render(app);
    void meta;
  }

  function handleError(err) {
    const message = (err && err.message) || 'Не удалось выполнить действие.';
    const code = (err && err.code) || 'error';
    app.busy = false;
    if (app.busyTimer) { clearTimeout(app.busyTimer); app.busyTimer = null; }
    if (!app.activeTable) {
      if (typeof hooks.onEntryError === 'function') hooks.onEntryError(message, code);
      return;
    }
    if (app.snapshot) controls.render(app);
    toast(message, code === 'rate-limit' ? 'info' : 'error', 3600);
  }

  function handleStatus(status, info = {}) {
    const prev = app.conn && app.conn.status;
    app.conn = { ...info, status };
    if (app.mode === 'local' || !app.activeTable) {
      if (!app.activeTable && typeof hooks.onEntryStatus === 'function') hooks.onEntryStatus(status, info);
      return;
    }
    renderTopbar(app);
    if (!app.snapshot) return;
    if (status === 'reconnecting') {
      renderOverlay(app, els);
    } else if (status === 'host-lost') {
      renderOverlay(app, els);
    } else if (status === 'connected') {
      if (prev === 'reconnecting' || prev === 'host-lost') toast('Связь восстановлена.', 'success', 2400);
      renderOverlay(app, els);
      chat.render(app);
    } else if (status === 'closed') {
      renderOverlay(app, els);
    }
  }

  return { handleSnapshot, handleEvents, handlePrivate, handleError, handleStatus };
}
