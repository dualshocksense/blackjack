// Константы протокола: версия, типы сообщений, ограничения размеров.

export const PROTOCOL_VERSION = 1;

/** Типы сообщений (поле t). */
export const MSG = {
  HELLO: 'hello',
  WELCOME: 'welcome',
  STATE: 'state',
  EVENTS: 'events',
  PRIVATE: 'private',
  CHAT: 'chat',
  ACTION: 'action',
  REACTION: 'reaction',
  PING: 'ping',
  PONG: 'pong',
  BYE: 'bye',
  ERROR: 'error',
  HOST_SHUTDOWN: 'host-shutdown',
  JOINED: 'joined',
};

export const MAX_NAME = 20;
export const MAX_CHAT = 200;
export const MAX_MESSAGE_BYTES = 4096;
export const MAX_ACTION_ID = 64;
export const MAX_TOKEN = 128;
export const MAX_AMOUNT = 1000000;
export const MAX_SEAT = 5;

/** Белый список типов действий движка. */
export const ACTION_TYPES = [
  'bet', 'insurance', 'hit', 'stand', 'double', 'split',
  'surrender', 'reveal', 'sit', 'standUp', 'continue', 'loan', 'repay', 'start',
];

/** Белый список операций ставки. */
export const BET_OPS = ['add', 'undo', 'clear', 'repeat', 'double', 'side', 'behind', 'ready', 'skip'];