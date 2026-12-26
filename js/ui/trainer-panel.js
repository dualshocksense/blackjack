// Панель подсказок тренажёра под контролами: базовая стратегия и счёт Hi-Lo.

import { byId } from './shell.js';
import { trainerHtml } from './features.js';

export function renderTrainer(app) {
  const el = byId('ctrl-trainer');
  if (!el) return;
  if (!app.settings.trainer || !app.snapshot) {
    el.hidden = true;
    if (el.dataset.html) { el.dataset.html = ''; el.innerHTML = ''; }
    return;
  }
  const html = trainerHtml(app);
  el.hidden = !html;
  if (el.dataset.html !== html) {
    el.dataset.html = html;
    el.innerHTML = html;
  }
}
