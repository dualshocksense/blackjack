// Места игроков: рука, ставки, теги (вынесено из table.js).

import { handValue } from '../engine/hand.js';
import { backForPlayer, cardMarkup } from './cards.js';
import { chipMarkup, chipStackMarkup } from './chips.js';
import { escapeHtml, fmt, signed } from './format.js';

function seatStateText(app, player, round) {
  const snap = app.snapshot;
  if (!player.connected) return 'Отключился';
  if (!round) return '';
  if (!round.players[player.id]) {
    if (snap.phase === 'settle') return '';
    return player.seat === 0 && false ? '' : 'Ждёт следующей раздачи';
  }
  return '';
}

function handResultHtml(hand) {
  if (!hand.result) return '';
  const { label, profit, outcome } = hand.result;
  let cls = 'hand-result';
  if (profit > 0) cls += ' hand-result--win';
  else if (profit < 0) cls += ' hand-result--lose';
  else cls += ' hand-result--push';
  const text = profit === 0 ? label : `${label}, ${signed(profit)}`;
  return `<span class="${cls}" role="status">${escapeHtml(text)}</span>`;
}

function renderHand(app, { hand, handIndex, player, pr, isActive, isMe, isDealerZein }) {
  const snap = app.snapshot;
  const pv = app.privateView;
  const peekInfo = (isMe && pv && pv.peek && pv.peek.hand === handIndex) ? pv.peek : null;
  const hasHiddenPeek = hand.cards.some((c) => c.hidden);
  const peekHidden = !!(hand.peek && hand.peek.hidden);
  // фактические карты: для владельца подставляем его карту из privateView
  const realCards = hand.cards.map((c, i) => {
    if (c.hidden && peekInfo && i === hand.cards.length - 1) return peekInfo.card;
    return c;
  });
  const cardsAllKnown = !hand.cards.some((c) => c.hidden) || !!peekInfo;
  const value = cardsAllKnown
    ? handValue(realCards)
    : (() => { const v = handValue(hand.cards.filter((c) => !c.hidden)); return { value: v.value + ' + ?', soft: false, isBlackjack: false, isBust: false }; })();

  const back = backForPlayer(player, app.settings.back);
  const isSettled = snap.phase === 'settle' && hand.result;
  const outcomeClass = isSettled ? (hand.result.profit > 0 ? 'hand--win' : hand.result.profit < 0 ? 'hand--lose' : 'hand--push') : '';
  let cardsHtml = '';
  hand.cards.forEach((c, i) => {
    const hidden = c.hidden;
    let extra = '';
    let cardObj = hidden ? null : c;
    if (hidden && peekInfo && i === hand.cards.length - 1) {
      // карта после удвоения: рубашкой вверх, владелец может потянуть за уголок
      extra = 'card--peek card--peek-hint';
      cardObj = null;
      const cid = `peek-${player.id}-${handIndex}`;
      cardsHtml += cardMarkup(null, { down: true, back, extraClass: extra, cardId: cid });
      return;
    }
    if (hidden) extra = 'card--peek-wait';
    cardsHtml += cardMarkup(cardObj, { down: hidden, back, extraClass: extra, cardId: 'c-' + (c.id || ('h' + i)) });
  });

  let totalCls = 'hand-total';
  if (value.isBust) totalCls += ' hand-total--bust';
  if (value.isBlackjack && !hand.fromSplit) totalCls += ' hand-total--bj';
  const totalText = value.isBust ? `${value.value} · перебор` : (value.isBlackjack && !hand.fromSplit ? `${value.value} · блэкджек` : (value.soft ? `${value.value} мягк.` : String(value.value)));

  const handClasses = ['hand'];
  if (isActive) handClasses.push('hand--active');
  if (isSettled && hand.result.outcome !== 'win' && hand.result.outcome !== 'blackjack' && hand.result.outcome !== 'push') handClasses.push('hand--dim');
  if (outcomeClass) handClasses.push(outcomeClass);

  const betChips = hand.bet > 0 && snap.phase !== 'betting' ? `<span class="hand-bet num" title="Ставка на руке">${chipMarkup(hand.bet >= 500 ? 500 : hand.bet >= 100 ? 100 : hand.bet >= 50 ? 50 : 10, 'xs')}${fmt(hand.bet)}</span>` : '';
  return `<div class="${handClasses.join(' ')}" data-hand="${handIndex}">
    <div class="cards-row">${cardsHtml}</div>
    <div class="hand-meta">
      <span class="${totalCls} num">${totalText}</span>
      ${betChips}
    </div>
    ${handResultHtml(hand)}
  </div>`;
}

