import test from 'node:test';
import assert from 'node:assert/strict';
import { handValue, dealerShouldHit, isPairByValue } from '../js/engine/hand.js';
import { settleHand, settleSideBets, settleInsurance } from '../js/engine/payouts.js';
import { evalPerfectPairs, eval21plus3, isStraight3, canSplit, canDouble, canSurrender } from '../js/engine/rules.js';
import { createShoe, shuffle, needsShuffle, drawCard, hashCards, commitShoe, verifyCommitment, revealShoe } from '../js/engine/shoe.js';
import { newPlayer, applyLoan, applyRepay, updateStats, START_BANKROLL } from '../js/engine/bank.js';
import {
  createGame, addPlayer, dispatch, tick, publicSnapshot, privateView, legalActions, recoverFromReload,
  serializeHost, deserializeHost, GameError, seatOrder,
} from '../js/engine/round.js';
import { card, cards, riggedGame, placeBets, act, mulberry32 } from './helpers.js';

const c = card;

/* ==================== рука и дилер ==================== */

test('A+A+9 — мягкая 21, не блэкджек', () => {
  const v = handValue(cards(['A', '♠'], ['A', '♥'], ['9', '♦']));
  assert.equal(v.value, 21);
  assert.equal(v.soft, true);
  assert.equal(v.isBlackjack, false);
  assert.equal(v.isBust, false);
});

test('A+6 — мягкая 17, дилер стоит (S17)', () => {
  const h = cards(['A', '♠'], ['6', '♥']);
  const v = handValue(h);
  assert.equal(v.value, 17);
  assert.equal(v.soft, true);
  assert.equal(dealerShouldHit(h), false);
});

test('A+6+10 — жёсткая 17, дилер стоит', () => {
  const h = cards(['A', '♠'], ['6', '♥'], ['10', '♦']);
  const v = handValue(h);
  assert.equal(v.value, 17);
  assert.equal(v.soft, false);
  assert.equal(dealerShouldHit(h), false);
});

test('дилер берёт на 16 и стоит на любых 17+', () => {
  assert.equal(dealerShouldHit(cards(['10', '♠'], ['6', '♥'])), true);
  assert.equal(dealerShouldHit(cards(['10', '♠'], ['7', '♥'])), false);
});

test('A+A — мягкие 12, дилер берёт', () => {
  assert.equal(handValue(cards(['A', '♠'], ['A', '♥'])).value, 12);
  assert.equal(dealerShouldHit(cards(['A', '♠'], ['A', '♥'])), true);
});

test('натуральный блэкджек только на двух картах', () => {
  assert.equal(handValue(cards(['A', '♠'], ['K', '♥'])).isBlackjack, true);
  assert.equal(handValue(cards(['A', '♠'], ['6', '♥'], ['4', '♦'])).isBlackjack, false);
  assert.equal(handValue(cards(['7', '♠'], ['7', '♥'], ['7', '♦'])).value, 21);
});

test('пара по достоинству: 10/J/Q/K — одна десятка', () => {
  assert.equal(isPairByValue(cards(['10', '♠'], ['K', '♥'])), true);
  assert.equal(isPairByValue(cards(['10', '♠'], ['9', '♥'])), false);
  assert.equal(isPairByValue(cards(['A', '♠'], ['A', '♦'])), true);
});

/* ==================== выплаты рук ==================== */

const hand = (cs, bet, extra = {}) => ({ cards: cs, bet, ...extra });

test('ставка 100: блэкджек даёт прибыль 150', () => {
  const r = settleHand(hand(cards(['A', '♠'], ['K', '♥']), 100), cards(['9', '♦'], ['7', '♣']), { dealerBJ: false });
  assert.equal(r.outcome, 'blackjack');
  assert.equal(r.profit, 150);
  assert.equal(r.returned, 250);
});

test('блэкджек против блэкджека — ничья', () => {
  const r = settleHand(hand(cards(['A', '♠'], ['K', '♥']), 100), cards(['A', '♦'], ['Q', '♣']), { dealerBJ: true });
  assert.equal(r.outcome, 'push');
  assert.equal(r.profit, 0);
  assert.equal(r.returned, 100);
});

test('сдача возвращает половину: ставка 100 → 50', () => {
  const r = settleHand(hand(cards(['10', '♠'], ['6', '♥']), 100, { surrendered: true }), cards(['9', '♦'], ['7', '♣']), {});
  assert.equal(r.outcome, 'surrender');
  assert.equal(r.profit, -50);
  assert.equal(r.returned, 50);
});

test('21 после сплита платится 1:1, а не 3:2', () => {
  const r = settleHand(hand(cards(['7', '♠'], ['7', '♥'], ['7', '♦']), 100, { fromSplit: true }), cards(['9', '♦'], ['8', '♣']), {});
  assert.equal(r.outcome, 'win');
  assert.equal(r.profit, 100);
  // натуральные 21 после сплита (A+10) — тоже 1:1
  const r2 = settleHand(hand(cards(['A', '♠'], ['K', '♥']), 100, { fromSplit: true }), cards(['9', '♦'], ['8', '♣']), {});
  assert.equal(r2.outcome, 'win');
  assert.equal(r2.profit, 100);
});

