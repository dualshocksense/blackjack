// Модальное окно «Настройки»: звук, громкость, тренажёр, рубашка карт, набор фишек.
// HTML только доверенный (без имён и сообщений игроков).

import { openModal } from './shell.js';
import {
  CARD_BACKS, CHIPSETS, ACHIEVEMENT_BY_ID, unlockedRewards,
} from './features.js';
import { cardBackSvg, chipMarkup } from './table.js';

function swatchBack(back, unlocked) {
  const locked = !unlocked.backs.has(back.id);
  const req = back.unlock && ACHIEVEMENT_BY_ID[back.unlock] ? ACHIEVEMENT_BY_ID[back.unlock].name : '';
  const title = locked ? `Откроется за жетон «${req}»` : back.name;
  return `<button type="button" class="swatch" data-back-opt="${back.id}" aria-pressed="false" ${locked ? 'disabled' : ''} title="${title}">
    <span class="mini-back" data-back="${back.id}">${cardBackSvg(back.id)}</span><span>${back.name}</span>
  </button>`;
}

function swatchChipset(set, unlocked) {
  const locked = !unlocked.chipsets.has(set.id);
  const req = set.unlock && ACHIEVEMENT_BY_ID[set.unlock] ? ACHIEVEMENT_BY_ID[set.unlock].name : '';
  const title = locked ? `Откроется за жетон «${req}»` : set.name;
  const preview = `<span class="mini-chip" data-chipset="${set.id}">${chipMarkup(10, 'xs')}${chipMarkup(100, 'xs')}${chipMarkup(500, 'xs')}</span>`;
  return `<button type="button" class="swatch" data-chipset-opt="${set.id}" aria-pressed="false" ${locked ? 'disabled' : ''} title="${title}">
    ${preview}<span>${set.name}</span>
  </button>`;
}

export function openSettingsModal(app, { onApply, onOpenTokens, onOpenSeal } = {}) {
  const unlocked = unlockedRewards(app.profile.achievements);
  const draft = {
    back: unlocked.backs.has(app.settings.back) ? app.settings.back : 'classic',
    chipset: unlocked.chipsets.has(app.settings.chipset) ? app.settings.chipset : 'classic',
    sound: !!app.settings.sound,
    volume: Math.max(0, Math.min(1, Number(app.settings.volume) || 0)),
    trainer: !!app.settings.trainer,
  };

  const backSwatches = CARD_BACKS.map((b) => swatchBack(b, unlocked)).join('');
  const chipSwatches = CHIPSETS.map((c) => swatchChipset(c, unlocked)).join('');
  const content = `
    <div class="settings-row">
      <div class="settings-text"><b>Звук</b><small>Щелчки фишек, карты, реплики дилера</small></div>
      <div class="switch-row">
        <input id="set-volume" type="range" min="0" max="100" step="5" value="${Math.round(draft.volume * 100)}" aria-label="Громкость">
        <button type="button" class="switch" id="set-sound" role="switch" aria-checked="${draft.sound}" aria-label="Звук"></button>
      </div>
    </div>
    <div class="settings-row">
      <div class="settings-text"><b>Тренажёр</b><small>Подсказка базовой стратегии и счёт Hi-Lo в доке</small></div>
      <button type="button" class="switch" id="set-trainer" role="switch" aria-checked="${draft.trainer}" aria-label="Тренажёр"></button>
    </div>
    <div class="settings-row">
      <div class="settings-text"><b>Рубашка карт</b><small>Закрытые карты и карты соперников</small></div>
      <div class="swatches" id="set-backs">${backSwatches}</div>
    </div>
    <div class="settings-row">
      <div class="settings-text"><b>Набор фишек</b><small>Цвета фишек на столе и в доке</small></div>
      <div class="swatches" id="set-chipsets">${chipSwatches}</div>
    </div>
    <div class="settings-more">
      <button type="button" class="btn" data-settings-tokens>Жетоны и серии</button>
      <button type="button" class="btn" data-settings-seal>Печать шуза</button>
    </div>
    <p class="settings-note">Закрытые награды открываются за жетоны: загляните в раздел «Жетоны и серии».</p>`;

  return openModal({
    title: 'Настройки',
    content,
    footer: '<button class="btn btn--primary" type="button" data-settings-save data-autofocus>Сохранить</button>',
    onMount({ root, close }) {
      const paint = () => {
        for (const b of root.querySelectorAll('[data-back-opt]')) b.setAttribute('aria-pressed', b.dataset.backOpt === draft.back ? 'true' : 'false');
        for (const b of root.querySelectorAll('[data-chipset-opt]')) b.setAttribute('aria-pressed', b.dataset.chipsetOpt === draft.chipset ? 'true' : 'false');
        const s = root.querySelector('#set-sound');
        const t = root.querySelector('#set-trainer');
        if (s) s.setAttribute('aria-checked', draft.sound ? 'true' : 'false');
        if (t) t.setAttribute('aria-checked', draft.trainer ? 'true' : 'false');
      };
      paint();
      root.addEventListener('click', (e) => {
        const back = e.target.closest('[data-back-opt]');
        if (back && !back.disabled) { draft.back = back.dataset.backOpt; paint(); return; }
        const chip = e.target.closest('[data-chipset-opt]');
        if (chip && !chip.disabled) { draft.chipset = chip.dataset.chipsetOpt; paint(); return; }
        if (e.target.closest('#set-sound')) { draft.sound = !draft.sound; paint(); return; }
        if (e.target.closest('#set-trainer')) { draft.trainer = !draft.trainer; paint(); return; }
        if (e.target.closest('[data-settings-tokens]')) {
          close();
          if (typeof onOpenTokens === 'function') onOpenTokens();
          return;
        }
        if (e.target.closest('[data-settings-seal]')) {
          close();
          if (typeof onOpenSeal === 'function') onOpenSeal();
          return;
        }
        if (e.target.closest('[data-settings-save]')) {
          onApply({ ...draft });
          close();
        }
      });
      root.addEventListener('input', (e) => {
        if (e.target && e.target.id === 'set-volume') draft.volume = Math.max(0, Math.min(1, Number(e.target.value) / 100));
      });
    },
  });
}
