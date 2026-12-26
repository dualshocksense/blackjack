// Строка ставки: выбор цели, сумма, «за спиной», доступность фишек.
// Вынесено из controls.js (renderBetRow).

import { fmt, chipStackMarkup, escapeHtml } from './table.js';
import { CHIP_DENOMS } from './controls-defs.js';

/**
 * @param {object} ctx — { app, ui, el, chipBtns, setSum, setHint }
 */
export function renderBetRow(ctx, snap, me, pd, editable) {
  const { app, ui, el, chipBtns, setSum, setHint } = ctx;
  const show = !!editable;
  el.betRow.hidden = !show;
  el.tray.hidden = !show;
  // выбор цели
  const targetValid = ui.target === 'main'
    || ((ui.target === 'pp' || ui.target === 'p3') && pd && pd.main > 0)
    || (ui.target === 'behind' && ui.behindTargetId);
  if (!targetValid) ui.target = 'main';
  for (const b of el.targets.querySelectorAll('button[data-target]')) {
    const t = b.dataset.target;
    b.setAttribute('aria-pressed', t === ui.target ? 'true' : 'false');
    b.disabled = !editable || (t !== 'main' && !(pd && pd.main > 0));
  }

  // сумма ставки
  let betEmpty = true;
  if (pd) {
    const bits = [];
    if (pd.main > 0) { bits.push(`${chipStackMarkup(pd.main, 'sm')}<span>${fmt(pd.main)}</span>`); betEmpty = false; }
    else bits.push('<small>Основная ставка не сделана</small>');
    if (pd.pp > 0) { bits.push(`<small>Пара ${fmt(pd.pp)}</small>`); betEmpty = false; }
    if (pd.p3 > 0) { bits.push(`<small>21+3 ${fmt(pd.p3)}</small>`); betEmpty = false; }
    setSum(bits.join(' '));
  } else setSum('');
  el.sum.dataset.empty = betEmpty ? '1' : '0';

  // за спиной
  const others = [];
  if (snap.behindPending) {
    for (const [targetId, arr] of Object.entries(snap.behindPending)) {
      const mine = arr.filter((b) => b.fromId === app.myId);
      if (mine.length) others.push({ targetId, total: mine.reduce((s, b) => s + b.amount, 0) });
    }
  }
  const neighbours = show ? snap.players.filter((p) => p.id !== app.myId && p.seat !== null && snap.pending[p.id] && snap.pending[p.id].main > 0 && !snap.pending[p.id].skipped) : [];
  if (ui.target === 'behind' && ui.behindTargetId && !neighbours.some((p) => p.id === ui.behindTargetId)) {
    ui.target = 'main';
    ui.behindTargetId = null;
  }
  if (neighbours.length && editable) {
    el.behindRow.hidden = false;
    let html = '<span>За спиной:</span>';
    for (const p of neighbours) {
      const own = others.find((o) => o.targetId === p.id);
      const pressed = ui.target === 'behind' && ui.behindTargetId === p.id;
      html += `<button type="button" class="btn btn--ghost btn--small" data-behind="${escapeHtml(p.id)}" aria-pressed="${pressed ? 'true' : 'false'}" title="Поставить на руку: ${escapeHtml(p.name)}">${escapeHtml(p.name)}${own ? ` · ${fmt(own.total)}` : ''}</button>`;
    }
    if (el.behindRow.dataset.html !== html) { el.behindRow.dataset.html = html; el.behindRow.innerHTML = html; }
  } else {
    el.behindRow.hidden = true;
  }

  // доступность фишек
  const maxBet = snap.config.maxBet;
  const bankroll = me ? me.bankroll : 0;
  for (const d of CHIP_DENOMS) {
    const b = chipBtns.get(d);
    let ok = editable && !app.busy && bankroll >= d;
    if (ok) {
      if (ui.target === 'behind') {
        const own = others.find((o) => o.targetId === ui.behindTargetId);
        ok = !!ui.behindTargetId && (own ? own.total : 0) + d <= maxBet;
      } else if (ui.target === 'pp' || ui.target === 'p3') {
        ok = pd[ui.target] + d <= Math.min(pd.main, maxBet);
      } else {
        ok = pd.main + d <= maxBet;
      }
    }
    b.disabled = !ok;
  }
  // пояснение, почему нельзя ставить
  if (editable && bankroll < 10) setHint('В банке меньше 10 фишек. Возьмите заём у заведения — кнопка «Занять 1 000».');
  else if (editable && ui.target === 'pp') setHint('Пара: фишка идёт на Perfect Pairs. Ставка не больше основной.');
  else if (editable && ui.target === 'p3') setHint('21+3: фишка идёт на 21+3. Ставка не больше основной.');
  else if (editable && ui.target === 'behind') setHint('Фишка ляжет на руку соседа. Решения за него принимает только он.');
  else if (editable) setHint('Фишка кладётся на выбранную ставку. <b>Пробел</b> — повторить прошлую.');
  else setHint('');
}