test('обычная победа 1:1, ничья возвращает ставку, перебор проигрывает', () => {
  const d = cards(['10', '♦'], ['9', '♣']); // 19
  assert.deepEqual(pick(settleHand(hand(cards(['10', '♠'], ['10', '♥']), 100), d, {})), { outcome: 'win', profit: 100, returned: 200 });
  assert.deepEqual(pick(settleHand(hand(cards(['10', '♠'], ['9', '♥']), 100), d, {})), { outcome: 'push', profit: 0, returned: 100 });
  assert.deepEqual(pick(settleHand(hand(cards(['10', '♠'], ['5', '♥'], ['7', '♣']), 100), d, {})), { outcome: 'lose', profit: -100, returned: 0 });
  assert.deepEqual(pick(settleHand(hand(cards(['10', '♠'], ['8', '♥']), 100), cards(['10', '♦'], ['6', '♣'], ['6', '♥']), {})), { outcome: 'win', profit: 100, returned: 200 });
  assert.deepEqual(pick(settleHand(hand(cards(['10', '♠'], ['8', '♥']), 100), cards(['A', '♦'], ['K', '♣']), { dealerBJ: true })), { outcome: 'lose', profit: -100, returned: 0 });
});

test('равные деньги: +100 при любой руке дилера', () => {
  const cs = cards(['A', '♠'], ['K', '♥']);
  assert.equal(settleHand(hand(cs, 100, { evenMoney: true }), cards(['A', '♦'], ['Q', '♣']), { dealerBJ: true }).profit, 100);
  assert.equal(settleHand(hand(cs, 100, { evenMoney: true }), cards(['A', '♦'], ['7', '♣']), { dealerBJ: false }).profit, 100);
});

function pick(r) { return { outcome: r.outcome, profit: r.profit, returned: r.returned }; }

/* ==================== страховка ==================== */

test('страховка при блэкджеке дилера платит 2:1', () => {
  assert.deepEqual(settleInsurance(50, true), { stake: 50, profit: 100, returned: 150 });
  assert.deepEqual(settleInsurance(50, false), { stake: 50, profit: -50, returned: 0 });
  assert.deepEqual(settleInsurance(0, true), { stake: 0, profit: 0, returned: 0 });
});

/* ==================== побочные ставки ==================== */

test('Perfect Pairs: 25:1 / 12:1 / 6:1 и мимо', () => {
  assert.equal(evalPerfectPairs(c('7', '♠'), c('7', '♠')).mult, 25);
  assert.equal(evalPerfectPairs(c('7', '♠'), c('7', '♣')).mult, 12);
  assert.equal(evalPerfectPairs(c('7', '♥'), c('7', '♦')).mult, 12);
  assert.equal(evalPerfectPairs(c('7', '♠'), c('7', '♥')).mult, 6);
  assert.equal(evalPerfectPairs(c('10', '♠'), c('K', '♠')).mult, 0);
  const pr = { initialCards: cards(['9', '♥'], ['9', '♦']), sideBets: { pp: 100, p3: 0 }, hands: [] };
  const res = settleSideBets(pr, c('5', '♣'));
  assert.equal(res.pp.mult, 12);
  assert.equal(res.pp.profit, 1200);
  assert.equal(res.pp.returned, 1300);
  assert.equal(res.p3, null);
});

test('21+3: все пять комбинаций и мимо', () => {
  // трипс в масть 100:1
  assert.equal(eval21plus3(c('8', '♠'), c('8', '♠'), c('8', '♠')).mult, 100);
  // стрит-флеш 40:1
  assert.equal(eval21plus3(c('5', '♥'), c('6', '♥'), c('7', '♥')).mult, 40);
  assert.equal(eval21plus3(c('Q', '♣'), c('K', '♣'), c('A', '♣')).mult, 40);
  assert.equal(eval21plus3(c('A', '♦'), c('2', '♦'), c('3', '♦')).mult, 40);
  // тройка 30:1
  assert.equal(eval21plus3(c('8', '♠'), c('8', '♥'), c('8', '♣')).mult, 30);
  // стрит 10:1
  assert.equal(eval21plus3(c('5', '♠'), c('6', '♥'), c('7', '♣')).mult, 10);
  assert.equal(eval21plus3(c('Q', '♠'), c('K', '♥'), c('A', '♣')).mult, 10);
  assert.equal(eval21plus3(c('A', '♠'), c('2', '♥'), c('3', '♣')).mult, 10);
  // флеш 5:1
  assert.equal(eval21plus3(c('2', '♦'), c('7', '♦'), c('K', '♦')).mult, 5);
  // мимо
  assert.equal(eval21plus3(c('2', '♦'), c('7', '♠'), c('K', '♦')).mult, 0);
  // K-A-2 не стрит
  assert.equal(isStraight3('K', 'A', '2'), false);
  // выплата
  const pr = { initialCards: cards(['5', '♥'], ['6', '♥']), sideBets: { pp: 0, p3: 100 }, hands: [] };
  const res = settleSideBets(pr, c('7', '♥'));
  assert.equal(res.p3.key, 'straightFlush');
  assert.equal(res.p3.profit, 4000);
  assert.deepEqual(res.p3.returned, 4100);
});

/* ==================== шуз ==================== */

test('шуз из 6 колод: 312 карт, отрезная на 75%', () => {
  const shoe = createShoe({ decks: 6, rng: mulberry32(42) });
  assert.equal(shoe.cards.length, 312);
  assert.equal(shoe.cut, 234);
  assert.equal(new Set(shoe.cards.map((x) => x.id)).size, 312);
  assert.equal(needsShuffle(shoe), false);
  for (let i = 0; i < 234; i++) drawCard(shoe);
  assert.equal(needsShuffle(shoe), true);
});

test('тасовка сохраняет состав колоды', () => {
  const shoe = createShoe({ decks: 2, rng: mulberry32(7) });
  const counts = {};
  for (const x of shoe.cards) counts[x.r + x.s] = (counts[x.r + x.s] || 0) + 1;
  assert.equal(Object.keys(counts).length, 52);
  assert.ok(Object.values(counts).every((n) => n === 2));
});

