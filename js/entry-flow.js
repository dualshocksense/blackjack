// Запуск и жизненный цикл транспортов: «Открыть стол», «Играть одному», вход по коду,
// обработка ошибок входа, выход за стол и привязка кнопок экрана входа.
// Состояние app приходит снаружи; game — ленивый геттер (создаётся в main.js после входа).

import { createLocalTransport } from './net/local.js';
import { createHostTransport } from './net/host.js';
import { createClientTransport } from './net/client.js';
import { normalizeCode, sanitizeName } from './net/protocol.js';
import { CODE_LENGTH } from './net/config.js';
import {
  byId, storageGet, setEntryError, setEntryBusy,
} from './ui/shell.js';
import { openRulesModal } from './ui/modals.js';
import * as sound from './ui/sound.js';
import {
  NAME_KEY, CODE_RE,
  hasSavedHostState, readName, readCode, refreshEntryMode, syncUrl, clearEntryUi,
} from './entry-form.js';

/**
 * @param {object} app общий объект состояния
 * @param {() => object} getGame геттер игрового экрана (initGame уже вызван до bindEntry)
 */
export function createEntryFlow(app, getGame) {
  let starting = false;
  let cleaningUp = false;

  function makeCallbacks() {
    return {
      onSnapshot(snap, meta) {
        getGame().handleSnapshot(snap, meta);
        if (app.activeTable) {
          starting = false;
          setEntryBusy(false);
          setEntryError('');
          syncUrl();
        }
      },
      onEvents: (events, meta) => getGame().handleEvents(events, meta),
      onPrivate: (view, meta) => getGame().handlePrivate(view, meta),
      onError: (err) => getGame().handleError(err),
      onStatus: (status, info) => getGame().handleStatus(status, info),
      onChat: (arr) => getGame().handleChat(arr),
    };
  }

  function adoptTransport(tr, name) {
    app.transport = tr;
    app.myId = tr.playerId || '';
    app.mode = tr.mode;
    app.code = tr.code;
    app.name = name;
    app.lastSeq = 0;
    app.lastPhase = null;
    app.privateView = app.privateView || null;
  }

  function handleEntryError(message, code) {
    if (app.activeTable) return;
    if (code === 'rate-limit') return;
    setEntryError(message || 'Не удалось подключиться. Попробуйте ещё раз.');
    if (app.transport && app.mode === 'client') cleanupClientEntry();
  }

  function handleEntryStatus(status, info = {}) {
    if (app.activeTable) return;
    if (app.mode === 'local') {
      if (status !== 'connected' && status !== 'closed') setEntryError('Не удалось начать одиночную игру.');
      return;
    }
    if (app.mode === 'host') {
      if (status === 'connected') {
        // транспорт вернулся, но снимок почему-то не пришёл — подстрахуемся
        if (app.transport && app.snapshot) getGame().enterGame();
      } else if (status !== 'closed' && info.message) {
        setEntryError(info.message);
      }
      return;
    }
    if (app.mode !== 'client') return;
    if (status === 'connected') {
      if (app.transport && app.snapshot) getGame().enterGame();
      else setEntryBusy(false);
      return;
    }
    if (status === 'not-found') {
      const msg = info.code === 'timeout'
        ? 'Не удалось связаться с ведущим. Возможно, сеть блокирует P2P-соединение. Попробуйте другую сеть или мобильный интернет.'
        : 'Стол не найден. Проверьте код приглашения.';
      setEntryError(msg);
      cleanupClientEntry();
      return;
    }
    if (status === 'rejected') {
      setEntryError('Не удалось подключиться к ведущему. P2P-соединение блокируется вашей сетью — попробуйте другую сеть или мобильный интернет.');
      cleanupClientEntry();
      return;
    }
    if (status === 'host-lost') {
      const msg = info.message || 'Не удалось связаться с ведущим. Возможно, стол закрыт.';
      setEntryError(msg);
      cleanupClientEntry();
    }
  }

  function cleanupClientEntry() {
    if (cleaningUp) return;
    cleaningUp = true;
    starting = false;
    const tr = app.transport;
    app.transport = null;
    app.conn = { status: 'idle' };
    app.snapshot = null;
    app.privateView = null;
    setEntryBusy(false);
    if (tr) { try { tr.destroy(); } catch { /* уже закрыт */ } }
    cleaningUp = false;
  }

  async function startLocal() {
    if (starting || app.activeTable) return;
    const nm = readName();
    if (!nm.ok) { setEntryError(nm.error); byId('entry-name')?.focus(); return; }
    starting = true;
    setEntryError('');
    setEntryBusy(true, 'Открываем стол…');
    sound.unlock();
    app.conn = { status: 'connecting' };
    app.earlyEvents = [];
    app.snapshot = null;
    app.privateView = null;
    try {
      const tr = await createLocalTransport({ name: nm.name, ...makeCallbacks() });
      adoptTransport(tr, nm.name);
      getGame().enterGame();
      starting = false;
      setEntryBusy(false);
      syncUrl();
    } catch (err) {
      starting = false;
      setEntryBusy(false);
      setEntryError((err && err.message) || 'Не удалось начать одиночную игру. Обновите страницу.');
      console.error('[main] local start failed', err);
    }
  }

  async function startHost(fresh) {
    if (starting || app.activeTable) return;
    const nm = readName();
    if (!nm.ok) { setEntryError(nm.error); byId('entry-name')?.focus(); return; }
    starting = true;
    setEntryError('');
    setEntryBusy(true, fresh ? 'Открываем стол…' : 'Возвращаем стол…');
    sound.unlock();
    app.conn = { status: 'connecting' };
    app.earlyEvents = [];
    app.snapshot = null;
    app.privateView = null;
    try {
      const tr = await createHostTransport({ name: nm.name, fresh: !!fresh, ...makeCallbacks() });
      adoptTransport(tr, nm.name);
      getGame().enterGame();
      starting = false;
      setEntryBusy(false);
      refreshEntryMode();
      syncUrl();
    } catch (err) {
      starting = false;
      app.conn = { status: 'idle' };
      setEntryBusy(false);
      setEntryError((err && err.message) || 'Не удалось открыть стол. Проверьте интернет и попробуйте ещё раз.');
      refreshEntryMode();
      console.error('[main] host start failed', err);
    }
  }

  async function startClient(rawCode) {
    if (starting || app.activeTable) return;
    const cd = rawCode ? { ok: true, code: normalizeCode(rawCode) } : readCode();
    if (!cd.ok) { setEntryError(cd.error); byId('entry-code')?.focus(); return; }
    if (!CODE_RE.test(cd.code)) { setEntryError('Код стола — шесть букв и цифр из приглашения.'); byId('entry-code')?.focus(); return; }
    const nm = readName();
    if (!nm.ok) { setEntryError(nm.error); byId('entry-name')?.focus(); return; }
    starting = true;
    cleaningUp = false;
    app.conn = { status: 'connecting' };
    app.earlyEvents = [];
    app.snapshot = null;
    app.privateView = null;
    app.transport = null;
    setEntryError('');
    setEntryBusy(true, 'Ищем стол…');
    sound.unlock();
    try {
      const tr = await createClientTransport({ code: cd.code, name: nm.name, ...makeCallbacks() });
      if (!starting) { try { tr.destroy(); } catch { /* ignore */ } return; }
      app.transport = tr;
      app.mode = 'client';
      app.code = cd.code;
      app.name = nm.name;
      app.myId = '';
      app.lastSeq = 0;
      app.lastPhase = null;
      // подключение идёт в фоне; вход за стол произойдёт по первому снимку
    } catch (err) {
      starting = false;
      app.transport = null;
      app.mode = null;
      app.code = '';
      app.conn = { status: 'idle' };
      setEntryBusy(false);
      setEntryError((err && err.message) || 'Не удалось подключиться к столу. Проверьте код и интернет.');
      refreshEntryMode();
      console.error('[main] client start failed', err);
    }
  }

  function bindEntry() {
    const btnOpen = byId('btn-open');
    const btnSolo = byId('btn-solo');
    const btnRules = byId('btn-rules');
    const joinForm = byId('entry-join');
    const nameInput = byId('entry-name');
    const codeInput = byId('entry-code');

    const fresh = document.createElement('button');
    fresh.id = 'btn-new-table';
    fresh.type = 'button';
    fresh.className = 'btn btn--ghost entry-new';
    fresh.textContent = 'Открыть новый стол';
    fresh.hidden = true;
    btnOpen.insertAdjacentElement('afterend', fresh);
    fresh.addEventListener('click', () => { clearEntryUi(); startHost(true); });

    btnOpen.addEventListener('click', () => {
      clearEntryUi();
      startHost(!hasSavedHostState());
    });
    btnSolo.addEventListener('click', () => { clearEntryUi(); startLocal(); });
    btnRules.addEventListener('click', () => { sound.unlock(); openRulesModal(); });
    joinForm.addEventListener('submit', (e) => {
      e.preventDefault();
      clearEntryUi();
      startClient();
    });
    nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        if (codeInput.value.trim() && normalizeCode(codeInput.value).length >= CODE_LENGTH) joinForm.requestSubmit();
        else if (!btnOpen.disabled) btnOpen.click();
      }
    });
    codeInput.addEventListener('input', () => {
      const pos = codeInput.selectionStart;
      codeInput.value = codeInput.value.toUpperCase();
      if (pos != null) { try { codeInput.setSelectionRange(pos, pos); } catch { /* ignore */ } }
    });
    codeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) { /* отправит форма */ }
    });

    const params = new URLSearchParams(location.search);
    const room = normalizeCode(params.get('room') || '');
    const savedName = sanitizeName(storageGet(NAME_KEY) || '');
    nameInput.value = storageGet(NAME_KEY) || '';
    if (room) codeInput.value = room;
    refreshEntryMode();
    if (room && CODE_RE.test(room) && savedName && storageGet(NAME_KEY)) {
      startClient(room);
    } else if (room && !CODE_RE.test(room)) {
      setEntryError('Код стола в ссылке выглядит неполным. Проверьте приглашение.');
    } else if (!nameInput.value) {
      try { nameInput.focus(); } catch { /* ignore */ }
    } else if (room) {
      try { nameInput.focus(); } catch { /* ignore */ }
    }
  }

  function resetStartFlags() { starting = false; cleaningUp = false; }

  return { bindEntry, handleEntryError, handleEntryStatus, resetStartFlags };
}
