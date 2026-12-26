// Игровой экран: связывает снимки/события/приватный вид с отрисовкой и анимациями.
// Транспорт создаётся и уничтожается в main.js; здесь только реакции на его колбэки.
// Колбэки транспорта — в ui/transport.js, реакции — в ui/reactions.js,
// сброс состояния app — в ui/session-state.js, панель тренажёра — в ui/trainer-panel.js.

import {
  renderTable, renderBanner, resetTableMemo,
} from './table.js';
import { initControls, hotkeyAction } from './controls.js';
import { initChat } from './chat.js';
import * as anim from './animations.js';
import * as sound from './sound.js';
import { updateCount, startSession } from './features.js';
import {
  byId, toast, announce, vibrate, renderTopbar, updateSoundButton, closeModal,
} from './shell.js';
import { verifyCommitment } from '../engine/shoe.js';
import { createTransportHandlers } from './transport.js';
import { playReaction } from './reactions.js';
import { renderTrainer } from './trainer-panel.js';
import { resetForEnter, resetForLeave } from './session-state.js';

export { hotkeyAction };

function clearTimerSet(set) {
  if (!set) return;
  for (const id of set) clearTimeout(id);
  set.clear();
}

/**
 * @param {object} app
 * @param {{onEntryError?:(message:string, code:string)=>void, onEntryStatus?:(status:string, info:object)=>void}} hooks
 */