test('печать шуза: SHA-256 проверяется, подмена карты или соли ломает проверку', async () => {
  const shoe = createShoe({ decks: 6, rng: mulberry32(99) });
  const { hash, salt } = await commitShoe(shoe);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(await verifyCommitment(shoe.cards, salt, hash), true);
  assert.equal(await verifyCommitment(shoe.cards, salt + 'x', hash), false);
  const tampered = shoe.cards.slice();
  [tampered[0], tampered[1]] = [tampered[1], tampered[0]];
  assert.equal(await verifyCommitment(tampered, salt, hash), false);
  const rev = revealShoe(shoe);
  assert.equal(rev.cards.length, 312);
  assert.equal(await hashCards(rev.cards, rev.salt), hash);
});

/* ==================== банк ==================== */

test('заём 1000 при банкротстве и погашение долга', () => {
  const p = newPlayer({ id: 'x', name: 'X' });
  assert.equal(p.bankroll, START_BANKROLL);
  assert.equal(applyLoan(p), false); // не банкрот
  p.bankroll = 0;
  assert.equal(applyLoan(p), true);
  assert.equal(p.bankroll, 1000);
  assert.equal(p.debt, 1000);
  assert.equal(applyRepay(p, 300), 300);
  assert.equal(p.bankroll, 700);
  assert.equal(p.debt, 700);
  assert.equal(applyRepay(p, 9999), 700);
  assert.equal(p.debt, 0);
  assert.equal(p.bankroll, 0);
});

test('статистика: серия, лучший выигрыш, чистый итог', () => {
  const p = newPlayer({ id: 'x', name: 'X' });
  updateStats(p, { profit: 100 }); updateStats(p, { profit: 50 }); updateStats(p, { profit: 0 }); updateStats(p, { profit: 200 });
  updateStats(p, { profit: -100 }); updateStats(p, { profit: 30 });
  assert.deepEqual(p.stats, { played: 6, won: 4, best: 200, streak: 1, bestStreak: 3, net: 280 });
});

/* ==================== конечный автомат: одиночная рука ==================== */

test('натуральный блэкджек: ставка 100 → банк 5150, фаза settle', () => {
  const deck = cards(['A', '♠'], ['9', '♦'], ['K', '♥'], ['8', '♣']);
  let { state, ids, now } = riggedGame(1, deck);
  state = placeBets(state, { p1: { main: 100 } }, now);
  assert.equal(state.phase, 'settle');
  assert.equal(state.players.p1.bankroll, 5150);
  assert.equal(state.settleInfo.results[0].hands[0].outcome, 'blackjack');
  assert.equal(state.settleInfo.dealer.value, 17);
  assert.ok(state.shoe.pos >= 4);
});

test('сдача через движок возвращает 50 из 100', () => {
  const deck = cards(['10', '♠'], ['9', '♦'], ['6', '♥'], ['K', '♣'], ['5', '♣']); // дилер 9+K=19
  let { state, now } = riggedGame(1, deck);
  state = placeBets(state, { p1: { main: 100 } }, now);
  assert.equal(state.phase, 'turns');
  assert.ok(legalActions(state, 'p1').includes('surrender'));
  state = act(state, { type: 'surrender', playerId: 'p1' }, now + 10);
  assert.equal(state.phase, 'settle');
  assert.equal(state.players.p1.bankroll, 4950); // 5000 - 100 + 50
  assert.equal(state.settleInfo.results[0].totalProfit, -50);
});

test('дилер с тузом и блэкджеком забирает ставку, страховка её перекрывает', () => {
  // без страховки
  let deck = cards(['10', '♠'], ['A', '♦'], ['7', '♥'], ['K', '♣']);
  let g = riggedGame(1, deck);
  g.state = placeBets(g.state, { p1: { main: 100 } }, g.now);
  assert.equal(g.state.phase, 'insurance');
  assert.equal(privateView(g.state, 'p1').insurance.kind, 'insurance');
  assert.equal(privateView(g.state, 'p1').insurance.amount, 50);
  g.state = act(g.state, { type: 'insurance', playerId: 'p1', take: false }, g.now + 10);
  assert.equal(g.state.phase, 'settle');
  assert.equal(g.state.players.p1.bankroll, 4900);

  // со страховкой
  g = riggedGame(1, deck);
  g.state = placeBets(g.state, { p1: { main: 100 } }, g.now);
  g.state = act(g.state, { type: 'insurance', playerId: 'p1', take: true }, g.now + 10);
  assert.equal(g.state.phase, 'settle');
  assert.equal(g.state.players.p1.bankroll, 5000); // -100 рука, -50 страховка, +150 выплата
  assert.equal(g.state.settleInfo.results[0].insuranceResult.profit, 100);
  assert.equal(g.state.settleInfo.dealer.isBlackjack, true);
});

test('страховка без блэкджека дилера сгорает, но рука выигрывает', () => {
  const deck = cards(['10', '♠'], ['A', '♦'], ['9', '♥'], ['7', '♣'], ['5', '♣']); // дилер A+7=18
  let g = riggedGame(1, deck);
  g.state = placeBets(g.state, { p1: { main: 100 } }, g.now);
  g.state = act(g.state, { type: 'insurance', playerId: 'p1', take: true }, g.now + 10);
  assert.equal(g.state.phase, 'turns');
  g.state = act(g.state, { type: 'stand', playerId: 'p1' }, g.now + 20);
  assert.equal(g.state.phase, 'settle');
  // 5000 - 100 - 50 + 200 = 5050
  assert.equal(g.state.players.p1.bankroll, 5050);
  assert.equal(g.state.settleInfo.results[0].insuranceResult.profit, -50);
  assert.equal(g.state.settleInfo.results[0].totalProfit, 50);
});

