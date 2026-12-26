// Оболочка приложения: хранилище, уведомления, модальные окна, верхняя панель.
// Пользовательский текст попадает в DOM только через textContent.

export const SETTINGS_KEY = 'bj_settings_v1';
export const PROFILE_KEY = 'bj_profile_v1';
export const NAME_KEY = 'bj_name_v1';

export const DEFAULT_SETTINGS = Object.freeze({
  back: 'classic',
  chipset: 'jade',
  sound: true,
  volume: 0.7,
  trainer: false,
});

export function byId(id) {
  return document.getElementById(id);
}

export function storageGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function storageSet(key, value) {
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}

export function storageRemove(key) {
  try { localStorage.removeItem(key); } catch { /* приватный режим */ }
}

export function storageGetJson(key, fallback) {
  const raw = storageGet(key);
  if (!raw) return fallback;
  try { return JSON.parse(raw); } catch { return fallback; }
}

export function storageSetJson(key, value) {
  return storageSet(key, JSON.stringify(value));
}

export function loadSettings() {
  const raw = storageGetJson(SETTINGS_KEY, null);
  const out = { ...DEFAULT_SETTINGS };
  if (raw && typeof raw === 'object') {
    if (typeof raw.back === 'string') out.back = raw.back;
    if (typeof raw.chipset === 'string') out.chipset = raw.chipset;
    if (typeof raw.sound === 'boolean') out.sound = raw.sound;
    if (typeof raw.volume === 'number' && Number.isFinite(raw.volume)) out.volume = Math.max(0, Math.min(1, raw.volume));
    if (typeof raw.trainer === 'boolean') out.trainer = raw.trainer;
  }
  return out;
}

export function loadProfile() {
  const raw = storageGetJson(PROFILE_KEY, null);
  const out = { achievements: {} };
  if (raw && typeof raw === 'object' && raw.achievements && typeof raw.achievements === 'object') {
    for (const [id, ts] of Object.entries(raw.achievements)) {
      if (typeof ts === 'number' && Number.isFinite(ts)) out.achievements[id] = ts;
    }
  }
  return out;
}

export function saveProfile(profile) {
  storageSetJson(PROFILE_KEY, profile);
}

/* ======================= уведомления ======================= */

export function toast(text, kind = 'info', ms = 3400) {
  const root = byId('toasts');
  if (!root) return;
  const node = document.createElement('div');
  node.className = 'toast' + (kind === 'error' ? ' toast--error' : kind === 'success' ? ' toast--success' : '');
  if (kind === 'success' || kind === 'error') node.setAttribute('role', 'status');
  node.textContent = String(text);
  root.appendChild(node);
  while (root.children.length > 4) root.firstElementChild.remove();
  const ttl = Math.max(1200, ms);
  window.setTimeout(() => {
    node.classList.add('is-out');
    window.setTimeout(() => node.remove(), 280);
  }, ttl);
}

export function announce(text) {
  const el = byId('aria-live');
  if (!el) return;
  el.textContent = '';
  window.setTimeout(() => { el.textContent = String(text || ''); }, 30);
}

export function vibrate(pattern) {
  try {
    if (typeof navigator.vibrate === 'function') navigator.vibrate(pattern);
  } catch { /* не поддерживается */ }
}

export async function copyText(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* нужен запасной способ */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}

/* ======================= модальные окна ======================= */

let modalState = null;

export function isModalOpen() {
  return !!modalState;
}

export function closeModal() {
  if (!modalState) return;
  const st = modalState;
  modalState = null;
  document.removeEventListener('keydown', st.onKey, true);
  st.backdrop.remove();
  if (st.prevFocus && typeof st.prevFocus.focus === 'function' && st.prevFocus.isConnected) {
    try { st.prevFocus.focus({ preventScroll: true }); } catch { /* ignore */ }
  }
  if (typeof st.onClose === 'function') {
    try { st.onClose(); } catch (err) { console.error('[modal] onClose', err); }
  }
}

