// Чат за столом: шторка с сообщениями, быстрые фразы, нарисованные SVG-реакции,
// выбор адресата реакции и заглушка игроков. Пользовательский текст — только textContent.
// Сами SVG-реакции вынесены в ui/reaction-art.js.

import { escapeHtml, fmt } from './table.js';
import { REACTION_SVGS, REACTION_LABELS, reactionSvg } from './reaction-art.js';

const QUICK_PHRASES = [
  'Удачной раздачи!',
  'Ну и колода…',
  'Дилера на мыло!',
  'Ставлю на тебя',
  'Хорошая рука',
  'Блэкджек близко',
];

const MUTE_KEY = 'bj_muted_v1';
const MAX_RENDER = 60;

function loadMuted() {
  try {
    const raw = localStorage.getItem(MUTE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : [];
  } catch { return []; }
}

function saveMuted(ids) {
  try { localStorage.setItem(MUTE_KEY, JSON.stringify(Array.from(ids))); } catch { /* приватный режим */ }
}

/**
 * @param {object} app
 * @param {{sendChat:(text:string)=>void, sendReact:(name:string, toId:string|null)=>void, onOpenChange?:(open:boolean)=>void}} hooks
 */
export function initChat(app, hooks) {
  const drawer = document.getElementById('chat-drawer');
  const btnChat = document.getElementById('btn-chat');
  const badge = document.getElementById('chat-badge');
  const btnClose = document.getElementById('btn-chat-close');
  const listEl = document.getElementById('chat-messages');
  const reactEl = document.getElementById('chat-reactions');
  const form = document.getElementById('chat-form');
  const input = document.getElementById('chat-input');
  const quickEl = document.getElementById('chat-quick');

  app.muted = new Set(loadMuted());
  app.chat = app.chat || [];
  app.seenChat = app.seenChat || new Set();
  let reactTarget = '';

  // выбор адресата реакции
  const targetRow = document.createElement('div');
  targetRow.className = 'chat-target';
  targetRow.innerHTML = '<label for="chat-react-target">Реакция — кому:</label>';
  const select = document.createElement('select');
  select.id = 'chat-react-target';
  const optAll = document.createElement('option');
  optAll.value = '';
  optAll.textContent = 'Всем за столом';
  select.appendChild(optAll);
  targetRow.appendChild(select);
  drawer.insertBefore(targetRow, form);
  select.addEventListener('change', () => { reactTarget = select.value; });

  // кнопки реакций
  for (const [name, svg] of Object.entries(REACTION_SVGS)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'react-btn';
    b.dataset.reaction = name;
    b.title = `${REACTION_LABELS[name]} — бросить реакцию`;
    b.setAttribute('aria-label', `Реакция: ${REACTION_LABELS[name]}`);
    b.innerHTML = svg;
    b.addEventListener('click', () => {
      const chosen = reactTarget && app.snapshot && app.snapshot.players.some((p) => p.id === reactTarget) ? reactTarget : null;
      const to = chosen === app.myId ? null : chosen;
      hooks.sendReact(name, to || null);
    });
    reactEl.appendChild(b);
  }

  // быстрые фразы
  for (const phrase of QUICK_PHRASES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = phrase;
    b.addEventListener('click', () => hooks.sendChat(phrase));
    quickEl.appendChild(b);
  }

  /* ---------- открытие/закрытие ---------- */
  function setOpen(open) {
    const next = !!open;
    if (app.chatOpen === next) return;
    app.chatOpen = next;
    drawer.hidden = !next;
    btnChat.setAttribute('aria-expanded', next ? 'true' : 'false');
    if (next) {
      app.unread = 0;
      renderBadge();
      renderMessages(app);
      scrollToEnd(true);
      if (typeof hooks.onOpenChange === 'function') hooks.onOpenChange(true);
    } else if (typeof hooks.onOpenChange === 'function') hooks.onOpenChange(false);
  }
  btnChat.addEventListener('click', () => setOpen(!app.chatOpen));
  btnClose.addEventListener('click', () => { setOpen(false); btnChat.focus(); });

  /* ---------- отправка ---------- */
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.replace(/\s+/g, ' ').trim();
    if (!text) return;
    hooks.sendChat(text);
    input.value = '';
    input.focus();
  });

  /* ---------- заглушка ---------- */
  function toggleMute(id) {
    if (!id || id === app.myId) return;
    if (app.muted.has(id)) app.muted.delete(id); else app.muted.add(id);
    saveMuted(app.muted);
    renderMessages(app);
    if (typeof hooks.onMuteChange === 'function') hooks.onMuteChange(app.muted);
  }

  /* ---------- отрисовка ---------- */
  function playerName(id) {
    const snap = app.snapshot;
    const p = snap && snap.players.find((x) => x.id === id);
    return p ? p.name : 'Гость';
  }

  function renderTargets() {
    const snap = app.snapshot;
    const players = snap ? snap.players : [];
    const prev = reactTarget;
    const wanted = [''].concat(players.map((p) => p.id));
    const current = wanted.join('\u0001');
    if (select.dataset.key === current) return;
    select.dataset.key = current;
    select.textContent = '';
    const o0 = document.createElement('option');
    o0.value = '';
    o0.textContent = 'Всем за столом';
    select.appendChild(o0);
    for (const p of players) {
      const o = document.createElement('option');
      o.value = p.id;
      o.textContent = p.id === app.myId ? `${p.name} (я)` : (p.seat === null ? `${p.name} · зритель` : `${p.name}`);
      select.appendChild(o);
    }
    if (wanted.includes(prev)) select.value = prev;
    else { select.value = ''; reactTarget = ''; }
  }

  function renderBadge() {
    const n = app.unread || 0;
    badge.hidden = !n || !!app.chatOpen;
    badge.setAttribute('aria-label', `Новых сообщений: ${n}`);
  }

  function scrollToEnd(force) {
    const near = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight < 80;
    if (force || near) listEl.scrollTop = listEl.scrollHeight;
  }

  function buildEntry(entry) {
    const muted = app.muted.has(entry.from) && entry.from !== app.myId;
    const row = document.createElement('div');
    row.className = 'chat-msg';
    if (muted) row.classList.add('chat-msg--muted');
    const mine = entry.from === app.myId;
    if (entry.reaction) {
      row.classList.add('chat-msg--reaction');
      const icon = document.createElement('span');
      icon.className = 'chat-msg-icon';
      icon.innerHTML = reactionSvg(entry.reaction);
      row.appendChild(icon);
      const author = document.createElement('span');
      author.className = 'chat-msg-author';
      author.textContent = entry.name || playerName(entry.from);
      row.appendChild(author);
      const what = document.createElement('span');
      what.className = 'chat-msg-text';
      let suffix = '';
      if (entry.to && entry.to !== entry.from) suffix = ` → ${playerName(entry.to)}`;
      what.textContent = ` ${REACTION_LABELS[entry.reaction] || 'реакция'}${suffix}`;
      row.appendChild(what);
      row.title = REACTION_LABELS[entry.reaction] || '';
    } else {
      const author = document.createElement('span');
      author.className = 'chat-msg-author';
      author.textContent = (entry.name || playerName(entry.from)) + ': ';
      row.appendChild(author);
      const text = document.createElement('span');
      text.className = 'chat-msg-text';
      text.textContent = entry.text || '';
      row.appendChild(text);
    }
    if (!mine && entry.from) {
      const mute = document.createElement('button');
      mute.type = 'button';
      mute.className = 'chat-msg-mute';
      mute.textContent = muted ? 'вернуть' : 'заглушить';
      mute.title = muted ? 'Снова показывать сообщения и реакции игрока' : 'Скрыть сообщения и реакции игрока';
      mute.addEventListener('click', () => toggleMute(entry.from));
      row.appendChild(mute);
    }
    return row;
  }

  function renderMessages() {
    const entries = (app.chat || []).slice(-MAX_RENDER);
    const key = JSON.stringify([entries.map((e) => [e.id, e.from, e.text || e.reaction, e.to || '', e.muted || false]), Array.from(app.muted), app.myId, (app.snapshot ? app.snapshot.players.map((p) => [p.id, p.name]).join('|') : '')]);
    if (listEl.dataset.key === key) return;
    listEl.dataset.key = key;
    listEl.textContent = '';
    if (!entries.length) {
      const empty = document.createElement('div');
      empty.className = 'chat-msg chat-msg--system';
      empty.textContent = 'Пока тихо. Поздоровайтесь или бросьте реакцию.';
      listEl.appendChild(empty);
      return;
    }
    const frag = document.createDocumentFragment();
    for (const e of entries) frag.appendChild(buildEntry(e));
    listEl.appendChild(frag);
    scrollToEnd(false);
  }

  function render(appRef) {
    renderTargets();
    renderMessages();
    renderBadge();
  }

  /** Обработать новый массив чата; вернуть список новых записей от других игроков. */
  function ingest(chatArray) {
    const arr = Array.isArray(chatArray) ? chatArray : [];
    const fresh = [];
    for (const e of arr) {
      if (!e || e.id == null) continue;
      if (!app.seenChat.has(e.id)) {
        app.seenChat.add(e.id);
        fresh.push(e);
      }
    }
    if (app.seenChat.size > 2000) {
      // не копим бесконечно: оставляем только id текущей истории
      app.seenChat = new Set(arr.map((e) => e.id));
    }
    app.chat = arr;
    if (!app.chatOpen) {
      for (const e of fresh) {
        if (e.from === app.myId || app.muted.has(e.from)) continue;
        app.unread = (app.unread || 0) + 1;
      }
    }
    render(app);
    return fresh;
  }

  function toggle() { setOpen(!app.chatOpen); }

  return { render, ingest, setOpen, toggle, toggleMute, isOpen: () => !!app.chatOpen, reactionSvg, REACTION_LABELS };
}

export { reactionSvg, REACTION_SVGS, REACTION_LABELS } from './reaction-art.js';
export { QUICK_PHRASES };
export function formatMoneyShort(n) { return fmt(n); }
