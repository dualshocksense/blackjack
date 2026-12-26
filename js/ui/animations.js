// Анимации стола: перелёт карт из шуза с 3D-переворотом, фишки, реакции.
// Всё на Web Animations API. Анимация никогда не блокирует управление:
// при новом снимке main.js зовёт finishAll(), и все полёты мгновенно завершаются.
// Реализация разнесена по модулям; здесь — стабильный публичный контракт.

export { prefersReducedMotion, finishAll, activeCount } from './anim-core.js';
export { flyCard } from './anim-cards.js';
export { flyChip, flyChips, flyBetChip, chipStackHtml } from './anim-chips.js';
export { flyReaction, showReactionPop } from './anim-reactions.js';
export { playEvents } from './anim-events.js';