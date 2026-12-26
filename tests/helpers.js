import { createGame, addPlayer, dispatch, tick } from '../js/engine/round.js';
import { createShoe } from '../js/engine/shoe.js';

const SUITS_IDX = { '♠': 0, '♥': 1, '♦': 2, '♣': 3 };
let uid = 0;

export function card(r, s) {
  return { id: 't' + (uid++) + '-' + s + '-' + r, r, s };
}
export function cards(...pairs) {
  return pairs.map(([r, s]) => card(r, s));
}

/** Детерминированный ГПСЧ (mulberry32) для тестов и симуляций. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng(max) {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return Math.floor(r * max);
  };
}

/** Создаёт игру с игроками, начинает её и подменяет шуз заданным порядком карт. */
export function riggedGame(playerCount, deck, { bet = 100, now = 1000 } = {}) {
  let state = createGame({ code: 'TEST', now: 0 });
  const ids = [];
  for (let i = 0; i < playerCount; i++) {
    const id = 'p' + (i + 1);
    ids.push(id);
    state = addPlayer(state, { id, name: 'Игрок ' + (i + 1), isHost: i === 0 }, { now: 0 }).state;
  }
  state = dispatch(state, { type: 'start' }, { now }).state;
  const full = createShoe({ decks: 1, rng: mulberry32(1) });
  full.cards = deck.slice();
  state.shoe = full;
  state.shoe.pos = 0;
  state.shoe.cut = deck.length - 1; // не перетасовывать посреди теста
  return { state, ids, now };
}

export function placeBets(state, bets, now) {
  // bets: { id: { main, pp?, p3? } }
  for (const [id, b] of Object.entries(bets)) {
    let rest = b.main;
    while (rest > 0) {
      const chip = [1000, 500, 100, 50, 10].find((c) => c <= rest);
      state = dispatch(state, { type: 'bet', playerId: id, op: 'add', amount: chip }, { now }).state;
      rest -= chip;
    }
    if (b.pp) state = dispatch(state, { type: 'bet', playerId: id, op: 'side', kind: 'pp', amount: b.pp }, { now }).state;
    if (b.p3) state = dispatch(state, { type: 'bet', playerId: id, op: 'side', kind: 'p3', amount: b.p3 }, { now }).state;
  }
  for (const id of Object.keys(bets)) {
    state = dispatch(state, { type: 'bet', playerId: id, op: 'ready' }, { now }).state;
  }
  return state;
}

export function act(state, action, now) {
  return dispatch(state, action, { now }).state;
}

export { createGame, addPlayer, dispatch, tick };
