// SVG-карты: лицо, рубашка, разметка карты (вынесено из table.js).

import { SUIT_IS_RED } from '../engine/cards.js';
import { escapeHtml } from './format.js';

const FONT_NUM = "'Golos Text', 'Segoe UI', Arial, sans-serif";
const FONT_PIP = "'Segoe UI Symbol', 'Apple Symbols', 'Noto Sans Symbols 2', 'DejaVu Sans', serif";

function pipsFor(rank) {
  const A = 60, L = 45, R = 75;
  switch (rank) {
    case 'A': return [{ x: 60, y: 98, s: 54 }];
    case '2': return [{ x: A, y: 58 }, { x: A, y: 118 }];
    case '3': return [{ x: A, y: 52 }, { x: A, y: 88 }, { x: A, y: 124 }];
    case '4': return [{ x: L, y: 56 }, { x: R, y: 56 }, { x: L, y: 120 }, { x: R, y: 120 }];
    case '5': return [{ x: L, y: 56 }, { x: R, y: 56 }, { x: A, y: 88 }, { x: L, y: 120 }, { x: R, y: 120 }];
    case '6': return [{ x: L, y: 54 }, { x: R, y: 54 }, { x: L, y: 88 }, { x: R, y: 88 }, { x: L, y: 122 }, { x: R, y: 122 }];
    case '7': return [{ x: L, y: 54 }, { x: R, y: 54 }, { x: A, y: 71 }, { x: L, y: 88 }, { x: R, y: 88 }, { x: L, y: 122 }, { x: R, y: 122 }];
    case '8': return [{ x: L, y: 52 }, { x: R, y: 52 }, { x: A, y: 70 }, { x: L, y: 88 }, { x: R, y: 88 }, { x: A, y: 106 }, { x: L, y: 124 }, { x: R, y: 124 }];
    case '9': return [{ x: L, y: 46 }, { x: R, y: 46 }, { x: L, y: 74 }, { x: R, y: 74 }, { x: A, y: 89 }, { x: L, y: 104 }, { x: R, y: 104 }, { x: L, y: 132 }, { x: R, y: 132 }];
    case '10': return [{ x: L, y: 44 }, { x: R, y: 44 }, { x: L, y: 68 }, { x: R, y: 68 }, { x: A, y: 80 }, { x: L, y: 92 }, { x: R, y: 92 }, { x: A, y: 104 }, { x: L, y: 116 }, { x: R, y: 116 }, { x: L, y: 138 }, { x: R, y: 138 }];
    default: return [];
  }
}

function pipSvg(x, y, suit, size = 17, extra = '') {
  return `<text x="${x}" y="${y}" font-size="${size}" text-anchor="middle" dominant-baseline="central" font-family="${FONT_PIP}" fill="currentColor" ${extra}>${suit}</text>`;
}

/** Лицо карты (SVG-содержимое). */
export function cardFrontSvg(card) {
  const red = SUIT_IS_RED[card.s] ? 'card-red' : 'card-black';
  const r = card.r;
  const rankFont = r === '10' ? 23 : 29;
  const corner = `
    <g fill="currentColor">
      <text x="11" y="27" font-size="${rankFont}" font-weight="700" font-family="${FONT_NUM}" letter-spacing="${r === '10' ? '-1.2' : '0'}">${r}</text>
      <text x="19" y="48" font-size="17" text-anchor="middle" font-family="${FONT_PIP}">${card.s}</text>
    </g>`;
  const cornerBr = `<g transform="rotate(180 60 84)">${corner}</g>`;
  let center = '';
  if (['J', 'Q', 'K'].includes(r)) {
    center = `
      <rect x="35" y="44" width="50" height="80" rx="5" fill="none" stroke="currentColor" stroke-opacity="0.32" stroke-width="1.4"/>
      <rect x="39" y="48" width="42" height="72" rx="3" fill="none" stroke="currentColor" stroke-opacity="0.2" stroke-width="1"/>
      <text x="60" y="88" font-size="31" font-weight="700" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" fill="currentColor">${r}</text>
      <text x="60" y="111" font-size="18" text-anchor="middle" font-family="${FONT_PIP}" fill="currentColor">${card.s}</text>`;
  } else {
    center = pipsFor(r).map((p) => pipSvg(p.x, p.y, card.s, p.s || 17)).join('');
  }
  return `<svg viewBox="0 0 120 168" class="${red}" aria-hidden="true" focusable="false">
    <rect x="0.5" y="0.5" width="119" height="167" rx="7" fill="#F7F7F2" stroke="#CFC9BA" stroke-width="1"/>
    ${center}${corner}${cornerBr}
  </svg>`;
}