export function initGame(app, hooks = {}) {
  const els = {
    game: byId('game'),
    entry: byId('entry'),
    dealerCards: byId('dealer-cards'),
    dealerValue: byId('dealer-value'),
    dealerZone: byId('dealer-zone'),
    seats: byId('seats'),
    seatMe: byId('seat-me'),
    shoe: byId('shoe'),
    shoeCount: byId('shoe-count'),
    tableLimits: byId('table-limits'),
    phaseBanner: byId('phase-banner'),
    overlay: byId('table-overlay'),
    reactionLayer: byId('reaction-layer'),
    dealerSay: byId('dealer-say'),
  };

  const timersByKey = new Map();
  const timers = (key) => {
    if (!timersByKey.has(key)) timersByKey.set(key, new Set());
    return timersByKey.get(key);
  };
  const later = (set, fn, ms) => {
    const id = setTimeout(() => {
      set.delete(id);
      try { fn(); } catch (err) { console.error('[game] timer callback', err); }
    }, Math.max(0, ms || 0));
    set.add(id);
    return id;
  };
  const clearTimers = () => {
    for (const set of timersByKey.values()) clearTimerSet(set);
    timersByKey.clear();
    if (app.busyTimer) { clearTimeout(app.busyTimer); app.busyTimer = null; }
    if (app.ticker) { clearInterval(app.ticker); app.ticker = null; }
  };

  const controls = initControls(app, { send: (action) => send(action), renderTrainer });
  const chat = initChat(app, {
    sendChat: (text) => sendChat(text),
    sendReact: (name, to) => sendReact(name, to),
    onOpenChange: (open) => { if (!open) byId('btn-chat')?.focus(); },
  });
  controls.bindPeek(byId('table-felt'));

  /* ======================= звук и оформление ======================= */

  function applyTheme() {
    sound.setEnabled(!!app.settings.sound);
    sound.setVolume(Number(app.settings.volume) || 0);
    document.documentElement.dataset.chipset = app.settings.chipset || 'classic';
    updateSoundButton(!!app.settings.sound);
  }

  /* ======================= док-реплики ======================= */

  const say = (text, delay = 0) => {
    if (!text) return;
    const show = () => {
      const el = els.dealerSay;
      if (!el) return;
      el.textContent = text;
      el.classList.add('is-on');
      const set = timers('say');
      const prev = el._hideTimer;
      if (prev) clearTimeout(prev);
      el._hideTimer = later(set, () => { el.classList.remove('is-on'); el._hideTimer = null; }, 4600);
    };
    if (delay > 0) later(timers('say'), show, delay);
    else show();
  };

  const api = {
    sound: (name) => sound.play(name),
    vibrate,
    announce,
    toast,
    say,
    later,
    timers,
    anim,
    fmt: (n) => String(Math.trunc(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202F'),
    onRewards: () => { /* награды уже учтены в профиле; наборы откроются в настройках */ },
  };

  /* ======================= отрисовка ======================= */

  function renderAll() {
    if (!app.snapshot) return;
    renderTable(app, els);
    controls.render(app);
    chat.render(app);
    renderTopbar(app);
  }

  function syncPeekCard() {
    const pv = app.privateView;
    const peek = pv && pv.peek;
    if (!peek) return;
    const selector = `.seat--self .hand[data-hand="${Number(peek.hand) || 0}"]`;
    const hand = (els.seatMe && els.seatMe.querySelector(selector))
      || els.seats.querySelector(selector);
    if (!hand) return;
    const cards = hand.querySelectorAll('.card');
    const card = cards[cards.length - 1];
    if (!card || !card.classList.contains('card--down')) return;
    card.classList.add('card--peek', 'card--peek-hint');
    card.classList.remove('card--peek-wait');
    card.dataset.cardId = `peek-${app.myId}-${peek.hand}`;
  }

  // проверка раскрытого шуза: один раз на шуз
  const verified = new Set();
  async function checkRevealedShoe() {
    const snap = app.snapshot;
    const rev = snap && snap.revealedShoe;
    if (!rev || !rev.hash || !Array.isArray(rev.cards)) return;
    const key = `${rev.shuffleNo}:${rev.hash}`;
    if (verified.has(key)) return;
    verified.add(key);
    let ok = false;
    try { ok = await verifyCommitment(rev.cards, rev.salt, rev.hash); } catch { ok = false; }
    if (!app.activeTable || app.sessionId !== checkRevealedShoe.sid) return;
    if (ok) toast(`Шуз №${rev.shuffleNo} раскрыт: печать сошлась. Колода не менялась после печати.`, 'success', 5600);
    else toast(`Шуз №${rev.shuffleNo}: печать НЕ сошлась. Не играйте за этим столом.`, 'error', 8000);
  }
  void checkRevealedShoe.sid;
  const sid = () => { checkRevealedShoe.sid = app.sessionId; };

  const handlers = createTransportHandlers({
    app, els, controls, chat, api, hooks,
    enterGame, syncPeekCard, checkRevealedShoe, renderAll,
  });

  /* ======================= вход за стол ======================= */

  function enterGame() {
    if (app.activeTable) return;
    const tr = app.transport;
    if (!tr) return;
    resetForEnter(app, tr);
    sid();
    verified.clear();
    resetTableMemo();
    chat.setOpen(false);
    if (els.dealerSay) { els.dealerSay.textContent = ''; els.dealerSay.classList.remove('is-on'); }
    els.entry.hidden = true;
    els.game.hidden = false;
    startSession(app);
    applyTheme();
    updateCount(app);
    renderAll();
    // события, пришедшие до возврата транспорта (например, восстановление стола)
    const early = app.earlyEvents.splice(0);
    if (early.length) handlers.handleEvents(early, { early: true });
    app.ticker = setInterval(() => { if (app.activeTable) renderBanner(app, els); }, 150);
  }

  function leaveLocal() {
    anim.finishAll();
    clearTimers();
    closeModal();
    if (app.chatOpen) chat.setOpen(false);
    resetForLeave(app);
    renderTrainer(app);
    resetTableMemo();
    if (els.dealerSay) { els.dealerSay.textContent = ''; els.dealerSay.classList.remove('is-on'); }
    if (els.overlay) els.overlay.hidden = true;
    els.game.hidden = true;
    els.entry.hidden = false;
    renderTopbar(app);
  }

  /* ======================= действия игрока ======================= */

  function clearBusy() {
    app.busy = false;
    if (app.busyTimer) { clearTimeout(app.busyTimer); app.busyTimer = null; }
  }

  function send(action) {
    if (!app.transport || app.busy || !app.activeTable) return;
    app.busy = true;
    if (app.busyTimer) clearTimeout(app.busyTimer);
    app.busyTimer = setTimeout(() => {
      app.busyTimer = null;
      if (!app.busy) return;
      app.busy = false;
      if (app.activeTable) controls.render(app);
    }, 1600);
    controls.render(app);
    // если транспорт синхронный, колбэк уже сбросил busy; таймер всё равно очистим
    try {
      app.transport.send(action);
    } catch (err) {
      clearBusy();
      handlers.handleError({ code: 'internal', message: 'Не удалось отправить действие. Попробуйте ещё раз.' });
      console.error('[game] send failed', err);
      return;
    }
    if (!app.busy && app.busyTimer) { clearTimeout(app.busyTimer); app.busyTimer = null; }
  }

  function sendChat(text) {
    const tr = app.transport;
    if (!tr || typeof tr.chat !== 'function') { toast('Чат доступен только в игре по сети.', 'info', 2600); return; }
    tr.chat(text);
  }

  function sendReact(name, to) {
    const tr = app.transport;
    if (!tr || typeof tr.react !== 'function') { toast('Реакции доступны только в игре по сети.', 'info', 2600); return; }
    tr.react(name, to);
  }

  function applySettings(next) {
    // ограничения наград проверяет main.js перед вызовом; здесь только применяем
    app.settings = { ...app.settings, ...next };
    applyTheme();
    if (app.activeTable) {
      controls.render(app);
      renderAll();
    }
  }

  function handleChat(chatArray) {
    const fresh = chat.ingest(chatArray);
    if (!app.activeTable) return;
    if (!app.chatPrimed) {
      app.chatPrimed = true;
      return;
    }
    for (const e of fresh) {
      if (!e || !e.reaction) continue;
      if (e.from === app.myId || app.muted.has(e.from)) continue;
      playReaction(els.reactionLayer, e);
    }
  }

  return {
    els,
    controls,
    chat,
    enterGame,
    leaveLocal,
    handleSnapshot: handlers.handleSnapshot,
    handleEvents: handlers.handleEvents,
    handlePrivate: handlers.handlePrivate,
    handleError: handlers.handleError,
    handleStatus: handlers.handleStatus,
    handleChat,
    send,
    sendChat,
    sendReact,
    renderAll,
    applyTheme,
    applySettings,
    clearTimers,
    // для тестов/отладки
    _internal: { syncPeekCard, playReaction, checkRevealedShoe },
  };
}
