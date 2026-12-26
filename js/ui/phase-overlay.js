// Баннер фазы и оверлеи (лобби ведущего, подключение, ожидание) — вынесено из table.js.

import { escapeHtml } from './format.js';

/** Таймер, баннер фазы и доступность кнопок — вызывается по тику. */
export function renderBanner(app, els, setHtml) {
  const snap = app.snapshot;
  if (!snap) return;
  const now = Date.now();
  const left = Math.max(0, Math.ceil(((snap.phaseEndsAt || 0) - now) / 1000));
  const round = snap.round;
  let text = '';
  const me = snap.players.find((p) => p.id === app.myId);
  switch (snap.phase) {
    case 'betting': {
      const pd = snap.pending && snap.pending[app.myId];
      if (me && me.seat !== null && pd && !pd.ready && !pd.skipped) text = `Ставки · у вас ${left} с`;
      else text = `Ставки · до раздачи ${left} с`;
      break;
    }
    case 'dealing': text = 'Раздача'; break;
    case 'insurance': text = `Страховка · ${left} с`; break;
    case 'turns': {
      if (!round) break;
      const active = snap.players.find((p) => p.id === round.activeId);
      const nm = active ? escapeHtml(active.name) : 'Игрок';
      if (round.activeId === app.myId) text = `Ваш ход · ${left} с`;
      else text = `Ходит ${nm} · ${left} с`;
      break;
    }
    case 'dealer': text = 'Дилер набирает карты'; break;
    case 'settle': text = 'Расчёт ставок'; break;
    default: text = '';
  }
  const html = text ? escapeHtml(text).replace(/(\d+) с$/, '<b>$1 с</b>') : '';
  if (setHtml(els.phaseBanner, 'banner', html)) els.phaseBanner.hidden = !html;

  // таймер в доке
  const bar = document.getElementById('ctrl-timer-fill');
  if (bar) {
    const total = Math.max(1, (snap.phaseEndsAt || 0) - (snap.phaseStartedAt || snap.phaseEndsAt || 1));
    const frac = snap.phaseEndsAt ? Math.max(0, Math.min(1, (snap.phaseEndsAt - now) / total)) : 0;
    bar.style.transform = `scaleX(${frac.toFixed(3)})`;
    const wrap = bar.parentElement;
    if (wrap) wrap.classList.toggle('ctrl-timer--low', left <= 5 && snap.phaseEndsAt > 0);
  }
}

/** Оверлей: лобби ведущего, подключение и ожидание ведущего у гостя. */
export function renderOverlay(app, els, setHtml) {
  const snap = app.snapshot;
  const conn = app.conn || { status: 'connected' };
  const ov = els.overlay;
  if (!snap) return;
  let html = '';

  if (app.mode === 'client' && conn.status !== 'connected') {
    if (conn.status === 'host-lost' || conn.status === 'reconnecting') {
      html = `<div class="spinner" aria-hidden="true"></div>
        <div class="overlay-title">Ждём ведущего…</div>
        <p class="overlay-text">${conn.attempt ? `Попытка ${conn.attempt}. ` : ''}Связь со столом ${escapeHtml(snap.code)} пропала. Место держим 60 секунд — переподключаемся сами.</p>`;
    } else if (conn.status === 'connecting') {
      html = `<div class="spinner" aria-hidden="true"></div><div class="overlay-title">Стучимся в дверь клуба…</div><p class="overlay-text">Ищем стол ${escapeHtml(snap.code)}.</p>`;
    } else {
      html = `<div class="overlay-title">Связь потеряна</div><p class="overlay-text">${escapeHtml(conn.message || 'Попробуйте войти заново.')}</p>
        <div class="overlay-row"><button class="btn btn--primary" data-overlay-action="to-entry" type="button">К входу</button></div>`;
    }
  } else if (snap.phase === 'lobby') {
    if (app.mode === 'host' && snap.players.length) {
      const seated = snap.players.filter((p) => p.seat !== null).sort((a, b) => a.seat - b.seat);
      const guests = snap.players.filter((p) => p.seat === null);
      html = `<div class="overlay-title">Стол открыт</div>
        <div class="overlay-code" aria-label="Код стола">${escapeHtml(snap.code)}</div>
        <p class="overlay-text">Позовите друзей: пусть введут код или откроют ссылку-приглашение. Мест шесть, остальные смотрят и пишут в чат.</p>
        <div class="overlay-row">
          <button class="btn btn--brass" data-overlay-action="copy-invite" type="button">Скопировать приглашение</button>
          <button class="btn btn--primary" data-overlay-action="start-game" type="button" ${seated.length ? '' : 'disabled'}>Начать игру</button>
        </div>
        <div class="overlay-list">
          ${seated.map((p) => `<span class="overlay-guest overlay-guest--host">${escapeHtml(p.name)}${p.isHost ? ' · ведущий' : ''}</span>`).join('')}
          ${guests.map((p) => `<span class="overlay-guest">${escapeHtml(p.name)} · зритель</span>`).join('')}
        </div>`;
    } else {
      html = `<div class="overlay-title">Стол открыт</div>
        <p class="overlay-text">Игра начнётся, как только ведущий сдаст первые карты.</p>
        <div class="overlay-row"><span class="overlay-guest">${escapeHtml(snap.code)}</span></div>`;
    }
  }
  if (setHtml(ov, 'overlay', html)) {
    ov.hidden = !html;
  }
}