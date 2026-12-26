// Протокол сети: версия, типы сообщений, санитайзеры, валидация действий, лимитеры.
// Модуль чистый: не трогает DOM, PeerJS и сеть. Используется и хостом, и клиентом, и тестами.
// Реализация разнесена по подкаталогу protocol/, здесь только реэкспорт публичного API.

import { REACTIONS } from './config.js';

export { REACTIONS };

export {
  PROTOCOL_VERSION, MSG, MAX_NAME, MAX_CHAT, MAX_MESSAGE_BYTES, MAX_ACTION_ID,
  MAX_TOKEN, MAX_AMOUNT, MAX_SEAT, ACTION_TYPES, BET_OPS,
} from './protocol/constants.js';

export { sanitizeName, sanitizeChat, checkSize } from './protocol/sanitize.js';

export { generateCode, normalizeCode, randomToken, randomPlayerId } from './protocol/random.js';

export { RateLimiter, SlidingWindowLimiter, ChatRateLimiter } from './protocol/limits.js';

export { isValidAction, isValidActionBody, validateClientMessage } from './protocol/validate.js';