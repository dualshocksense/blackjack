// Точка входа: создаёт общий объект app, игровой экран и поток входа
// (js/entry-flow.js), вешает верхние кнопки, горячие клавиши и beforeunload.
// Игровая логика отрисовки и событий — в js/ui/game.js, модальные окна — в js/ui/modals.js.

import {
  byId, toast, copyText, isModalOpen, closeModal, storageGet, storageRemove,
  loadSettings, loadProfile, renderTopbar,
} from './ui/shell.js';
import { initGame, hotkeyAction } from './ui/game.js';
import {
  openRulesModal, openSettingsModal, openTokensModal, openSealModal, openReceiptModal,
} from './ui/modals.js';
import { unlockedRewards } from './ui/features.js';
import * as sound from './ui/sound.js';
import { createEntryFlow } from './entry-flow.js';
import {
  NAME_KEY, HOST_STATE_KEY, HOST_SECRETS_KEY, HOST_LEAVE_ERR,
  refreshEntryMode, syncUrl, clearEntryUi,
} from './entry-form.js';

const app = {
  mode: null,
  code: '',
  name: '',
  myId: '',
  transport: null,
  snapshot: null,
  privateView: null,
  conn: { status: 'idle' },
  settings: loadSettings(),
  profile: loadProfile(),
  chat: [],
  muted: new Set(),
  seenChat: new Set(),
  chatOpen: false,
  unread: 0,
  ui: { target: 'main', behindTargetId: null, freeSeat: null, seat: null },
  busy: false,
  activeTable: false,
  count: null,
  session: null,
  lastSeq: 0,
  lastPhase: null,
  sessionId: 0,
  earlyEvents: [],
  chatPrimed: false,
  busyTimer: null,
  ticker: null,
  connAttempt: 0,
};

let game = null;

/* ======================= настройки, звук, горячие клавиши ======================= */

function applySettings(next) {
  const unlocked = unlockedRewards(app.profile.achievements);
  const merged = { ...app.settings, ...next };
  if (!unlocked.backs.has(merged.back)) merged.back = 'classic';
  if (!unlocked.chipsets.has(merged.chipset)) merged.chipset = 'classic';
  merged.sound = !!merged.sound;
  merged.trainer = !!merged.trainer;
  merged.volume = Math.max(0, Math.min(1, Number(merged.volume) || 0));
  app.settings = merged;
  try { localStorage.setItem('bj_settings_v1', JSON.stringify(merged)); } catch { /* приватный режим */ }
  game.applySettings(merged);
}

function toggleSound() {
  sound.unlock();
  applySettings({ sound: !app.settings.sound });
  if (app.settings.sound) sound.play('click');
}

function runHotkey(key) {
  const action = hotkeyAction(app, key);
  if (action) { game.send(action); return true; }
  return false;
}

function inviteLink() {
  const tr = app.transport;
  if (tr && tr.inviteUrl) return tr.inviteUrl;
  const base = location.origin && location.origin !== 'null' ? location.origin + location.pathname : location.href.split('?')[0];
  return `${base}?room=${app.code || ''}`;
}

async function copyInvite() {
  if (!app.code) return;
  const ok = await copyText(inviteLink());
  toast(ok ? 'Ссылка-приглашение скопирована. Отправьте её друзьям.' : 'Не удалось скопировать автоматически. Скопируйте адрес из строки браузера.', ok ? 'success' : 'error', 3400);
}

/* ======================= выход ======================= */

function doLeave(flow) {
  const tr = app.transport;
  const wasHost = !!(tr && tr.mode === 'host') || app.mode === 'host';
  if (tr) {
    app.transport = null;
    try { tr.destroy(); } catch (err) { console.error('[main] transport destroy failed', err); }
  }
  if (wasHost) {
    storageRemove(HOST_STATE_KEY);
    storageRemove(HOST_SECRETS_KEY);
  }
  game.leaveLocal();
  app.earlyEvents = [];
  flow.resetStartFlags();
  closeModal();
  refreshEntryMode();
  syncUrl();
  clearEntryUi(wasHost ? HOST_LEAVE_ERR : '');
  const nameInput = byId('entry-name');
  if (nameInput) {
    nameInput.value = storageGet(NAME_KEY) || '';
    try { nameInput.focus(); } catch { /* ignore */ }
  }
  const codeInput = byId('entry-code');
  if (codeInput) codeInput.value = '';
}

function requestLeave(flow) {
  if (!app.activeTable) return;
  sound.unlock();
  openReceiptModal(app, {
    hostWarning: app.mode === 'host',
    onLeave: () => doLeave(flow),
    onStay: () => { /* остаёмся за столом */ },
  });
}

/* ======================= привязка верхних кнопок ======================= */

function bindGame(flow) {
  byId('btn-leave').addEventListener('click', () => requestLeave(flow));
  byId('btn-help').addEventListener('click', () => { sound.unlock(); openRulesModal(); });
  byId('btn-settings').addEventListener('click', () => {
    sound.unlock();
    openSettingsModal(app, {
      onApply: (draft) => { applySettings(draft); sound.play('click'); },
      onOpenTokens: () => openTokensModal(app),
      onOpenSeal: () => openSealModal(app),
    });
  });
  byId('btn-tokens').addEventListener('click', () => { sound.unlock(); openTokensModal(app); });
  byId('btn-seal').addEventListener('click', () => { sound.unlock(); openSealModal(app); });
  byId('btn-sound').addEventListener('click', toggleSound);
  byId('btn-invite').addEventListener('click', copyInvite);

  byId('table-overlay').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-overlay-action]');
    if (!btn || btn.disabled) return;
    const action = btn.dataset.overlayAction;
    if (action === 'copy-invite') copyInvite();
    else if (action === 'start-game') { sound.unlock(); game.send({ type: 'start' }); }
    else if (action === 'to-entry') doLeave(flow);
  });

  document.addEventListener('keydown', (e) => {
    if (isModalOpen() || e.defaultPrevented) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    const tag = t && t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
    if (!app.activeTable) return;
    if (e.key === 'Escape') {
      if (app.chatOpen) { game.chat.setOpen(false); byId('btn-chat')?.focus(); e.preventDefault(); }
      return;
    }
    if (e.repeat) return;
    const ae = document.activeElement;
    if (ae && (ae.tagName === 'BUTTON' || ae.tagName === 'A') && (e.key === ' ' || e.key === 'Enter')) return;
    if (app.chatOpen && ae && byId('chat-drawer')?.contains(ae)) return;
    if (runHotkey(e.key)) e.preventDefault();
  }, false);

  window.addEventListener('beforeunload', (e) => {
    if (app.activeTable && app.mode === 'host') {
      e.preventDefault();
      e.returnValue = '';
      return '';
    }
    return undefined;
  });
}

/* ======================= старт ======================= */

function boot() {
  const modalRoot = byId('modal-root');
  if (modalRoot && modalRoot.parentElement !== document.body) document.body.appendChild(modalRoot);

  const flow = createEntryFlow(app, () => game);
  game = initGame(app, {
    onEntryError: flow.handleEntryError,
    onEntryStatus: flow.handleEntryStatus,
  });
  game.applyTheme();
  bindGame(flow);
  flow.bindEntry();
  renderTopbar(app);
  // стартовый экран всегда начинается с входа; ?room=... обрабатывается в bindEntry
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
else boot();

// для отладки в консоли браузера
window.__bj = { app, get game() { return game; } };