let backPatternSeq = 0;

/** Рубашка карты (SVG-содержимое). */
export function cardBackSvg(back = 'classic') {
  const id = 'bp' + (++backPatternSeq);
  return `<svg viewBox="0 0 120 168" aria-hidden="true" focusable="false">
    <defs>
      <pattern id="${id}" width="14" height="14" patternUnits="userSpaceOnUse">
        <path d="M0 14 L14 0 M-3 3 L3 -3 M11 17 L17 11" class="back-line" stroke-width="1.2" fill="none"/>
        <circle cx="7" cy="7" r="1" class="back-line" fill="currentColor" stroke="none" opacity="0.5"/>
      </pattern>
    </defs>
    <rect x="0.5" y="0.5" width="119" height="167" rx="7" fill="#F7F7F2" stroke="#CFC9BA" stroke-width="1"/>
    <rect class="back-base" x="4" y="4" width="112" height="160" rx="6"/>
    <rect x="6.5" y="6.5" width="107" height="155" rx="4.5" fill="url(#${id})" opacity="0.85"/>
    <rect class="back-frame" x="9" y="9" width="102" height="150" rx="4" fill="none" stroke-width="1.8"/>
    <g transform="translate(60 84)">
      <rect class="back-medallion" x="-23" y="-23" width="46" height="46" rx="4" transform="rotate(45)" stroke-width="1.6"/>
      <rect class="back-medallion" x="-14" y="-14" width="28" height="28" rx="3" transform="rotate(45)" stroke-width="1.2"/>
      <text x="0" y="1" text-anchor="middle" dominant-baseline="central" font-size="20" font-family="${FONT_PIP}" fill="#F7F7F2" fill-opacity="0.82">♠</text>
    </g>
    <circle cx="60" cy="30" r="2.2" fill="#F7F7F2" fill-opacity="0.6"/>
    <circle cx="60" cy="138" r="2.2" fill="#F7F7F2" fill-opacity="0.6"/>
  </svg>`;
}

/**
 * Разметка карты.
 * opts: { down, back, flipReady, cardId, extraClass, peek }
 */
export function cardMarkup(card, opts = {}) {
  const back = opts.back || 'classic';
  const down = !!opts.down || !card || card.hidden;
  const classes = ['card'];
  if (down) classes.push('card--down');
  if (opts.extraClass) classes.push(opts.extraClass);
  const dataBack = `data-back="${escapeHtml(back)}"`;
  const dataId = opts.cardId ? ` data-card-id="${escapeHtml(opts.cardId)}"` : '';
  const front = down ? '' : cardFrontSvg(card);
  return `<div class="${classes.join(' ')}" ${dataBack}${dataId} aria-hidden="true">
    <div class="card-inner">
      <div class="card-face card-face--front">${front}</div>
      <div class="card-face card-face--back">${cardBackSvg(back)}</div>
    </div>
  </div>`;
}

function hashStr(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Рубашка для конкретного игрока: серия из 3 побед меняет вид рубашки. */
export function backForPlayer(player, baseBack) {
  if (player && player.stats && player.stats.streak >= 3) {
    const i = (hashStr(player.id) % 3);
    return ['emerald', 'midnight', 'charcoal'][i];
  }
  return baseBack || 'classic';
}