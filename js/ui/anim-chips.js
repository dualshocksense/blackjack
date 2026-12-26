// Полёт фишек и стопки. Вынесено из animations.js.

import { chipMarkup, chipStackMarkup } from './table.js';
import { prefersReducedMotion, track, settle, center } from './anim-core.js';

/**
 * Перелёт фишки между элементами.
 * opts: { delay, duration, label (сколько на фишке), rotate }
 */
export function flyChip(fromEl, toEl, denom = 100, opts = {}) {
  if (prefersReducedMotion() || !fromEl || !toEl || !fromEl.isConnected || !toEl.isConnected) return Promise.resolve();
  const duration = opts.duration || 520;
  const entry = { settled: false, anims: [], timer: null, cleanup: null, resolve: null };
  const promise = new Promise((resolve) => { entry.resolve = resolve; });
  track(entry);

  const start = () => {
    entry.timer = null;
    if (entry.settled) return;
    const a = fromEl.getBoundingClientRect();
    const b = toEl.getBoundingClientRect();
    if (!b.width || !b.height || !a.width) { settle(entry); return; }
    const ghost = document.createElement('div');
    ghost.className = 'fx-chip';
    ghost.innerHTML = chipMarkup(denom, 'sm');
    ghost.style.left = (b.left + b.width / 2 - 15) + 'px';
    ghost.style.top = (b.top + b.height / 2 - 15) + 'px';
    document.body.appendChild(ghost);
    entry.cleanup = () => ghost.remove();

    const ca = center(a);
    const cb = center(b);
    const dx = ca.x - cb.x;
    const dy = ca.y - cb.y;
    const lift = Math.min(140, Math.hypot(dx, dy) * 0.32);
    const dir = opts.rotate ?? (Math.random() > 0.5 ? 1 : -1);
    const anim = ghost.animate([
      { transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) rotate(0deg) scale(0.8)`, opacity: 0.2, offset: 0 },
      { transform: `translate(${(dx * 0.5).toFixed(1)}px, ${(dy * 0.5 - lift).toFixed(1)}px) rotate(${dir * 100}deg) scale(1.18)`, opacity: 1, offset: 0.5 },
      { transform: `translate(0px, 0px) rotate(${dir * 180}deg) scale(1)`, opacity: 1, offset: 1 },
    ], { duration, easing: 'cubic-bezier(0.25, 0.6, 0.3, 1)', fill: 'both' });
    entry.anims.push(anim);
    anim.finished.then(() => settle(entry), () => {});
  };

  if (opts.delay > 0) entry.timer = setTimeout(start, opts.delay);
  else start();
  return promise;
}

/** Несколько фишек из точки A в точку B (для выигрыша/проигрыша). */
export function flyChips(fromEl, toEl, amount, opts = {}) {
  const abs = Math.abs(Math.trunc(amount || 0));
  if (abs < 10) return;
  const denoms = [1000, 500, 100, 50, 10];
  let rest = abs;
  const parts = [];
  for (const d of denoms) {
    while (rest >= d && parts.length < 4) { parts.push(d); rest -= d; }
  }
  if (!parts.length) return;
  const baseDelay = opts.delay || 0;
  parts.forEach((d, i) => {
    flyChip(fromEl, toEl, d, { delay: baseDelay + i * 70, duration: (opts.duration || 520) + i * 40 });
  });
}

/** Фишка летит из нажатой кнопки-фишки к своему месту (ставка). */
export function flyBetChip(fromEl, seatEl, denom) {
  if (!fromEl || !seatEl) return;
  flyChip(fromEl, seatEl, denom, { duration: 380 });
}

/** Показать стопку фишек в целевом элементе без перелёта (для мини-превью). */
export function chipStackHtml(amount) {
  return chipStackMarkup(amount, 'sm');
}