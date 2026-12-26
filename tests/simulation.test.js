import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, addPlayer, dispatch, tick, publicSnapshot, privateView, legalActions,
} from '../js/engine/round.js';
import { CHIPS } from '../js/engine/bank.js';
import { mulberry32 } from './helpers.js';

/**
 * 10 000 случайных раундов со случайными ставками, побочными, страховкой,
 * удвоениями, сплитами, сдачей, займами и погашениями.
 * Инвариант: касса заведения + банки игроков + фишки на столе = константа.
 */
test('10 000 случайных раундов: сумма фишек игроков и заведения не меняется', () => {
  const rnd = mulberry32(20261226);
  const int = (n) => rnd(n);
  const chance = (p) => rnd(1000) < p * 1000;
  const pick = (arr) => arr[int(arr.length)];

  let state = createGame({ code: 'SIM', minBet: 10, maxBet: 1000, now: 0 });
  const PLAYERS = 3;
  const NAMES = ['Аня', 'Борис', 'Вера'];
  for (let i = 0; i < PLAYERS; i++) {
    state = addPlayer(state, { id: 'p' + i, name: NAMES[i], isHost: i === 0 }, { now: 0 }).state;
  }
  state = dispatch(state, { type: 'start' }, { now: 0 }).state;
  let house = 0;
  let now = 1000;
  const INITIAL = PLAYERS * 5000;
  const STATS = { rounds: 0, splits: 0, doubles: 0, insurance: 0, surrenders: 0, blackjacks: 0, loans: 0, repays: 0, maxHands: 1, dealerBJ: 0, sidePP: 0, sideP3: 0, behind: 0 };

  function bankTotal() {
    let b = 0;
    for (const p of Object.values(state.players)) b += p.bankroll;
    return b;
  }

  function checkTotal(label) {
    const snap = publicSnapshot(state);
    let bank = 0;
    for (const p of snap.players) {
      assert.ok(Number.isInteger(p.bankroll) && p.bankroll >= 0, label + ': банк — целое неотрицательное');
      assert.ok(Number.isInteger(p.debt) && p.debt >= 0, label + ': долг — целое неотрицательное');
      bank += p.bankroll;
    }
    let table = 0;
    for (const pd of Object.values(snap.pending)) table += pd.main + pd.pp + pd.p3;
    for (const arr of Object.values(snap.behindPending)) for (const b of arr) table += b.amount;
    if (snap.round && snap.phase !== 'settle') {
      for (const pr of Object.values(snap.round.players)) {
        table += pr.sideBets.pp + pr.sideBets.p3 + pr.insurance;
        for (const h of pr.hands) {
          table += h.bet;
          for (const b of h.behind) table += b.amount;
        }
      }
    }
    const total = house + bank + table;
    assert.equal(total, INITIAL, `${label}: house=${house} bank=${bank} table=${table} phase=${snap.phase} players=${JSON.stringify(snap.players.map((p) => [p.id, p.bankroll]))} results=${JSON.stringify(snap.settleInfo?.results?.map((r) => [r.playerId, r.totalProfit, r.hands, r.sideResults, r.insuranceResult]))} pending=${JSON.stringify(snap.pending)} behind=${JSON.stringify(snap.behindPending)} round=${JSON.stringify(snap.round && Object.fromEntries(Object.entries(snap.round.players).map(([k, v]) => [k, { sb: v.sideBets, ins: v.insurance, hands: v.hands.map((h) => ({ bet: h.bet, doubled: h.doubled, cards: h.cards.length, behind: h.behind })) }])))}`);
  }

  const call = (action, extra = {}) => {
    const res = dispatch(state, action, { now, rng: extra.rng || mulberry32(now * 7 + 13) });
    state = res.state;
    return res.events;
  };
  const runTick = (at) => {
    const res = tick(state, at);
    state = res.state;
    now = Math.max(now, at);
    return res.events;
  };

  let safety = 0;
  while (STATS.rounds < 10000) {
    assert.ok(safety++ < 5000000, 'слишком много шагов симуляции');
    now += 1;
    const snap = publicSnapshot(state);
    if (snap.phase === 'lobby') { call({ type: 'start' }); continue; }
    assert.equal(snap.phase, 'betting');
    // займы и погашения перед ставками
    for (const p of snap.players) {
      const legal = legalActions(state, p.id);
      if (legal.includes('loan') && (p.bankroll < 10 || chance(0.9))) {
        call({ type: 'loan', playerId: p.id });
        house -= 1000;
        STATS.loans++;
        checkTotal('после займа');
      }
      if (legal.includes('repay') && chance(0.35)) {
        const amt = Math.min(state.players[p.id].bankroll, state.players[p.id].debt);
        if (amt > 0) {
          const ev = call({ type: 'repay', playerId: p.id, amount: amt });
          house += amt;
          STATS.repays++;
          checkTotal('после погашения');
        }
      }
    }

    checkTotal('перед ставками');
    const bStart = bankTotal(); // после займов и погашений — база для расчёта кассы за раунд
    // ставки: все садятся играть с вероятностью 0.85 (если есть деньги), иногда пропускают
    const bettors = [];
    for (const id of snap.players.filter((p) => p.seat !== null).map((p) => p.id)) {
      const pl = state.players[id];
      if (!state.pending[id]) continue;
      if (pl.bankroll >= 10 && chance(0.85)) {
        const cap = Math.min(pl.bankroll, 400 + int(7) * 100);
        const target = Math.max(10, Math.min(cap, 10 + int(Math.floor(cap / 10)) * 10));
        let guard = 0;
        while (state.pending[id].main < target && guard++ < 30) {
          const left = target - state.pending[id].main;
          const chip = pick(CHIPS.filter((c) => c <= left && c <= state.players[id].bankroll));
          if (!chip) break;
          call({ type: 'bet', playerId: id, op: 'add', amount: chip });
        }
        if (state.pending[id].main >= 10) {
          bettors.push(id);
          // побочные
          if (chance(0.25) && state.players[id].bankroll >= 10) {
            const kind = chance(0.5) ? 'pp' : 'p3';
            const amt = Math.min(10 * (1 + int(5)), state.players[id].bankroll, state.pending[id].main);
            if (amt >= 10) {
              try {
                call({ type: 'bet', playerId: id, op: 'side', kind, amount: amt });
                if (kind === 'pp') STATS.sidePP++; else STATS.sideP3++;
              } catch (e) { /* ставка не прошла — не страшно */ }
            }
          }
        }
      }
    }
    // ставки за спиной
    if (bettors.length >= 2) {
      for (const id of Object.keys(state.players)) {
        const p = state.players[id];
        if (p.seat === null || p.bankroll < 10 || !chance(0.12)) continue;
        const target = pick(bettors);
        if (target === id || !state.pending[target] || state.pending[target].main <= 0) continue;
        const amt = Math.min(10 * (1 + int(5)), p.bankroll);
        try {
          call({ type: 'bet', playerId: id, op: 'behind', targetId: target, amount: amt });
          STATS.behind++;
        } catch (e) { /* пропускаем */ }
      }
    }
    // готовность
    for (const id of Object.keys(state.players)) {
      if (state.phase !== 'betting') break;
      const pd = state.pending[id];
      if (!pd || pd.skipped) continue;
      if (pd.main >= 10) {
        if (chance(0.97)) call({ type: 'bet', playerId: id, op: 'ready' });
        else { call({ type: 'bet', playerId: id, op: 'skip' }); }
      } else {
        call({ type: 'bet', playerId: id, op: 'skip' });
      }
    }
    // если все пропустили — снова betting
    if (state.phase === 'betting') {
      assert.equal(Object.keys(state.pending).length > 0, true);
      continue;
    }

    // раунд идёт
    let guard = 0;
    while (state.phase !== 'settle' && guard++ < 2000) {
      assert.ok(guard < 1999, 'раунд завис в фазе ' + state.phase);
      checkTotal('в раунде (' + state.phase + ')');
      const ph = state.phase;
      if (ph === 'insurance') {
        const r = state.round;
        for (const id of r.insuranceOrder) {
          if (state.phase !== 'insurance') break;
          if (r.insuranceDone[id]) continue;
          if (chance(0.06)) { runTick(state.phaseEndsAt + 1); continue; }
          const ins = privateView(state, id).insurance;
          const take = chance(0.25) && (ins.kind === 'evenMoney' || ins.affordable);
          if (take) STATS.insurance++;
          call({ type: 'insurance', playerId: id, take });
        }
      } else if (ph === 'turns') {
        const r = state.round;
        const id = r.turnOrder[r.turnPos];
        const view = privateView(state, id);
        assert.ok(view.legal.length > 0, 'у активного игрока есть ход');
        if (view.peek) {
          if (chance(0.4)) runTick(view.peek.endsAt + 1);
          else call({ type: 'reveal', playerId: id });
        } else if (chance(0.05)) {
          // таймаут хода
          runTick(state.phaseEndsAt + 1);
        } else {
          const opts = view.legal.filter((x) => ['hit', 'stand', 'double', 'split', 'surrender'].includes(x));
          assert.ok(opts.length > 0, 'есть доступные действия хода');
          // веса
          const weights = { hit: 30, stand: 40, double: 12, split: 12, surrender: 6 };
          let totalW = 0;
          for (const o of opts) totalW += weights[o] || 1;
          let roll = int(totalW);
          let chosen = opts[0];
          for (const o of opts) { roll -= weights[o] || 1; if (roll < 0) { chosen = o; break; } }
          if (chosen === 'double') STATS.doubles++;
          if (chosen === 'surrender') STATS.surrenders++;
          call({ type: chosen, playerId: id });
        }
      }
    }
    assert.equal(state.phase, 'settle');
    // итоги
    const info = state.settleInfo;
    if (info.dealer.isBlackjack) STATS.dealerBJ++;
    for (const res of info.results) {
      STATS.maxHands = Math.max(STATS.maxHands, res.handsCount);
      if (res.handsCount > 1) STATS.splits++;
      if (res.hands.some((h) => h.outcome === 'blackjack')) STATS.blackjacks++;
      for (const h of res.hands) {
        assert.ok(Number.isInteger(h.profit), 'прибыль целая');
        if (h.outcome === 'surrender') assert.equal(h.profit, -(h.bet / 2));
        if (h.outcome === 'blackjack') assert.equal(h.profit, (h.bet * 3) / 2);
      }
    }
    // перевод в кассу: касса получает разницу банков
    const bEnd = bankTotal();
    house += bStart - bEnd;
    assert.ok(Number.isInteger(house));
    checkTotal('после расчёта');
    STATS.rounds++;

    // продолжаем
    call({ type: 'continue' });
    assert.equal(state.phase, 'betting');
  }

  assert.equal(STATS.rounds, 10000);
  assert.equal(house + bankTotal(), INITIAL, 'итоговый баланс');
  console.log('  симуляция:', JSON.stringify(STATS), 'касса:', house, 'банки:', bankTotal());
  // убеждаемся, что симуляция действительно покрыла правила
  assert.ok(STATS.splits > 100, 'сплиты были');
  assert.ok(STATS.doubles > 100, 'удвоения были');
  assert.ok(STATS.insurance > 50, 'страховка была');
  assert.ok(STATS.surrenders > 20, 'сдача была');
  assert.ok(STATS.blackjacks > 50, 'блэкджеки были');
  assert.ok(STATS.loans > 10, 'займы были');
  assert.ok(STATS.maxHands >= 2, 'сплиты доходили до нескольких рук');
  assert.ok(STATS.sidePP > 50 && STATS.sideP3 > 50, 'побочные ставки были');
  assert.ok(STATS.behind > 20, 'ставки за спиной были');
});
