// Фишки: разметка одной фишки и стопок (вынесено из table.js).

import { fmt } from './format.js';

const CHIP_DENOMS = [1000, 500, 100, 50, 10];

export function chipMarkup(denom, size = '') {
  const cls = size ? ` chip--${size}` : '';
  return `<span class="chip${cls}" data-denom="${denom}" aria-hidden="true"><span>${denom}</span></span>`;
}

export function chipStackMarkup(amount, size = 'sm', max = 6) {
  const parts = [];
  let rest = Math.max(0, Math.trunc(amount || 0));
  for (const d of CHIP_DENOMS) {
    while (rest >= d && parts.length < max) { parts.push(d); rest -= d; }
  }
  if (!parts.length && rest > 0) parts.push(10);
  const chips = parts.map((d) => chipMarkup(d, size)).join('');
  const more = rest > 0 ? `<span class="chip-more">+${fmt(rest)}</span>` : '';
  return `<span class="chip-stack" aria-label="Ставка ${fmt(amount)} фишек">${chips}${more}</span>`;
}