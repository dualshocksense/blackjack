// Сценарии анимаций по событиям раунда. Вынесено из animations.js.

import { cardFrontSvg, backForPlayer } from './table.js';
import { prefersReducedMotion } from './anim-core.js';
import { flyCard } from './anim-cards.js';
import { flyChips } from './anim-chips.js';

const STEP_MS = 180;
const REVEAL_FLIGHT_MS = 560;

function findSeat(els, id) {
  if ((!els.seats && !els.seatMe) || !id) return null;
  const seats = [
    ...(els.seats ? els.seats.querySelectorAll('.seat') : []),
    ...(els.seatMe ? els.seatMe.querySelectorAll('.seat') : []),
  ];
  for (const s of seats) if (s.dataset.playerId === id) return s;
  return null;
}

function findDealtTarget(els, ev) {
  const to = ev.to || {};
  if (to.kind === 'dealer') {
    const cards = els.dealerCards.querySelectorAll('.card');
    if (ev.card) {
      for (const c of cards) if (c.dataset.cardId === 'd-' + ev.card.id) return c;
    }
    return cards[cards.length - 1] || null;
  }
  const seat = findSeat(els, to.id);
  if (!seat) return null;
  const hand = seat.querySelector(`.hand[data-hand="${Number(to.hand) || 0}"]`);
  if (!hand) return null;
  const cards = hand.querySelectorAll('.card');
  return cards[cards.length - 1] || null;
}

/**
 * Проиграть события снимка: раздача, открытие карт, фишки результатов.
 * Вызывается ПОСЛЕ renderTable: целевые карты уже в DOM.
 * hooks: { onResult(ev), onShuffle(), onShuffleReveal(), onDealSound? }
 */
export function playEvents(events, app, els) {
  if (!Array.isArray(events) || !events.length) return;
  if (prefersReducedMotion()) return;
  let delay = 0;
  const shoe = els.shoe;
  const dealerZone = els.dealerZone || els.dealerCards;
  const waitingForDealer = () => events.some((e) => e.type === 'reveal' || (e.type === 'dealt' && e.to && e.to.kind === 'dealer'));

  for (const ev of events) {
    if (ev.type === 'dealt') {
      const target = findDealtTarget(els, ev);
      if (!target) continue;
      const card = ev.card || null;
      const down = !!ev.hidden || !card;
      let back = app.settings.back;
      if (ev.to && ev.to.kind === 'player') {
        const p = app.snapshot && app.snapshot.players.find((x) => x.id === ev.to.id);
        back = backForPlayer(p, back);
      }
      flyCard(shoe, target, {
        delay,
        down,
        back,
        faceHtml: card ? cardFrontSvg(card) : '',
        layer: document.body,
      });
      delay += STEP_MS;
    } else if (ev.type === 'reveal') {
      const to = ev.to || {};
      if (to.kind === 'dealer') {
        const cards = els.dealerCards.querySelectorAll('.card');
        const target = cards[to.index || 1] || cards[cards.length - 1];
        if (target) {
          flyCard(shoe, target, {
            delay,
            flip: true,
            back: app.settings.back,
            faceHtml: ev.card ? cardFrontSvg(ev.card) : '',
            duration: REVEAL_FLIGHT_MS,
          });
          delay += REVEAL_FLIGHT_MS - 40;
        }
      }
    }
  }

  // фишки результатов летят после карт
  const chipBase = Math.min(delay, 1400);
  let resultIdx = 0;
  for (const ev of events) {
    if (ev.type !== 'result') continue;
    const seat = findSeat(els, ev.playerId);
    if (!seat) continue;
    const total = Number(ev.totalProfit) || 0;
    const d = chipBase + resultIdx * 220;
    resultIdx += 1;
    if (total > 0) {
      const src = dealerZone || seat;
      flyChips(src, seat, Math.max(10, Math.min(total, 2000)), { delay: d + 160 });
    } else if (total < 0) {
      flyChips(seat, dealerZone || seat, Math.max(10, Math.min(-total, 2000)), { delay: d + 160, rotate: 1 });
    }
    if (resultIdx >= 6) break;
  }
  void waitingForDealer;
}