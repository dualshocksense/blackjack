// Панель управления в доке: ставки, ходы, страховка, банк, подсказки.
// DOM строится один раз, дальше только переключаются видимость/доступность —
// фокус и наведение не теряются при обновлениях снимка.
// Отрисовка фаз — в controls-render.js, хоткеи — в hotkeys.js.

import { fmt } from './table.js';
import { CHIP_DENOMS, BTN_DEFS, LABELS, makeActions } from './controls-defs.js';
import { createRender } from './controls-render.js';

export { hotkeyAction } from './hotkeys.js';
export { CHIP_DENOMS } from './controls-defs.js';

/**
 * @param {object} app — общий объект приложения (snapshot, privateView, myId, ui, busy, legal…)
 * @param {{send:(action:object)=>void, onAnnounce?:(text:string)=>void}} hooks
 */
export function initControls(app, hooks) {
  const root = document.getElementById('controls');
  const infoEl = document.getElementById('dock-info');
  const send = (action) => hooks.send(action);
  const ui = app.ui;

  /* ---------- скелет ---------- */
  root.innerHTML = `
    <div class="ctrl-trainer" id="ctrl-trainer" hidden></div>
    <div class="ctrl-row" id="ctrl-bet-row" hidden>
      <div class="ctrl-seg" id="ctrl-targets" role="group" aria-label="Куда поставить фишку">
        <button type="button" data-target="main" aria-pressed="true">Основная</button>
        <button type="button" data-target="pp" aria-pressed="false">Пара</button>
        <button type="button" data-target="p3" aria-pressed="false">21+3</button>
      </div>
      <span class="ctrl-bet-chips" id="ctrl-bet-sum" aria-live="polite"></span>
    </div>
    <div class="chip-tray" id="ctrl-tray" role="group" aria-label="Фишки"></div>
    <div class="ctrl-behind-row" id="ctrl-behind-row" hidden></div>
    <div class="ctrl-actions" id="ctrl-actions"></div>
    <div class="ctrl-timer" id="ctrl-timer" hidden><i id="ctrl-timer-fill"></i></div>
    <div class="ctrl-hint" id="ctrl-hint" hidden></div>
  `;

  const el = {
    trainer: root.querySelector('#ctrl-trainer'),
    betRow: root.querySelector('#ctrl-bet-row'),
    targets: root.querySelector('#ctrl-targets'),
    sum: root.querySelector('#ctrl-bet-sum'),
    tray: root.querySelector('#ctrl-tray'),
    behindRow: root.querySelector('#ctrl-behind-row'),
    actions: root.querySelector('#ctrl-actions'),
    timer: root.querySelector('#ctrl-timer'),
    hint: root.querySelector('#ctrl-hint'),
  };

  /* ---------- фишки ---------- */
  const chipBtns = new Map();
  for (const d of CHIP_DENOMS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip chip--btn';
    b.dataset.denom = String(d);
    b.dataset.chip = String(d);
    b.setAttribute('aria-label', `Поставить фишку ${fmt(d)}`);
    b.title = `Поставить ${fmt(d)}`;
    const s = document.createElement('span');
    s.textContent = d === 1000 ? '1К' : String(d);
    b.appendChild(s);
    b.addEventListener('click', () => {
      const amount = d;
      if (ui.target === 'pp' || ui.target === 'p3') send({ type: 'bet', op: 'side', kind: ui.target, amount });
      else if (ui.target === 'behind' && ui.behindTargetId) send({ type: 'bet', op: 'behind', targetId: ui.behindTargetId, amount });
      else send({ type: 'bet', op: 'add', amount });
    });
    el.tray.appendChild(b);
    chipBtns.set(d, b);
  }

  /* ---------- кнопки действий ---------- */
  const ACTIONS = makeActions(ui);
  const btnEls = new Map();
  for (const def of BTN_DEFS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = def.cls;
    b.dataset.act = def.id;
    b.innerHTML = LABELS[def.id];
    b.hidden = true;
    b.addEventListener('click', () => {
      if (b.disabled) return;
      const action = ACTIONS[def.id]();
      if (action) send(action);
    });
    el.actions.appendChild(b);
    btnEls.set(def.id, b);
  }

  const waitEl = document.createElement('div');
  waitEl.className = 'ctrl-wait';
  waitEl.hidden = true;
  el.actions.appendChild(waitEl);

  /* ---------- выбор цели ставки ---------- */
  el.targets.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-target]');
    if (!b) return;
    ui.target = b.dataset.target;
    render(app);
  });

  /* ---------- подгонка места за столом ---------- */
  el.actions.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-seat-pick]');
    if (!b) return;
    send({ type: 'sit', seat: Number(b.dataset.seatPick) });
  });

  /* ---------- отрисовка ---------- */
  const render = createRender({ app, ui, hooks, send, els: el, infoEl, btnEls, chipBtns, waitEl });

  /* ---------- делегирование: ставка за спиной и выбор места ---------- */
  el.behindRow.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-behind]');
    if (!b) return;
    const id = b.dataset.behind;
    if (ui.target === 'behind' && ui.behindTargetId === id) {
      ui.target = 'main';
      ui.behindTargetId = null;
    } else {
      ui.target = 'behind';
      ui.behindTargetId = id;
    }
    render(app);
  });

  /* ---------- подтягивание карты после удвоения ---------- */
  function bindPeek(seatsEl) {
    let drag = null;
    seatsEl.addEventListener('pointerdown', (e) => {
      const card = e.target.closest && e.target.closest('.card--peek');
      if (!card) return;
      if (!app.privateView || !app.privateView.peek) return;
      e.preventDefault();
      drag = { card, id: e.pointerId, x: e.clientX, y: e.clientY, rot: 0 };
      try { card.setPointerCapture(e.pointerId); } catch { /* необязательно */ }
      card.classList.remove('card--peek-hint');
    });
    seatsEl.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = drag.x - e.clientX;
      const dy = e.clientY - drag.y;
      const dist = Math.hypot(dx, Math.max(0, dy) * 0.55);
      drag.rot = Math.max(0, Math.min(44, dist / 2.2));
      drag.card.style.setProperty('--peek-rot', drag.rot.toFixed(1) + 'deg');
    });
    const end = (e) => {
      if (!drag || (e && e.pointerId !== undefined && e.pointerId !== drag.id)) return;
      const d = drag;
      drag = null;
      const open = d.rot >= 20;
      d.card.style.removeProperty('--peek-rot');
      if (open) send({ type: 'reveal' });
      else if (d.card.isConnected) d.card.classList.add('card--peek-hint');
    };
    seatsEl.addEventListener('pointerup', end);
    seatsEl.addEventListener('pointercancel', end);
  }

  return { render, bindPeek };
}