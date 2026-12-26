// Реакции: полёт по дуге и всплывающая метка у места. Вынесено из animations.js.

import { prefersReducedMotion, track, settle } from './anim-core.js';

/**
 * Полёт реакции по дуге из точки fromPoint в точку toPoint (координаты окна).
 * svgHtml — готовая SVG-разметка. onArrive вызывается по прилёту, даже если анимацию досрочно завершили.
 */
export function flyReaction(layerEl, fromPoint, toPoint, svgHtml, opts = {}) {
  const onArrive = () => { if (entry.arrived) return; entry.arrived = true; try { opts.onArrive && opts.onArrive(); } catch { /* ignore */ } };
  const entry = { settled: false, anims: [], timer: null, cleanup: null, resolve: null, arrived: false };
  const promise = new Promise((resolve) => { entry.resolve = resolve; });
  if (!layerEl) { onArrive(); return Promise.resolve(); }
  const layerRect = layerEl.getBoundingClientRect();
  const from = { x: fromPoint.x - layerRect.left, y: fromPoint.y - layerRect.top };
  const to = { x: toPoint.x - layerRect.left, y: toPoint.y - layerRect.top };
  if (prefersReducedMotion()) { onArrive(); return Promise.resolve(); }
  track(entry);

  const ghost = document.createElement('div');
  ghost.className = 'flying-reaction';
  ghost.innerHTML = svgHtml;
  ghost.style.left = (from.x - 24) + 'px';
  ghost.style.top = (from.y - 24) + 'px';
  layerEl.appendChild(ghost);
  entry.cleanup = () => { ghost.remove(); onArrive(); };

  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy) || 1;
  const lift = Math.min(180, 70 + dist * 0.28);
  const dir = dx >= 0 ? 1 : -1;
  const anim = ghost.animate([
    { transform: 'translate(0px, 0px) scale(0.5) rotate(0deg)', opacity: 0, offset: 0 },
    { transform: `translate(${(dx * 0.14).toFixed(1)}px, ${(-lift * 0.45).toFixed(1)}px) scale(1.12) rotate(${dir * 20}deg)`, opacity: 1, offset: 0.18 },
    { transform: `translate(${(dx * 0.56).toFixed(1)}px, ${(dy * 0.56 - lift).toFixed(1)}px) scale(1) rotate(${dir * -16}deg)`, opacity: 1, offset: 0.6 },
    { transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(0.72) rotate(0deg)`, opacity: 0.85, offset: 1 },
  ], { duration: opts.duration || 680, easing: 'cubic-bezier(0.3, 0.55, 0.35, 1)', fill: 'both' });
  entry.anims.push(anim);
  anim.finished.then(() => settle(entry), () => {});
  return promise;
}

/** Всплывающая метка реакции у места (CSS-анимация reaction-pop). */
export function showReactionPop(targetEl, svgHtml, label, duration = 2600) {
  if (!targetEl) return;
  const pop = document.createElement('div');
  pop.className = 'reaction-pop';
  pop.innerHTML = svgHtml;
  if (label) {
    const span = document.createElement('span');
    span.textContent = label;
    pop.appendChild(span);
  }
  targetEl.appendChild(pop);
  setTimeout(() => pop.remove(), prefersReducedMotion() ? 600 : duration);
}