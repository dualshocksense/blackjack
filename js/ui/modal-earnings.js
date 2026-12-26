// Модальные окна наград и итогов: жетоны и серии, печать шуза, чек вечера.
// HTML только доверенный (без имён и сообщений игроков).

import { openModal, toast } from './shell.js';
import { ACHIEVEMENTS } from './features.js';
import { buildReceiptLines, renderReceiptPaper, downloadReceipt } from './receipt.js';
import { verifyCommitment } from '../engine/shoe.js';

/* ======================= Жетоны ======================= */

export function openTokensModal(app) {
  const have = app.profile.achievements || {};
  const total = ACHIEVEMENTS.length;
  const count = ACHIEVEMENTS.filter((a) => have[a.id]).length;
  const cards = ACHIEVEMENTS.map((a) => {
    const on = !!have[a.id];
    return `<div class="token-card${on ? ' token-card--on' : ''}">
      <div class="token-icon" aria-hidden="true">${on ? a.glyph : '?'}</div>
      <div>
        <div class="token-name">${a.name}</div>
        <div class="token-desc">${a.desc}</div>
        ${a.reward ? `<div class="token-reward">Награда: ${a.reward}</div>` : ''}
        <div class="token-desc">${on ? 'Получен' : 'Ещё не получен'}</div>
      </div>
    </div>`;
  }).join('');
  const content = `
    <p>Открыто жетонов: <b>${count} из ${total}</b>. Они остаются в этом браузере навсегда и открывают рубашки карт и наборы фишек.</p>
    <div class="tokens-grid">${cards}</div>`;
  return openModal({
    title: 'Жетоны и серии',
    size: 'wide',
    content,
    footer: '<button class="btn btn--primary" type="button" data-modal-close data-autofocus>Закрыть</button>',
  });
}

/* ======================= Печать шуза ======================= */

export function openSealModal(app) {
  const modal = openModal({
    title: 'Печать шуза',
    content: '<div class="seal-body" id="seal-body"><p>Сверяем печать с раскрытой колодой…</p></div>',
    footer: '<button class="btn btn--primary" type="button" data-modal-close data-autofocus>Закрыть</button>',
  });
  const body = modal.root.querySelector('#seal-body');
  const fill = async () => {
    const snap = app.snapshot;
    if (!body || !body.isConnected) return;
    if (!snap || !snap.shoeInfo) {
      body.innerHTML = '<div class="seal-status seal-status--wait">Стол ещё не начал игру — печатать нечего.</div>';
      return;
    }
    const si = snap.shoeInfo;
    const revealed = snap.revealedShoe;
    const hashText = si.hash || 'печать ещё не готова, подождите секунду…';
    let status = '<div class="seal-status seal-status--wait">Шуз №' + si.shuffleNo + ' ещё в игре. Печать отправлена до раздачи; колода и соль откроются после перетасовки.</div>';
    if (si.hash && revealed && revealed.shuffleNo === si.shuffleNo && Array.isArray(revealed.cards)) {
      let ok = false;
      try { ok = await verifyCommitment(revealed.cards, revealed.salt, revealed.hash); } catch { ok = false; }
      if (!body.isConnected) return;
      status = ok
        ? `<div class="seal-status seal-status--ok">Печать сошлась: раскрытые ${revealed.cards.length} карт дают ровно тот же SHA-256. Порядок колоды не менялся после печати.</div>`
        : '<div class="seal-status seal-status--bad">Печать не сошлась: раскрытая колода не соответствует отправленному хешу. Не играйте за этим столом.</div>';
    } else if (si.hash && revealed && revealed.shuffleNo !== si.shuffleNo) {
      status = `<div class="seal-status seal-status--wait">Прошлый шуз №${revealed.shuffleNo} раскрыт и проверен. Текущий шуз №${si.shuffleNo} ещё в игре — его печать ниже.</div>`;
    }
    body.innerHTML = `
      <p>Печать — SHA-256 от порядка карт в шузе и секретной соли. Она приходит до первой раздачи и не меняется, пока колода в игре.</p>
      <div class="seal-hash" id="seal-hash"></div>
      ${status}
      <p class="settings-note">Проверка доказывает, что колода не менялась после печати. Она не доказывает, что ведущий не подсматривал карты до печати: играйте с теми, кому доверяете.</p>`;
    const hashEl = body.querySelector('#seal-hash');
    if (hashEl) hashEl.textContent = 'Шуз №' + si.shuffleNo + ' · ' + hashText;
  };
  fill().catch((err) => console.error('[seal] verify failed', err));
  return modal;
}

/* ======================= Чек вечера ======================= */

function receiptData(app) {
  const snap = app.snapshot;
  const me = snap ? snap.players.find((p) => p.id === app.myId) : null;
  const have = app.profile.achievements || {};
  const s = app.session || { rounds: 0, net: 0, best: null, worst: null };
  const when = new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
  const where = app.mode === 'local' ? 'одиночный стол' : `стол ${app.code || (snap && snap.code) || ''}`;
  return {
    subtitle: `${where} · ${app.name || 'Игрок'} · ${when}`,
    rounds: s.rounds,
    best: s.best,
    worst: s.worst,
    net: s.net,
    bankroll: me ? me.bankroll : 0,
    debt: me ? me.debt : 0,
    tokensUnlocked: ACHIEVEMENTS.filter((a) => have[a.id]).map((a) => ({ name: a.name })),
    tokensTotal: ACHIEVEMENTS.length,
  };
}

export function openReceiptModal(app, { onLeave, onStay, hostWarning = false } = {}) {
  const data = receiptData(app);
  const lines = buildReceiptLines(data);
  return openModal({
    title: 'Чек вечера',
    size: 'narrow',
    content: `<div class="receipt-wrap"><div class="receipt-paper" id="receipt-paper"></div></div>
      <p class="settings-note">${hostWarning
    ? 'Вы ведущий: если выйти к входу, стол закроется для всех, а незавершённая раздача будет отменена.'
    : 'Чек останется у вас на память. Можно скачать картинкой.'}</p>`,
    footer: `<button class="btn" type="button" id="receipt-download">Скачать чек</button>
      <button class="btn btn--primary" type="button" data-receipt-stay data-autofocus>Остаться</button>
      <button class="btn" type="button" data-receipt-leave>Выйти к входу</button>`,
    onClose: () => { if (typeof onStay === 'function') onStay(); },
    onMount({ root, close }) {
      const paper = root.querySelector('#receipt-paper');
      if (paper) renderReceiptPaper(paper, lines);
      root.addEventListener('click', async (e) => {
        if (e.target.closest('#receipt-download')) {
          try {
            await downloadReceipt(lines);
          } catch (err) {
            console.error('[receipt] download failed', err);
            toast('Не удалось сохранить картинку. Попробуйте ещё раз.', 'error');
          }
          return;
        }
        if (e.target.closest('[data-receipt-leave]')) {
          close();
          if (typeof onLeave === 'function') onLeave();
          return;
        }
        if (e.target.closest('[data-receipt-stay]')) close();
      });
    },
  });
}
