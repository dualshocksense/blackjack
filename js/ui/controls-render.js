// Отрисовка панели по снимку: фазы, кнопки, банк, подсказки.
// Вынесено из controls.js; createRender возвращает render(app).

import { fmt, signed, escapeHtml } from './table.js';
import { CHIP_DENOMS, LABELS, kbd, lbl } from './controls-defs.js';
import { renderBetRow } from './controls-bet.js';

function sameRank(cards) {
  if (!cards || cards.length !== 2) return false;
  const v = (c) => (['10', 'J', 'Q', 'K'].includes(c.r) ? 10 : c.r);
  return v(cards[0]) === v(cards[1]);
}

/**
 * @param {object} ctx — { app, ui, hooks, send, els, infoEl, btnEls, chipBtns, waitEl }
 * @returns {(app:object)=>void} render
 */
export function createRender(ctx) {
  const { app, ui, hooks, send, els: el, infoEl, btnEls, chipBtns, waitEl } = ctx;

  function setBtn(id, { show, enabled = true, label, title } = {}) {
    const b = btnEls.get(id);
    if (!b) return;
    b.hidden = !show;
    if (show) {
      b.disabled = !enabled || !!app.busy;
      if (label != null && b.dataset.label !== label) {
        b.dataset.label = label;
        b.innerHTML = label;
      }
      if (title != null) b.title = title;
      else b.removeAttribute('title');
    }
  }
  function setWaitHtml(html, text) {
    waitEl.hidden = false;
    if (waitEl.dataset.html !== html) {
      waitEl.dataset.html = html;
      waitEl.innerHTML = html;
    }
    waitEl.setAttribute('aria-label', text || '');
  }
  function hideAllButtons() {
    for (const b of btnEls.values()) b.hidden = true;
  }
  function setHint(html) {
    if (!html) { el.hint.hidden = true; el.hint.innerHTML = ''; return; }
    el.hint.hidden = false;
    if (el.hint.dataset.html !== html) { el.hint.dataset.html = html; el.hint.innerHTML = html; }
  }
  function setWait(text) {
    if (!text) { waitEl.hidden = true; waitEl.textContent = ''; delete waitEl.dataset.html; return; }
    waitEl.hidden = false;
    delete waitEl.dataset.html;
    if (waitEl.textContent !== text) waitEl.textContent = text;
  }
  function setSum(html) {
    if (el.sum.dataset.html === html) return;
    el.sum.dataset.html = html;
    el.sum.innerHTML = html;
  }
  function setInfo(html) {
    if (infoEl.dataset.html === html) return;
    infoEl.dataset.html = html;
    infoEl.innerHTML = html;
  }

  function meInfo() {
    const snap = app.snapshot;
    if (!snap) return { me: null, pd: null, legal: [] };
    const me = snap.players.find((p) => p.id === app.myId) || null;
    const pd = (me && snap.pending && snap.pending[me.id]) || null;
    const legal = (app.privateView && app.privateView.legal) || [];
    return { me, pd, legal: Array.isArray(legal) ? legal : [] };
  }

  function phaseAllows(legal, name) {
    return legal.includes(name);
  }

  function renderBank(legal, me) {
    const canLoan = phaseAllows(legal, 'loan') && me && me.seat !== null;
    const canRepay = phaseAllows(legal, 'repay') && me && me.seat !== null;
    setBtn('loan', { show: !!canLoan, enabled: true, label: lbl('Занять 1\u202F000', 'Занять'), title: 'Взять 1\u202F000 фишек в долг у заведения' });
    const repaySum = me ? Math.min(me.bankroll, me.debt) : 0;
    setBtn('repay', {
      show: !!canRepay,
      enabled: repaySum > 0,
      label: repaySum > 0 ? lbl(`Погасить долг · ${fmt(repaySum)}`, `Погасить · ${fmt(repaySum)}`) : LABELS.repay,
      title: 'Вернуть заведению часть долга из банка',
    });
    return canLoan || canRepay;
  }

  function render(appRef) {
    const snap = app.snapshot;
    if (!snap) return;
    const { me, pd, legal } = meInfo();
    const phase = snap.phase;
    const pv = app.privateView || {};
    hideAllButtons();
    setHint('');
    setWait('');

    // свободное место / можно ли встать
    const seatedIds = new Set(snap.players.filter((p) => p.seat !== null).map((p) => p.seat));
    let freeSeat = null;
    for (let s = 0; s < 6; s++) if (!seatedIds.has(s)) { freeSeat = s; break; }
    ui.freeSeat = freeSeat;
    const isSeated = !!(me && me.seat !== null);
    const iAmSpectator = !isSeated;

    const round = snap.round;
    let editableBet = false;
    let betHintSet = false;

    /* ---------- информация в доке ---------- */
    {
      const bits = [];
      if (me) {
        bits.push(`Банк <strong class="num">${fmt(me.bankroll)}</strong>`);
        if (me.debt > 0) bits.push(`долг <span class="money money--minus num">${fmt(me.debt)}</span>`);
        if (me.lastBet && me.lastBet.main > 0) bits.push(`прошлая ставка <strong class="num">${fmt(me.lastBet.main)}</strong>`);
        if (me.stats && me.stats.streak >= 3) bits.push(`серия побед <strong class="num">×${me.stats.streak}</strong>`);
      }
      setInfo(bits.join(' · '));
    }

    /* ---------- таймер ---------- */
    const hasTimer = phase === 'betting' || phase === 'insurance' || phase === 'turns' || phase === 'settle';
    el.timer.hidden = !hasTimer || !(snap.phaseEndsAt > 0);

    /* ---------- фазы ---------- */
    if (phase === 'lobby') {
      setWait(isSeated ? (me && me.isHost ? 'Нажмите «Начать игру» на сукне, когда все займут места.' : 'Ждём, когда ведущий начнёт игру.') : 'Стол ещё не начал игру. Можно занять место.');
      if (freeSeat !== null) {
        setBtn('sit', { show: true, enabled: true, label: lbl(`Сесть за место №${freeSeat + 1}`, `Сесть за №${freeSeat + 1}`), primary: true });
      }
      renderBank(legal, me);
      setBtn('standUp', { show: false });
    } else if (phase === 'betting') {
      if (iAmSpectator) {
        if (freeSeat !== null) setBtn('sit', { show: true, enabled: true, label: lbl(`Сесть за место №${freeSeat + 1}`, `Сесть за №${freeSeat + 1}`), primary: true });
        setWait('Вы смотрите за столом. Сядьте до раздачи — и получите карты.');
      } else if (pd && pd.ready) {
        const waiting = snap.players.filter((p) => p.seat !== null && p.id !== app.myId && snap.pending[p.id] && !snap.pending[p.id].ready && !snap.pending[p.id].skipped);
        setWait(waiting.length ? `Ставка принята. Ждём: ${waiting.map((p) => p.name).join(', ')}.` : 'Ставка принята. Дилер начинает раздачу…');
        setBtn('ready', { show: true, enabled: false, label: 'Готов' });
      } else if (pd && pd.skipped) {
        setWait(me && me.bankroll < 10 ? 'Вы пропускаете раздачу: в банке меньше 10 фишек.' : 'Вы пропускаете эту раздачу.');
        if (me && me.bankroll < 10) setHint('Возьмите заём — и следующая раздача ваша.');
      } else if (pd) {
        editableBet = true;
        const othersPending = snap.players.filter((p) => p.seat !== null && p.id !== app.myId && snap.pending[p.id] && !snap.pending[p.id].ready && !snap.pending[p.id].skipped);
        const minBet = snap.config.minBet;
        const canReady = phaseAllows(legal, 'bet.ready');
        setBtn('ready', {
          show: true,
          enabled: canReady,
          label: othersPending.length === 0 && canReady ? 'Раздать' : 'Готов',
          title: canReady ? 'Подтвердить ставку и начать раздачу' : `Минимальная ставка — ${minBet} фишек`,
        });
        const lb = me.lastBet || { main: 0 };
        const canRepeat = phaseAllows(legal, 'bet.repeat');
        setBtn('repeat', { show: lb.main > 0, enabled: canRepeat, label: lbl(`Повторить${lb.main > 0 ? ' ' + fmt(lb.main) : ''}${kbd('Пробел')}`, `Повтор${lb.main > 0 ? ' ' + fmt(lb.main) : ''}`), title: 'Повторить прошлую ставку' });
        setBtn('doubleBet', { show: true, enabled: phaseAllows(legal, 'bet.double'), title: 'Удвоить основную ставку' });
        setBtn('undo', { show: true, enabled: phaseAllows(legal, 'bet.undo'), title: 'Снять последнюю фишку с основной ставки' });
        setBtn('clear', { show: true, enabled: phaseAllows(legal, 'bet.clear'), title: 'Вернуть все фишки в банк' });
        setBtn('skip', { show: true, enabled: phaseAllows(legal, 'bet.skip'), title: 'Пропустить раздачу' });
      }
      renderBank(legal, me);
      setBtn('standUp', { show: isSeated && phaseAllows(legal, 'standUp') && !editableBet, enabled: true });
    } else if (phase === 'dealing') {
      setWait('Дилер раздаёт карты…');
      renderBank(legal, me);
    } else if (phase === 'insurance') {
      const ins = pv.insurance;
      const pr = round && round.players[app.myId];
      if (ins && (!pr || !round.insuranceDone[app.myId])) {
        if (ins.kind === 'evenMoney') {
          setWait(`У вас блэкджек. Взять равные деньги ${fmt(ins.amount)} сразу или рискнуть ради 3:2?`);
          setBtn('insYes', { show: true, enabled: true, label: lbl(`Равные деньги · ${fmt(ins.amount)}`, `Равные · ${fmt(ins.amount)}`), primary: true, title: 'Забрать выплату 1:1, не дожидаясь карты дилера' });
          setBtn('insNo', { show: true, enabled: true, label: lbl('Играть за 3:2', 'За 3:2'), title: 'Оставить блэкджек: выплата 3:2, если у дилера нет блэкджека' });
        } else {
          const afford = ins.affordable !== false;
          setWait(`У дилера туз. Страховка стоит ${fmt(ins.amount)} фишек и платит 2:1, если у дилера блэкджек.`);
          setBtn('insYes', { show: true, enabled: afford, label: lbl(`Застраховаться · ${fmt(ins.amount)}`, `Страховка · ${fmt(ins.amount)}`), primary: true, title: afford ? 'Поставить страховку' : 'Не хватает фишек на страховку' });
          setBtn('insNo', { show: true, enabled: true, label: 'Без страховки', title: 'Отказаться от страховки' });
        }
        setHint('Страховка — половина вашей ставки. Она выигрывает только при блэкджеке дилера.');
      } else if (isSeated && pr) {
        setWait('Ждём ответа остальных насчёт страховки…');
      } else {
        setWait('Дилер проверяет, нет ли у него блэкджека…');
      }
      renderBank(legal, me);
    } else if (phase === 'turns') {
      const activeId = round && round.activeId;
      const myTurn = activeId === app.myId;
      if (myTurn) {
        if (pv.peek) {
          setWait('Карта после удвоения лежит рубашкой вверх. Потяните её за уголок — или откройте кнопкой.');
          setBtn('reveal', { show: true, enabled: true, label: lbl('Открыть карту', 'Открыть'), primary: true, title: 'Открыть карту после удвоения' });
          setHint('Через 5 секунд карта откроется сама. Можно открыть раньше.');
        } else {
          setBtn('hit', { show: true, enabled: phaseAllows(legal, 'hit') });
          setBtn('stand', { show: true, enabled: phaseAllows(legal, 'stand') });
          setBtn('double', { show: phaseAllows(legal, 'double') || (round && round.players[app.myId] && round.players[app.myId].hands.some((h) => h.cards.length === 2 && !h.finished)), enabled: phaseAllows(legal, 'double'), title: 'Удвоить ставку и взять одну карту' });
          setBtn('split', { show: phaseAllows(legal, 'split') || (round && round.players[app.myId] && round.players[app.myId].hands.some((h) => h.cards.length === 2 && !h.finished && sameRank(h.cards))), enabled: phaseAllows(legal, 'split'), title: 'Разделить пару на две руки' });
          setBtn('surrender', { show: true, enabled: phaseAllows(legal, 'surrender'), title: 'Сдаться и вернуть половину ставки' });
          const keys = [];
          if (phaseAllows(legal, 'hit')) keys.push('<b>H</b> — взять');
          if (phaseAllows(legal, 'stand')) keys.push('<b>S</b> — хватить');
          if (phaseAllows(legal, 'double')) keys.push('<b>D</b> — удвоить');
          if (phaseAllows(legal, 'split')) keys.push('<b>P</b> — разделить');
          if (phaseAllows(legal, 'surrender')) keys.push('<b>R</b> — сдаться');
          setHint(keys.length ? keys.join(' · ') : '');
        }
      } else {
        const active = round && snap.players.find((p) => p.id === activeId);
        setWait(active ? `Ходит ${active.name}…` : 'Игроки делают ходы…');
      }
      renderBank(legal, me);
    } else if (phase === 'dealer') {
      setWait('Дилер набирает карты…');
      renderBank(legal, me);
    } else if (phase === 'settle') {
      const res = (snap.settleInfo && snap.settleInfo.results || []).find((r) => r.playerId === app.myId);
      if (res) {
        const parts = [];
        for (const h of res.hands) parts.push(`${h.label}, ${signed(h.profit)}`);
        const sr = res.sideResults || {};
        if (sr.pp && sr.pp.profit !== 0) parts.push(`Пара: ${sr.pp.name}, ${signed(sr.pp.profit)}`);
        if (sr.p3 && sr.p3.profit !== 0) parts.push(`21+3: ${sr.p3.name}, ${signed(sr.p3.profit)}`);
        if (res.insuranceResult && res.insuranceResult.stake > 0) parts.push(`Страховка, ${signed(res.insuranceResult.profit)}`);
        if (res.behindProfit) parts.push(`За спиной, ${signed(res.behindProfit)}`);
        const total = res.totalProfit;
        const totalHtml = total > 0
          ? `<span class="money num">${signed(total)}</span>`
          : total < 0 ? `<span class="money money--minus num">${signed(total)}</span>` : `<span class="num">${signed(total)}</span>`;
        const text = parts.length ? parts.join(' · ') : (total === 0 ? 'Ничья, ставка вернулась' : 'Расчёт');
        setWaitHtml(`${escapeHtml(text)}. Итого: ${totalHtml}`, `${text}. Итого: ${signed(total)}`);
      } else if (isSeated) {
        setWait(round && round.participants.includes(app.myId) ? 'Расчёт…' : 'Эта раздача прошла без вас. Следующая — через несколько секунд.');
      } else {
        setWait('Расчёт ставок…');
      }
      renderBank(legal, me);
      setBtn('continue', {
        show: phaseAllows(legal, 'continue'),
        enabled: true,
        label: 'Продолжить',
        title: 'Начать приём ставок, не дожидаясь таймера',
      });
    }

    renderBetRow({ app, ui, el, chipBtns, setSum, setHint }, snap, me, pd, editableBet);
    void betHintSet;

    // тренер рисуется в features.js (у него свои данные), здесь только видимость
    if (typeof hooks.renderTrainer === 'function') hooks.renderTrainer(app);
  }

  return render;
}

export { CHIP_DENOMS };