function focusables(root) {
  return Array.from(root.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
    .filter((el) => el.offsetParent !== null || el === document.activeElement);
}

/**
 * Открыть модальное окно. content/footer — доверенная HTML-строка (без пользовательских данных).
 * @returns {{close:()=>void, root:HTMLElement}}
 */
export function openModal(opts = {}) {
  const root = byId('modal-root');
  if (!root) throw new Error('modal-root не найден');
  closeModal();
  const prevFocus = document.activeElement;
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const sizeCls = opts.size === 'wide' ? ' modal--wide' : opts.size === 'narrow' ? ' modal--narrow' : '';
  const dismissible = opts.dismissible !== false;
  backdrop.innerHTML = `<div class="modal${sizeCls}" role="dialog" aria-modal="true" aria-labelledby="modal-title">
    <div class="modal-head">
      <h2 class="modal-title" id="modal-title"></h2>
      ${dismissible ? '<button class="modal-close" type="button" data-modal-close aria-label="Закрыть окно" title="Закрыть"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>' : ''}
    </div>
    <div class="modal-body">${opts.content || ''}</div>
    ${opts.footer ? `<div class="modal-foot">${opts.footer}</div>` : ''}
  </div>`;
  backdrop.querySelector('#modal-title').textContent = String(opts.title || '');
  root.appendChild(backdrop);
  const dialog = backdrop.querySelector('.modal');
  const st = { backdrop, dialog, prevFocus, onClose: opts.onClose, onKey: null };
  st.onKey = (e) => {
    if (!modalState || modalState !== st) return;
    if (e.key === 'Escape' && dismissible) {
      e.preventDefault();
      e.stopPropagation();
      closeModal();
      return;
    }
    if (e.key === 'Tab') {
      const list = focusables(dialog);
      if (!list.length) { e.preventDefault(); return; }
      const first = list[0];
      const last = list[list.length - 1];
      if (e.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  modalState = st;
  document.addEventListener('keydown', st.onKey, true);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop && dismissible) closeModal();
    else if (e.target.closest('[data-modal-close]')) closeModal();
  });
  if (typeof opts.onMount === 'function') {
    try { opts.onMount({ root: dialog, close: closeModal }); } catch (err) { console.error('[modal] onMount', err); }
  }
  window.requestAnimationFrame(() => {
    if (!modalState || modalState !== st) return;
    const list = focusables(dialog);
    const auto = dialog.querySelector('[data-autofocus]');
    if (auto) auto.focus();
    else if (list.length) list[0].focus();
  });
  return { close: closeModal, root: dialog };
}

/* ======================= верхняя панель ======================= */

const SOUND_ON_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M15.5 9a4.2 4.2 0 010 6M18.2 6.5a7.8 7.8 0 010 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const SOUND_OFF_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M16 9.5l5 5M21 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

export function updateSoundButton(enabled) {
  const b = byId('btn-sound');
  if (!b) return;
  b.innerHTML = enabled ? SOUND_ON_SVG : SOUND_OFF_SVG;
  b.setAttribute('aria-pressed', enabled ? 'true' : 'false');
  b.title = enabled ? 'Звук включён' : 'Звук выключен';
  b.setAttribute('aria-label', enabled ? 'Звук включён' : 'Звук выключен');
}

export function renderTopbar(app) {
  const inv = byId('btn-invite');
  const chat = byId('btn-chat');
  const room = byId('room-chip');
  const mid = byId('topbar-status');
  if (!inv || !chat || !room || !mid) return;
  const game = byId('game');
  if (game) game.dataset.mode = app.mode || '';
  const connected = app.mode === 'host' || app.mode === 'client';
  inv.hidden = !connected;
  chat.hidden = !connected;
  const code = app.snapshot ? app.snapshot.code : app.code;
  room.hidden = !connected || !code;
  room.textContent = connected && code ? code : '';
  const connStatus = app.conn ? app.conn.status : '';
  const alert = (app.mode === 'host' && connStatus === 'reconnecting')
    || (app.mode === 'client' && connStatus !== 'connected');
  mid.dataset.alert = alert ? '1' : '0';
  if (game) game.dataset.alert = alert ? '1' : '0';
  let text = '';
  if (app.mode === 'local') text = 'Одиночная игра · без сети';
  else if (app.mode === 'host') {
    const n = app.snapshot ? app.snapshot.players.length : 1;
    text = 'Вы ведущий · игроков: ' + n;
    if (app.conn && app.conn.status === 'reconnecting') text += ' · связь с сервером потеряна, переподключаемся…';
  } else if (app.mode === 'client') {
    const st = app.conn ? app.conn.status : 'connecting';
    if (st === 'connected') {
      const me = app.snapshot && app.snapshot.players.find((p) => p.id === app.myId);
      text = 'Вы гость' + (me && me.isHost ? ' · ведущий' : '');
      if (app.conn.resumed) text += ' · место сохранено';
    } else if (st === 'reconnecting') text = 'Переподключаемся к ведущему…' + (app.conn.attempt ? ' попытка ' + app.conn.attempt : '');
    else if (st === 'host-lost') text = 'Ждём ведущего…';
    else if (st === 'connecting') text = 'Подключаемся к столу…';
    else text = 'Связь со столом потеряна';
  }
  if (mid.textContent !== text) mid.textContent = text;
}

/* ======================= экран входа ======================= */

export function setEntryError(text, kind = 'error') {
  const el = byId('entry-error');
  if (!el) return;
  if (!text) { el.hidden = true; el.textContent = ''; el.dataset.kind = ''; return; }
  el.hidden = false;
  el.dataset.kind = kind;
  el.textContent = String(text);
}

export function setEntryBusy(busy, label) {
  const ids = ['btn-open', 'btn-solo'];
  for (const id of ids) {
    const el = byId(id);
    if (el) el.disabled = !!busy;
  }
  const joinBtn = byId('entry-join') && byId('entry-join').querySelector('button');
  if (joinBtn) joinBtn.disabled = !!busy;
  const open = byId('btn-open');
  if (open) {
    if (!open.dataset.label) open.dataset.label = open.textContent;
    open.textContent = busy && label ? label : open.dataset.label;
  }
}