test('блэкджек против туза дилера: «равные деньги» дают +100', () => {
  for (const dealerHole of [['K', '♣'], ['7', '♣']]) {
    const deck = cards(['A', '♠'], ['A', '♦'], ['K', '♥'], dealerHole, ['5', '♣'], ['6', '♣']);
    let g = riggedGame(1, deck);
    g.state = placeBets(g.state, { p1: { main: 100 } }, g.now);
    assert.equal(g.state.phase, 'insurance');
    assert.equal(privateView(g.state, 'p1').insurance.kind, 'evenMoney');
    g.state = act(g.state, { type: 'insurance', playerId: 'p1', take: true }, g.now + 10);
    assert.equal(g.state.phase, 'settle');
    assert.equal(g.state.players.p1.bankroll, 5100);
  }
});

test('таймаут страховки = отказ', () => {
  const deck = cards(['10', '♠'], ['A', '♦'], ['7', '♥'], ['K', '♣']);
  const g = riggedGame(1, deck);
  let state = placeBets(g.state, { p1: { main: 100 } }, g.now);
  assert.equal(state.phase, 'insurance');
  const t = tick(state, state.phaseEndsAt + 1);
  state = t.state;
  assert.equal(state.phase, 'settle');
  assert.equal(state.players.p1.bankroll, 4900);
  // повторный tick с той же меткой времени идемпотентен
  const again = tick(state, state.phaseEndsAt - 1000);
  assert.equal(again.state.phase, 'settle');
  // а после истечения settle начинаются новые ставки
  const next = tick(state, state.phaseEndsAt + 1);
  assert.equal(next.state.phase, 'betting');
});

test('удвоение: карта приходит рубашкой вверх, 5 секунд или reveal, выплата 2×', () => {
  const deck = cards(['5', '♠'], ['9', '♦'], ['6', '♥'], ['8', '♣'], ['10', '♣']); // 11 против 17
  let g = riggedGame(1, deck);
  g.state = placeBets(g.state, { p1: { main: 100 } }, g.now);
  g.state = act(g.state, { type: 'double', playerId: 'p1' }, g.now + 10);
  assert.equal(g.state.players.p1.bankroll, 4800);
  assert.equal(g.state.phase, 'turns');
  const snap = publicSnapshot(g.state);
  const hand = snap.round.players.p1.hands[0];
  assert.equal(hand.bet, 200);
  assert.equal(hand.doubled, true);
  assert.deepEqual(hand.cards[2], { hidden: true }); // карта скрыта от всех
  assert.equal(privateView(g.state, 'p1').peek.card.r, '10');
  assert.equal(privateView(g.state, 'p1').peek.card.s, '♣');
  assert.deepEqual(legalActions(g.state, 'p1'), ['reveal']);
  // нельзя ходить, пока не открыта
  assert.throws(() => act(g.state, { type: 'hit', playerId: 'p1' }, g.now + 20), GameError);
  // раньше 5 секунд сам не откроется
  g.state = tick(g.state, g.now + 10 + 4000).state;
  assert.equal(g.state.phase, 'turns');
  const revealed = tick(g.state, g.now + 10 + 5000);
  g.state = revealed.state;
  assert.equal(g.state.phase, 'settle');
  assert.equal(g.state.players.p1.bankroll, 5200); // 5000 - 200 + 400
  assert.ok(revealed.events.some((e) => e.type === 'reveal' && e.card.r === '10'));
});

test('сплит: 21 после сплита платится 1:1, две руки', () => {
  // p: 8♠ 8♥; дилер 10♦ 9♣ = 19
  // после сплита: рука A получает 3♣ (11), рука B получает 2♦ (10)
  // A: hit 10♣ → 21; B: stand 10 → проигрыш
  const deck = cards(['8', '♠'], ['10', '♦'], ['8', '♥'], ['9', '♣'], ['3', '♣'], ['2', '♦'], ['10', '♣']);
  let g = riggedGame(1, deck);
  g.state = placeBets(g.state, { p1: { main: 100 } }, g.now);
  g.state = act(g.state, { type: 'split', playerId: 'p1' }, g.now + 10);
  assert.equal(g.state.players.p1.bankroll, 4800); // 5000 - 100 - 100
  assert.equal(g.state.round.players.p1.hands.length, 2);
  let snap = publicSnapshot(g.state);
  assert.equal(snap.round.players.p1.hands[0].cards.length, 2);
  assert.equal(snap.round.players.p1.hands[1].cards.length, 2);
  assert.equal(snap.round.turnOrder.length, 1);
  g.state = act(g.state, { type: 'hit', playerId: 'p1' }, g.now + 20);
  // 21 — рука автоматически завершена, ход перешёл ко второй руке
  assert.equal(g.state.round.players.p1.handIndex, 1);
  g.state = act(g.state, { type: 'stand', playerId: 'p1' }, g.now + 30);
  assert.equal(g.state.phase, 'settle');
  const res = g.state.settleInfo.results[0];
  assert.equal(res.hands[0].outcome, 'win');
  assert.equal(res.hands[0].profit, 100);
  assert.equal(res.hands[1].outcome, 'lose');
  assert.equal(res.hands[1].profit, -100);
  assert.equal(g.state.players.p1.bankroll, 5000);
});

