// Стол: раскладка мест, дилер, шуз, лимиты, кэш разметки.
// Карты, фишки, форматирование, места и оверлеи вынесены в отдельные модули
// и перепроданы здесь, чтобы импортеры не менялись.

import { handValue } from '../engine/hand.js';
import { cardMarkup } from './cards.js';
import { renderSeat } from './seat.js';
import { fmt } from './format.js';
import { renderBanner as bannerImpl, renderOverlay as overlayImpl } from './phase-overlay.js';

export { escapeHtml, fmt, signed, moneyHtml, plural } from './format.js';
export { cardFrontSvg, cardBackSvg, cardMarkup, backForPlayer } from './cards.js';
export { chipMarkup, chipStackMarkup } from './chips.js';
export { renderSeat } from './seat.js';

/* ======================= раскладка мест ======================= */

// слоты по часовой стрелке от «своего» места (снизу)
export const SLOT_BY_OFFSET = ['bottom', 'left-bottom', 'left', 'left-top', 'right-top', 'right'];

function seatSlot(seat, mySeat) {
  const off = ((seat - mySeat) % 6 + 6) % 6;
  return SLOT_BY_OFFSET[off];
}

/* ======================= кэш разметки ======================= */

const memo = new Map();
/** Сбросить кэш разметки между столами (новый вход, выход, смена комнаты). */
export function resetTableMemo() {
  memo.clear();
}

function setHtml(el, key, html) {
  if (!el) return false;
  if (memo.get(key) === html) return false;
  memo.set(key, html);
  el.innerHTML = html;
  return true;
}

export const BACK_KEYS = ['classic', 'emerald', 'midnight', 'ivory', 'charcoal'];

/* ======================= рендер стола ======================= */

/** Полная отрисовка стола по снимку. */
export function renderTable(app, els) {
  const snap = app.snapshot;
  if (!snap) return;
  const players = snap.players;
  const me = players.find((p) => p.id === app.myId);
  const mySeat = me && me.seat !== null ? me.seat : 0;
  const round = snap.round;

  // ----- дилер -----
  const dealerHand = round ? round.dealer : null;
  let dealerHtml = '';
  let dealerValueText = '';
  if (dealerHand) {
    const cards = dealerHand.cards;
    const anyHidden = cards.some((c) => c.hidden);
    const back = app.settings.back;
    dealerHtml = cards.map((c, i) => {
      const hidden = !!c.hidden;
      const extra = hidden ? 'card--peek-wait' : '';
      return cardMarkup(hidden ? null : c, { down: hidden, back, extraClass: extra, cardId: 'd-' + (hidden ? 'hole' : (c.id || i)) });
    }).join('');
    const known = cards.filter((c) => !c.hidden);
    if (known.length) {
      const v = handValue(known);
      dealerValueText = anyHidden ? `${v.value} + ?` : (v.isBust ? `${v.value} · перебор` : (v.isBlackjack ? `${v.value} · блэкджек` : (v.soft ? `${v.value} мягк.` : String(v.value))));
    }
  }
  if (setHtml(els.dealerCards, 'dealer', dealerHtml)) els.dealerCards.dataset.hand = round ? 'dealer' : '';
  if (els.dealerValue.textContent !== dealerValueText) els.dealerValue.textContent = dealerValueText;

  // ----- места -----
  const seated = players.filter((p) => p.seat !== null);
  let seatsHtml = '';
  let bottomHtml = '';
  for (let seat = 0; seat < 6; seat++) {
    const p = seated.find((x) => x.seat === seat);
    if (!p) continue;
    const slot = seatSlot(seat, mySeat);
    const html = renderSeat(app, p, slot);
    if (slot === 'bottom') bottomHtml += html;
    else seatsHtml += html;
  }
  // «своё» место живёт отдельно: на телефоне оно крупно внизу, на ПК — display: contents
  setHtml(els.seats, 'seats', seatsHtml);
  if (els.seatMe) setHtml(els.seatMe, 'seatMe', bottomHtml);
  // число сидящих за столом — для компактной раскладки телефона (см. css/table.css)
  const gameEl = els.seats.closest('.game');
  if (gameEl) {
    const count = String(seated.length);
    if (gameEl.dataset.seats !== count) gameEl.dataset.seats = count;
    const crowd = seated.length > 1 ? '1' : '0';
    if (gameEl.dataset.crowd !== crowd) gameEl.dataset.crowd = crowd;
  }
  // ----- шуз -----
  const si = snap.shoeInfo;
  if (si) {
    const left = Math.max(0, si.cut - si.played);
    els.shoeCount.textContent = `${left} до отрезной`;
    els.shoe.classList.toggle('shoe--low', left <= 20);
    els.shoe.title = `Шуз №${si.shuffleNo}: 6 колод, сыграно ${si.played} из ${si.total}. До отрезной карты ${left}.`;
  } else {
    els.shoeCount.textContent = '';
  }
  // ----- лимиты -----
  const lim = `Ставки ${snap.config.minBet} – ${fmt(snap.config.maxBet)}`;
  if (els.tableLimits.textContent !== lim) els.tableLimits.textContent = lim;

  renderBanner(app, els);
  renderOverlay(app, els);
}

/** Таймер, баннер фазы и доступность кнопок — вызывается по тику. */
export function renderBanner(app, els) {
  bannerImpl(app, els, setHtml);
}

/** Оверлей: лобби ведущего, подключение и ожидание ведущего у гостя. */
export function renderOverlay(app, els) {
  overlayImpl(app, els, setHtml);
}

/** Мгновенная установка активной руки для анимации/подсветки без полного рендера. */
export function renderReactions(app, els) {
  // реакции живут в отдельных DOM-узлах у мест; очистка не требуется
}

export function seatAnchor(app, playerId) {
  // вернуть DOM-элемент места игрока (или его головы)
  const players = app.snapshot ? app.snapshot.players : [];
  const p = players.find((x) => x.id === playerId);
  if (!p || p.seat === null) return null;
  return document.querySelector(`.seat[data-player-id="${CSS.escape(playerId)}"]`);
}