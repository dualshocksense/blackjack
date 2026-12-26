// Ядро анимаций: реестр активных анимаций, мгновенное завершение,
// учёт prefers-reduced-motion. Вынесено из animations.js.

const active = new Set();

export function prefersReducedMotion() {
  return !!(globalThis.matchMedia && globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

export function track(entry) {
  active.add(entry);
  return entry;
}

/** Мгновенно завершить все анимации (вызывается перед отрисовкой нового снимка). */
export function finishAll() {
  for (const entry of Array.from(active)) settle(entry);
}

/** Сколько анимаций ещё играет (для отладки/тестов). */
export function activeCount() {
  return active.size;
}

export function settle(entry) {
  if (entry.settled) return;
  entry.settled = true;
  if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
  if (entry.anims) {
    for (const a of entry.anims) { try { a.cancel(); } catch { /* уже завершена */ } }
    entry.anims.length = 0;
  }
  if (entry.cleanup) {
    try { entry.cleanup(); } catch { /* узел уже удалён */ }
  }
  active.delete(entry);
  if (entry.resolve) entry.resolve(false);
}

export function center(rect) {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}