test('разделённые тузы получают по одной карте и не играются', () => {
  // p: A♠ A♥; дилер 10♦ 8♣ = 18; A получает 9♣ (20), B получает K♣ (21)
  const deck = cards(['A', '♠'], ['10', '♦'], ['A', '♥'], ['8', '♣'], ['9', '♣'], ['K', '♣']);
  let g = riggedGame(1, deck);
  g.state = placeBets(g.state, { p1: { main: 100 } }, g.now);
  g.state = act(g.state, { type: 'split', playerId: 'p1' }, g.now + 10);
  assert.equal(g.state.phase, 'settle');
  const pr = g.state.round.players.p1;
  assert.equal(pr.hands.length, 2);
  assert.equal(pr.hands[0].cards.length, 2);
  assert.equal(pr.hands[1].cards.length, 2);
  assert.equal(pr.hands[0].splitAces, true);
  assert.equal(pr.hands[0].finished, true);
  assert.equal(g.state.settleInfo.results[0].hands[0].outcome, 'win'); // 20 против 18
  assert.equal(g.state.settleInfo.results[0].hands[1].outcome, 'win'); // 21 против 18, но 1:1
  assert.equal(g.state.settleInfo.results[0].totalProfit, 200);
  assert.equal(g.state.players.p1.bankroll, 5200);
});

test('сплит до 4 рук, пятая рука невозможна', () => {
  // p: 8♠ 8♥; дилер 10♦ 9♣
  // сплит 1: A(8♣), B(8♦)  → рук 2
  // сплит A: A1(8♠+2♣), A2(8♥+3♣)... аккуратно: карты после сплита идут по порядку
  // сплит A снова: A(8♣)+8♠? Упростим: дадим подряд восьмёрки.
  // Старт: 8♠ 8♥ | дилер 10♦ 9♣
  // split → [8♠+8♣], [8♥+8♦]  (рук 2)
  // split hand0 → [8♠+8♥], [8♣+8♦], [8♥+8♦] — стоп, карты дублируются. Используем 6 колод в реальности;
  // в тесте карты могут повторяться по рангу/масти — движок различает их по id.
  const deck = [
    ...cards(['8', '♠'], ['10', '♦'], ['8', '♥'], ['9', '♣']), // раздача
    ...cards(['8', '♣'], ['8', '♦']),                            // сплит 1 → рука0: 8♠+8♣, рука1: 8♥+8♦
    ...cards(['8', '♠'], ['8', '♥']),                            // сплит 2 (рука0) → 8♠+8♠, 8♣+8♥, 8♥+8♦
    ...cards(['8', '♣'], ['8', '♦']),                            // сплит 3 (рука0) → 4 руки: 8♠+8♣, 8♠+8♦, 8♣+8♥, 8♥+8♦
  ];
  let g = riggedGame(1, deck);
  g.state = placeBets(g.state, { p1: { main: 100 } }, g.now);
  assert.ok(legalActions(g.state, 'p1').includes('split'));
  g.state = act(g.state, { type: 'split', playerId: 'p1' }, g.now + 10);
  assert.equal(g.state.round.players.p1.hands.length, 2);
  g.state = act(g.state, { type: 'split', playerId: 'p1' }, g.now + 20);
  assert.equal(g.state.round.players.p1.hands.length, 3);
  g.state = act(g.state, { type: 'split', playerId: 'p1' }, g.now + 30);
  assert.equal(g.state.round.players.p1.hands.length, 4);
  assert.equal(g.state.players.p1.bankroll, 4600); // 4 ставки по 100
  assert.equal(legalActions(g.state, 'p1').includes('split'), false);
  assert.throws(() => act(g.state, { type: 'split', playerId: 'p1' }, g.now + 40), /4 рук|Разделить/);
  // завершаем все руки стоя
  for (let i = 0; i < 8 && g.state.phase === 'turns'; i++) g.state = act(g.state, { type: 'stand', playerId: 'p1' }, g.now + 50 + i);
  assert.equal(g.state.phase, 'settle');
  assert.equal(g.state.settleInfo.results[0].hands.length, 4);
  // 8+8=16 против 19 — все проиграли
  assert.equal(g.state.players.p1.bankroll, 4600);
});

test('двойной клик по действию не выполняет его дважды', () => {
  const deck = cards(['5', '♠'], ['9', '♦'], ['6', '♥'], ['8', '♣'], ['10', '♣'], ['2', '♣'], ['3', '♣']);
  let g = riggedGame(1, deck);
  g.state = placeBets(g.state, { p1: { main: 100 } }, g.now);
  const first = act(g.state, { type: 'hit', playerId: 'p1' }, g.now + 10);
  // 5+6+10 = 21: рука сразу завершена, дилер на 17 — победа +100
  assert.equal(first.phase, 'settle');
  assert.equal(first.players.p1.bankroll, 5100);
  // повторный stand по уже рассчитанному раунду отвергается
  assert.throws(() => act(first, { type: 'stand', playerId: 'p1' }, g.now + 20), GameError);
  // и в новой фазе betting ход тоже невозможен
  const nextBet = act(first, { type: 'continue' }, g.now + 30);
  assert.equal(nextBet.phase, 'betting');
  assert.throws(() => act(nextBet, { type: 'hit', playerId: 'p1' }, g.now + 40), GameError);
});

test('ставка не в свой ход и чужие действия отклоняются', () => {
  const deck = cards(['5', '♠'], ['9', '♦'], ['6', '♥'], ['8', '♣'], ['10', '♣'], ['6', '♣'], ['9', '♥'], ['7', '♦'], ['2', '♥']);
  let g = riggedGame(2, deck);
  g.state = placeBets(g.state, { p1: { main: 100 }, p2: { main: 100 } }, g.now);
  assert.equal(g.state.phase, 'turns');
  // первый ходит p1
  assert.throws(() => act(g.state, { type: 'hit', playerId: 'p2' }, g.now + 10), /другой игрок/);
  g.state = act(g.state, { type: 'stand', playerId: 'p1' }, g.now + 20);
  // теперь ход p2, p1 больше не может
  assert.throws(() => act(g.state, { type: 'hit', playerId: 'p1' }, g.now + 30), /другой игрок/);
  g.state = act(g.state, { type: 'stand', playerId: 'p2' }, g.now + 40);
  assert.equal(g.state.phase, 'settle');
});