export function renderSeat(app, player, slot) {
  const snap = app.snapshot;
  const myId = app.myId;
  const round = snap.round;
  const isMe = player.id === myId;
  const pending = snap.pending[player.id];
  const pr = round && round.players[player.id];
  const activeTurnId = snap.phase === 'turns' ? round && round.activeId : null;
  const inInsurance = snap.phase === 'insurance' && pr && !round.insuranceDone[player.id];
  const isActive = snap.phase === 'turns' && activeTurnId === player.id;

  let handsHtml = '';
  if (pr) {
    const isMyTurn = isActive && isMe;
    handsHtml = pr.hands.map((hand, hi) => renderHand(app, {
      hand, handIndex: hi, player, pr,
      isActive: isActive && pr.handIndex === hi && !(app.mode !== 'local' && false),
      isMe,
    })).join('');
  }

  // ставки в фазе betting
  let betHtml = '';
  const behindOnMe = (snap.behindPending && snap.behindPending[player.id]) || [];
  if (snap.phase === 'betting' && pending) {
    const parts = [];
    if (pending.main > 0) parts.push(chipStackMarkup(pending.main, 'sm'));
    if (pending.pp > 0) parts.push(`<span class="side-tag">Пара <b>${fmt(pending.pp)}</b></span>`);
    if (pending.p3 > 0) parts.push(`<span class="side-tag">21+3 <b>${fmt(pending.p3)}</b></span>`);
    if (pending.ready) parts.push('<span class="seat-ready" title="Ставка сделана">Готов</span>');
    else if (pending.skipped) parts.push('<span class="seat-tag seat-tag--quiet">Пропускает</span>');
    for (const b of behindOnMe) {
      const from = snap.players.find((x) => x.id === b.fromId);
      parts.push(`<span class="seat-behind">${chipMarkup(10, 'xs')}${escapeHtml(from ? from.name : 'Гость')}: ${fmt(b.amount)}</span>`);
    }
    betHtml = parts.join('');
  } else if (pr) {
    const parts = [];
    for (const h of pr.hands) {
      for (const b of h.behind) {
        const from = snap.players.find((x) => x.id === b.fromId);
        parts.push(`<span class="seat-behind">${chipMarkup(10, 'xs')}${escapeHtml(from ? from.name : 'Гость')}: ${fmt(b.amount)}</span>`);
      }
    }
    if (pr.sideBets.pp > 0 && !pr.sideResults) parts.push(`<span class="side-tag">Пара <b>${fmt(pr.sideBets.pp)}</b></span>`);
    if (pr.sideBets.p3 > 0 && !pr.sideResults) parts.push(`<span class="side-tag">21+3 <b>${fmt(pr.sideBets.p3)}</b></span>`);
    if (pr.insurance > 0 && !pr.insuranceResult) parts.push(`<span class="side-tag">Страховка <b>${fmt(pr.insurance)}</b></span>`);
    betHtml = parts.join('');
  }

  const tags = [];
  if (player.isHost) tags.push('<span class="seat-tag seat-tag--quiet" title="Ведущий стола">ведущий</span>');
  if (player.stats && player.stats.streak >= 3) tags.push(`<span class="seat-tag seat-tag--streak" title="Побед подряд: ${player.stats.streak}">серия ×${player.stats.streak}</span>`);
  const stateText = seatStateText(app, player, round) || (inInsurance ? 'Решает насчёт страховки' : '');
  const classes = ['seat', 'seat--' + slot, 'seat--' + player.id];
  if (isMe) classes.push('seat--self');
  if (isActive) classes.push('seat--active');
  if (!player.connected) classes.push('seat--offline');
  if (pr && pr.hands.length > 1) classes.push('seat--multi');

  return `<div class="${classes.join(' ')}" data-seat="${player.seat}" data-player-id="${escapeHtml(player.id)}" data-slot="${slot}">
    <div class="seat-head">
      <span class="seat-name">${escapeHtml(player.name)}</span>
      <span class="seat-bank num" title="Банк">${fmt(player.bankroll)}</span>
      ${player.debt > 0 ? `<span class="seat-debt num" title="Долг заведению">долг ${fmt(player.debt)}</span>` : ''}
      ${tags.join('')}
    </div>
    <div class="seat-hands">${handsHtml}</div>
    <div class="seat-bet">${betHtml}</div>
    ${stateText ? `<div class="seat-state">${escapeHtml(stateText)}</div>` : ''}
  </div>`;
}