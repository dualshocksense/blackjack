// Полёт карт из шуза с 3D-переворотом. Вынесено из animations.js.

import { cardBackSvg } from './table.js';
import { prefersReducedMotion, track, settle, center } from './anim-core.js';

const CARD_FLIGHT_MS = 430;

/**
 * Перелёт клона карты из fromEl в toEl по дуге.
 * opts: { delay, duration, down, flip, back, faceHtml }
 * Целевая карта прячется на время полёта (класс fx-incoming), клон летит поверх.
 * @returns {Promise<void>}
 */
export function flyCard(fromEl, toEl, opts = {}) {
  const reduced = prefersReducedMotion();
  if (reduced || !fromEl || !toEl || !fromEl.isConnected || !toEl.isConnected) return Promise.resolve();
  const back = opts.back || 'classic';
  const duration = opts.duration || CARD_FLIGHT_MS;
  const entry = { settled: false, anims: [], timer: null, cleanup: null, resolve: null, fx: !!(opts.fx !== false) };
  const promise = new Promise((resolve) => { entry.resolve = resolve; });
  track(entry);

  toEl.classList.add('fx-incoming');
  entry.cleanup = () => { toEl.classList.remove('fx-incoming'); };

  const start = () => {
    entry.timer = null;
    if (entry.settled) return;
    const a = fromEl.getBoundingClientRect();
    const b = toEl.getBoundingClientRect();
    if (!b.width || !b.height) { settle(entry); return; }
    const ghost = document.createElement('div');
    ghost.className = 'fx-card card' + (opts.down && !opts.flip ? ' card--down' : '');
    if (opts.fx === false) ghost.classList.add('fx-passive');
    ghost.dataset.back = back;
    ghost.style.left = b.left + 'px';
    ghost.style.top = b.top + 'px';
    ghost.style.width = b.width + 'px';
    ghost.style.height = b.height + 'px';
    ghost.style.margin = '0';
    ghost.innerHTML = `<div class="card-inner">
      <div class="card-face card-face--front">${opts.faceHtml || ''}</div>
      <div class="card-face card-face--back">${cardBackSvg(back)}</div>
    </div>`;
    (opts.layer || document.body).appendChild(ghost);
    entry.cleanup = () => { toEl.classList.remove('fx-incoming'); ghost.remove(); };

    const ca = center(a);
    const cb = center(b);
    const dx = ca.x - cb.x;
    const dy = ca.y - cb.y;
    const dist = Math.hypot(dx, dy) || 1;
    const lift = Math.min(110, dist * 0.2);
    const s = Math.max(0.3, a.width / b.width);
    const sm = (s + 1) / 2 + 0.06;
    const anims = [];

    const outer = ghost.animate([
      { transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) rotate(-13deg) scale(${s.toFixed(3)})`, opacity: 0.35, offset: 0 },
      { transform: `translate(${(dx * 0.46).toFixed(1)}px, ${(dy * 0.46 - lift).toFixed(1)}px) rotate(5deg) scale(${sm.toFixed(3)})`, opacity: 1, offset: 0.46 },
      { transform: 'translate(0px, 0px) rotate(0deg) scale(1)', opacity: 1, offset: 1 },
    ], { duration, easing: 'cubic-bezier(0.22, 0.72, 0.25, 1)', fill: 'both' });
    anims.push(outer);

    if (opts.flip) {
      // клон начинает рубашкой вверх (rotateY 180) и переворачивается в воздухе
      const inner = ghost.querySelector('.card-inner');
      const flip = inner.animate([
        { transform: 'rotateY(180deg)', offset: 0 },
        { transform: 'rotateY(180deg)', offset: 0.18 },
        { transform: 'rotateY(0deg)', offset: 0.78 },
        { transform: 'rotateY(0deg)', offset: 1 },
      ], { duration, easing: 'cubic-bezier(0.3, 0.6, 0.3, 1)', fill: 'both' });
      anims.push(flip);
    }
    entry.anims = anims;

    outer.finished.then(() => settle(entry), () => { /* отменена через finishAll */ });
  };

  if (opts.delay > 0) entry.timer = setTimeout(start, opts.delay);
  else start();
  return promise;
}