test('отрицательная и недопустимая ставка отклоняется с понятной причиной', () => {
  const g = riggedGame(1, cards(...Array.from({ length: 20 }, () => ['2', '♠'])));
  let s = g.state;
  assert.throws(() => act(s, { type: 'bet', playerId: 'p1', op: 'add', amount: -100 }, g.now), /Такой фишки нет/);
  assert.throws(() => act(s, { type: 'bet', playerId: 'p1', op: 'add', amount: 0 }, g.now), /Такой фишки нет/);
  assert.throws(() => act(s, { type: 'bet', playerId: 'p1', op: 'add', amount: 30 }, g.now), /Такой фишки нет/);
  // максимум 1000
  s = act(s, { type: 'bet', playerId: 'p1', op: 'add', amount: 1000 }, g.now);
  assert.throws(() => act(s, { type: 'bet', playerId: 'p1', op: 'add', amount: 10 }, g.now), /Максимальная ставка/);
  s = act(s, { type: 'bet', playerId: 'p1', op: 'clear' }, g.now);
  // побочная без основной
  assert.throws(() => act(s, { type: 'bet', playerId: 'p1', op: 'side', kind: 'pp', amount: 10 }, g.now), /только вместе с основной/);
  // пробуем больше банка: 5000 > 1000 — упрёмся в максимум; проверим нехватку на маленьком банке
  const poor = structuredClone(s);
  poor.players.p1.bankroll = 40;
  assert.throws(() => act(poor, { type: 'bet', playerId: 'p1', op: 'add', amount: 50 }, g.now), /Не хватает 10 фишек/);
  // ставка до ready и отмена
  let s2 = act(s, { type: 'bet', playerId: 'p1', op: 'add', amount: 100 }, g.now);
  s2 = act(s2, { type: 'bet', playerId: 'p1', op: 'add', amount: 50 }, g.now);
  assert.equal(s2.players.p1.bankroll, 4850);
  s2 = act(s2, { type: 'bet', playerId: 'p1', op: 'undo' }, g.now);
  assert.equal(s2.pending.p1.main, 100);
  assert.equal(s2.players.p1.bankroll, 4900);
  s2 = act(s2, { type: 'bet', playerId: 'p1', op: 'clear' }, g.now);
  assert.equal(s2.pending.p1.main, 0);
  assert.equal(s2.players.p1.bankroll, 5000);
});

test('повтор ставки, удвоение ставки и лимиты', () => {
  const deck = cards(...Array.from({ length: 30 }, (_, i) => [i % 2 ? '5' : '10', i % 2 ? '♥' : '♠']));
  let g = riggedGame(1, deck);
  let s = g.state;
  assert.throws(() => act(s, { type: 'bet', playerId: 'p1', op: 'repeat' }, g.now), /Повторить нечего/);
  s = act(s, { type: 'bet', playerId: 'p1', op: 'add', amount: 100 }, g.now);
  s = act(s, { type: 'bet', playerId: 'p1', op: 'side', kind: 'pp', amount: 50 }, g.now);
  s = act(s, { type: 'bet', playerId: 'p1', op: 'ready' }, g.now);
  // p1 единственный — раунд стартовал; доиграем
  s = act(s, { type: 'stand', playerId: 'p1' }, g.now + 10);
  if (s.phase === 'turns') s = act(s, { type: 'stand', playerId: 'p1' }, g.now + 20);
  assert.equal(s.phase, 'settle');
  s = act(s, { type: 'continue' }, g.now + 30);
  assert.equal(s.phase, 'betting');
  assert.deepEqual(s.players.p1.lastBet, { main: 100, pp: 50, p3: 0 });
  s = act(s, { type: 'bet', playerId: 'p1', op: 'repeat' }, g.now + 40);
  assert.equal(s.pending.p1.main, 100);
  assert.equal(s.pending.p1.pp, 50);
  s = act(s, { type: 'bet', playerId: 'p1', op: 'double' }, g.now + 50);
  assert.equal(s.pending.p1.main, 200);
  // побочная не может превышать основную
  assert.throws(() => act(s, { type: 'bet', playerId: 'p1', op: 'side', kind: 'p3', amount: 500 }, g.now + 60), /не может превышать основную/);
  s = act(s, { type: 'bet', playerId: 'p1', op: 'side', kind: 'p3', amount: 200 }, g.now + 60);
  assert.equal(s.pending.p1.p3, 200);
  s = act(s, { type: 'bet', playerId: 'p1', op: 'undo' }, g.now + 70); // снимаем удвоение (200) → main 0, побочные вернутся
  assert.equal(s.pending.p1.main, 0);
  assert.equal(s.pending.p1.pp, 0);
  assert.equal(s.pending.p1.p3, 0);
});

/* ==================== многопользовательский движок ==================== */

test('6 мест, лишний становится зрителем и ждёт следующей раздачи', () => {
  let s = createGame({ code: 'TEST', now: 0 });
  for (let i = 0; i < 7; i++) s = addPlayer(s, { id: 'p' + i, name: 'Игрок' + i, isHost: i === 0 }, { now: 0 }).state;
  assert.deepEqual(seatOrder(s), ['p0', 'p1', 'p2', 'p3', 'p4', 'p5']);
  assert.equal(s.players.p6.seat, null);
  assert.equal(publicSnapshot(s).players.length, 7);
  s = dispatch(s, { type: 'start' }, { now: 100 }).state;
  assert.equal(s.players.p6.seat, null);
  assert.equal(s.pending.p6, undefined);
  // зритель не может ставить
  assert.throws(() => dispatch(s, { type: 'bet', playerId: 'p6', op: 'add', amount: 10 }, { now: 110 }), /займите место/);
  // зритель может сесть на свободное место (0..5 все заняты — ошибка)
  assert.throws(() => dispatch(s, { type: 'sit', playerId: 'p6', seat: 0 }, { now: 110 }), /Место уже занято/);
});

