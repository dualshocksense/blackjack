// Сессия за столом и учёт достижений: лучший/худший момент, просадка для «Отбиться»,
// новые жетоны по итогам раунда.

import { handValue } from '../engine/hand.js';
import { rankValue } from '../engine/cards.js';
import { ACHIEVEMENT_BY_ID } from './rewards.js';

/** Новая сессия за столом: счётчик раундов, лучший/худший момент, просадка для «Отбиться». */
export function startSession(app) {
  const me = app.snapshot && app.snapshot.players.find((p) => p.id === app.myId);
  app.session = {
    rounds: 0,
    net: 0,
    best: null,
    worst: null,
    history: [],
    startEquity: me ? me.bankroll - me.debt : 0,
    lowEquity: me ? me.bankroll - me.debt : 0,
  };
}

function hardTwoCardTotal(cards) {
  let sum = 0;
  for (const c of cards) sum += Math.min(10, rankValue(c.r));
  return sum;
}

function prevCardWas20(cards) {
  if (!cards || cards.length < 3) return false;
  const before = cards.slice(0, -1);
  const v = handValue(before);
  return v.value === 20 && !v.soft;
}

/**
 * Учесть результат раунда для местного игрока: сессия, статистика, новые жетоны.
 * Вызывать после того, как снимок фазы settle уже применён (app.snapshot актуален).
 * @returns {string[]} id новых достижений
 */
export function recordResult(app, ev) {
  if (!ev || ev.type !== 'result' || ev.playerId !== app.myId) return [];
  const snap = app.snapshot;
  const profile = app.profile;
  const s = app.session;
  const gained = [];
  if (!profile.achievements) profile.achievements = {};

  if (s) {
    s.rounds += 1;
    s.net += ev.totalProfit;
    const rec = { no: snap.roundNo, profit: ev.totalProfit, label: ev.hands.map((h) => h.label).join(' / '), ts: Date.now() };
    s.history.push(rec);
    if (s.history.length > 120) s.history.shift();
    if (!s.best || ev.totalProfit > s.best.profit) s.best = { no: rec.no, profit: ev.totalProfit };
    if (!s.worst || ev.totalProfit < s.worst.profit) s.worst = { no: rec.no, profit: ev.totalProfit };
  }
  const me = snap && snap.players.find((p) => p.id === app.myId);
  if (s && me) {
    const equity = me.bankroll - me.debt;
    if (equity < s.lowEquity) s.lowEquity = equity;
    if (s.lowEquity <= s.startEquity - 1500 && equity >= s.startEquity) gained.push('comeback');
  }

  const pr = snap && snap.round && snap.round.players[app.myId];
  const hands = pr ? pr.hands : [];
  const cardsOf = (h) => (h.cards || []).filter((c) => c && !c.hidden);
  const outcomes = (ev.hands || []).map((h) => h.outcome);

  if (outcomes.includes('blackjack')) gained.push('blackjack');
  if (outcomes.includes('surrender') === false) {
    for (const h of hands) {
      const cards = cardsOf(h);
      if (cards.length >= 3 && cards[0].r === '7' && cards[1].r === '7') { gained.push('two_sevens'); break; }
    }
    for (const h of hands) {
      const cards = cardsOf(h);
      if (h.doubled && h.result && h.result.profit > 0 && cards.length >= 3 && hardTwoCardTotal(cards.slice(0, 2)) === 11) {
        gained.push('double_11_hit'); break;
      }
    }
    for (const h of hands) {
      if (h.bust && prevCardWas20(cardsOf(h))) { gained.push('bust_20'); break; }
    }
    for (const h of hands) {
      if (h.result && h.result.outcome === 'win' && cardsOf(h).length >= 5) { gained.push('five_card'); break; }
    }
    for (const h of hands) {
      if (h.fromSplit && h.result && (h.result.outcome === 'win' || h.result.outcome === 'blackjack')) { gained.push('split_win'); break; }
    }
  }
  if (ev.sideResults && ev.sideResults.pp && ev.sideResults.pp.mult > 0 && ev.sideResults.pp.profit > 0) gained.push('perfect_pairs');
  if (ev.sideResults && ev.sideResults.p3 && ev.sideResults.p3.mult >= 30) gained.push('21plus3_big');
  if (ev.insuranceResult && ev.insuranceResult.profit > 0) gained.push('insurance_win');
  if (me && me.stats && me.stats.streak >= 3) gained.push('streak3');
  if (ev.totalProfit >= 500) gained.push('big_win');

  const fresh = [];
  const now = Date.now();
  for (const id of gained) {
    if (!profile.achievements[id] && ACHIEVEMENT_BY_ID[id]) {
      profile.achievements[id] = now;
      fresh.push(id);
    }
  }
  return fresh;
}
