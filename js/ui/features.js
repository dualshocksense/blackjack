// Фишки клуба: фасад над модулями реплик дилера, наград, достижений и тренажёра.
// Все прежние экспорты сохранены здесь, чтобы импорты других модулей не менялись.
// Печать шуза и чек вечера собираются в main.js/receipt.js.

export { pickQuip } from './dealer-quips.js';
export {
  CARD_BACKS, CHIPSETS, ACHIEVEMENTS, ACHIEVEMENT_BY_ID, unlockedRewards,
} from './rewards.js';
export { startSession, recordResult } from './achievements.js';
export { basicStrategy, trainerAdvice, hiLoValue, updateCount, trainerHtml } from './trainer.js';