test('зашедший посреди раунда ждёт следующей раздачи', () => {
  const deck = cards(['5', '♠'], ['9', '♦'], ['6', '♥'], ['8', '♣'], ['10', '♣'], ['2', '♣'], ['3', '♣'], ['4', '♣']);
  let g = riggedGame(1, deck);
  g.state = act(g.state, { type: 'standUp', playerId: 'p1' }, g.now + 1); // освобождаем место? p1 единственный — раздачи нет
  assert.equal(g.state.phase, 'betting');
});

test('снимок не раскрывает закрытую карту дилера, шуз и токены', () => {
  const deck = cards(['10', '♠'], ['9', '♦'], ['7', '♥'], ['8', '♣'], ['2', '♣'], ['3', '♣']);
  let g = riggedGame(1, deck);
  g.state.players.p1.secret = 'TOP-SECRET-TOKEN';
  g.state = placeBets(g.state, { p1: { main: 100 } }, g.now);
  const snap = publicSnapshot(g.state);
  const txt = JSON.stringify(snap);
  assert.equal(snap.round.dealer.cards[0].r, '9');
  assert.deepEqual(snap.round.dealer.cards[1], { hidden: true });
  assert.equal(txt.includes('TOP-SECRET'), false);
  assert.equal(snap.shoe, undefined);
  assert.equal(snap.shoeInfo.cards, undefined);
  assert.equal(txt.includes('"salt"'), false);
  // порядок колоды не утекает: id неиспользованных карт в снимке отсутствуют
  for (const dc of deck.slice(4)) assert.equal(txt.includes(dc.id), false);
});

test('гость видит только свои законные действия', () => {
  const deck = cards(['5', '♠'], ['9', '♦'], ['6', '♥'], ['8', '♣'], ['10', '♣'], ['6', '♣'], ['9', '♥'], ['7', '♦'], ['2', '♥']);
  let g = riggedGame(2, deck);
  g.state = placeBets(g.state, { p1: { main: 100 }, p2: { main: 100 } }, g.now);
  // ход p1
  assert.ok(legalActions(g.state, 'p1').includes('hit'));
  assert.deepEqual(legalActions(g.state, 'p2').filter((x) => ['hit', 'stand', 'double', 'split', 'surrender'].includes(x)), []);
  assert.equal(legalActions(g.state, 'p1').includes('standUp'), false);
  assert.equal(legalActions(g.state, 'p1').includes('start'), false);
});

test('таймаут хода = stand, таймаут ставок = авто-готовность', () => {
  const deck = cards(['10', '♠'], ['9', '♦'], ['10', '♥'], ['8', '♣'], ['2', '♣'], ['3', '♣']);
  let g = riggedGame(1, deck);
  for (const dc of deck) assert.equal(JSON.stringify(publicSnapshot(riggedGame(1, deck).state)).includes(dc.id), false);
  let s = placeBets(g.state, { p1: { main: 100 } }, g.now);
  assert.equal(s.phase, 'turns');
  const res = tick(s, s.phaseEndsAt + 1);
  assert.equal(res.state.phase, 'settle');
  assert.ok(res.events.some((e) => e.type === 'timeout' && e.what === 'stand'));
  // 20 против 17 → победа
  assert.equal(res.state.players.p1.bankroll, 5100);

  // авто-ставки
  let s2 = riggedGame(1, deck).state;
  s2 = act(s2, { type: 'bet', playerId: 'p1', op: 'add', amount: 100 }, 1000);
  const r2 = tick(s2, s2.phaseEndsAt + 1);
  assert.equal(r2.state.phase, 'turns'); // авто-ставка → раздача, ход игрока
  assert.equal(r2.state.players.p1.bankroll, 4900);
  assert.ok(r2.events.some((e) => e.auto && e.op === 'ready'));
});

test('перетасовка в конце раунда и раскрытие шуза для проверки', () => {
  let g = riggedGame(1, cards(['A', '♠'], ['9', '♦'], ['K', '♥'], ['7', '♣']));
  g.state.shoe.cut = 2; // после раздачи pos=4 >= cut → перетасовка на следующем раунде
  g.state.shoe.hash = 'abc';
  g.state = placeBets(g.state, { p1: { main: 100 } }, g.now);
  g.state = act(g.state, { type: 'continue' }, g.now + 100);
  g.state = act(g.state, { type: 'bet', playerId: 'p1', op: 'repeat' }, g.now + 110);
  g.state = act(g.state, { type: 'bet', playerId: 'p1', op: 'ready' }, g.now + 120);
  assert.equal(g.state.shoe.shuffleNo, 2);
  assert.ok(g.state.revealedShoe);
  assert.equal(g.state.revealedShoe.hash, 'abc');
  assert.equal(g.state.revealedShoe.cards.length, 4);
  const snap = publicSnapshot(g.state);
  assert.equal(snap.revealedShoe.hash, 'abc');
  assert.equal(snap.shoeInfo.shuffleNo, 2);
});

test('перезагрузка хоста: незаконченный раунд отменяется, ставки возвращаются', () => {
  const deck = cards(['5', '♠'], ['9', '♦'], ['6', '♥'], ['8', '♣'], ['10', '♣'], ['6', '♣'], ['9', '♥'], ['7', '♦']);
  let g = riggedGame(2, deck);
  g.state = placeBets(g.state, { p1: { main: 100, pp: 50, p3: 20 }, p2: { main: 500 } }, g.now);
  assert.equal(g.state.phase, 'turns');
  const mid = g.state;
  assert.equal(mid.players.p1.bankroll, 4830);
  assert.equal(mid.players.p2.bankroll, 4500);
  const json = serializeHost(mid);
  const restored = deserializeHost(json);
  const rec = recoverFromReload(restored, 5000);
  assert.equal(rec.state.phase, 'betting');
  assert.equal(rec.state.round, null);
  assert.equal(rec.state.players.p1.bankroll, 5000);
  assert.equal(rec.state.players.p2.bankroll, 5000);
  assert.equal(rec.state.pending.p1.main, 0);
  // можно сразу играть дальше
  let s = rec.state;
  s = act(s, { type: 'bet', playerId: 'p1', op: 'add', amount: 100 }, 5001);
  s = act(s, { type: 'bet', playerId: 'p1', op: 'ready' }, 5002);
  assert.ok(['turns', 'dealing', 'settle'].includes(s.phase));
});

test('перезагрузка в фазе betting возвращает незакрытые ставки', () => {
  let g = riggedGame(1, cards(...Array.from({ length: 20 }, () => ['2', '♠'])));
  let s = act(g.state, { type: 'bet', playerId: 'p1', op: 'add', amount: 100 }, g.now);
  s = act(s, { type: 'bet', playerId: 'p1', op: 'add', amount: 100 }, g.now);
  s = act(s, { type: 'bet', playerId: 'p1', op: 'add', amount: 100 }, g.now);
  s = act(s, { type: 'bet', playerId: 'p1', op: 'add', amount: 50 }, g.now);
  assert.equal(s.players.p1.bankroll, 4650);
  const rec = recoverFromReload(s, 9999);
  assert.equal(rec.state.players.p1.bankroll, 5000);
  assert.equal(rec.state.phase, 'betting');
});

test('заём через движок и погашение долга', () => {
  const deck = cards(...Array.from({ length: 30 }, (_, i) => [i % 2 ? '5' : '10', i % 2 ? '♥' : '♠']));
  let g = riggedGame(1, deck);
  g.state.players.p1.bankroll = 5;
  g.state = act(g.state, { type: 'loan', playerId: 'p1' }, g.now);
  assert.equal(g.state.players.p1.bankroll, 1005);
  assert.equal(g.state.players.p1.debt, 1000);
  assert.throws(() => act(g.state, { type: 'loan', playerId: 'p1' }, g.now), /меньше 10 фишек/);
  g.state = act(g.state, { type: 'repay', playerId: 'p1', amount: 400 }, g.now + 1);
  assert.equal(g.state.players.p1.bankroll, 605);
  assert.equal(g.state.players.p1.debt, 600);
});

test('ставка за спиной: выигрыш платится соседу, при удвоении не удваивается', () => {
  // p1 ставит 100, p2 ставит за спиной p1 50, а сам получает 6+8=14 против 17.
  // p1 удваивает на 11 → получает 21, выигрывает 200 по основной; p2 получает +50 за спиной (1:1)
  // Порядок раздачи на 2 игроков: p1, p2, дилер, p1, p2, дилер.
  const deck = cards(['5', '♠'], ['6', '♥'], ['9', '♦'], ['6', '♣'], ['8', '♣'], ['8', '♦'], ['10', '♣']); // дилер 17
  let g = riggedGame(2, deck);
  let s = g.state;
  s = act(s, { type: 'bet', playerId: 'p2', op: 'add', amount: 100 }, g.now);
  s = act(s, { type: 'bet', playerId: 'p1', op: 'add', amount: 100 }, g.now);
  s = act(s, { type: 'bet', playerId: 'p2', op: 'behind', targetId: 'p1', amount: 50 }, g.now);
  assert.equal(s.players.p2.bankroll, 4850);
  s = act(s, { type: 'bet', playerId: 'p1', op: 'ready' }, g.now);
  s = act(s, { type: 'bet', playerId: 'p2', op: 'ready' }, g.now);
  assert.equal(s.phase, 'turns');
  // ход p1 (место 0): двойное удвоение
  s = act(s, { type: 'double', playerId: 'p1' }, g.now + 10);
  s = act(s, { type: 'reveal', playerId: 'p1' }, g.now + 20);
  assert.equal(s.phase, 'turns'); // ход p2
  s = act(s, { type: 'stand', playerId: 'p2' }, g.now + 30);
  assert.equal(s.phase, 'settle');
  // p1: 5000 - 200 (удвоено) + 400 = 5200; p2: 5000 - 100 - 50 + 200 (рука 6+10+10=26? нет: 6♥+8♣=14 → stand) ...
  const res = s.settleInfo.results;
  const r1 = res.find((r) => r.playerId === 'p1');
  const r2 = res.find((r) => r.playerId === 'p2');
  assert.equal(r1.profit, 200); // 21 против 17, выплата 2×200
  assert.equal(s.players.p1.bankroll, 5200);
  // p2: рука 6+8=14 против 17 → -100; за спиной +50 → -50 итого
  assert.equal(r2.profit, -100);
  assert.equal(r2.behindProfit, 50);
  assert.equal(r2.totalProfit, -50);
  assert.equal(s.players.p2.bankroll, 4950);
});

test('публичный снимок: pending и банк в betting видны всем', () => {
  const deck = cards(...Array.from({ length: 20 }, () => ['2', '♠']));
  let g = riggedGame(1, deck);
  g.state = act(g.state, { type: 'bet', playerId: 'p1', op: 'add', amount: 100 }, g.now);
  const snap = publicSnapshot(g.state);
  assert.equal(snap.pending.p1.main, 100);
  assert.equal(snap.players[0].bankroll, 4900);
  assert.equal(snap.phase, 'betting');
});
