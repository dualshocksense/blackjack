// Валидация входящих сообщений гостя по белому списку:
// приветствие, действия, чат, реакции, ping, bye.

import { REACTIONS } from '../config.js';
import { sanitizeName, sanitizeChat, checkSize } from './sanitize.js';
import {
  MSG, PROTOCOL_VERSION, MAX_MESSAGE_BYTES, MAX_ACTION_ID, MAX_TOKEN,
  MAX_AMOUNT, MAX_SEAT, ACTION_TYPES, BET_OPS,
} from './constants.js';

const NO_ARG_TYPES = new Set([
  'hit', 'stand', 'double', 'split', 'surrender', 'reveal',
  'standUp', 'continue', 'loan', 'start',
]);

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isId(v) {
  return (typeof v === 'string' && v.length >= 1 && v.length <= MAX_ACTION_ID)
    || (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0);
}

function isAmount(v) {
  return typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= MAX_AMOUNT;
}

function isKnownTarget(targetId, knownIds) {
  if (knownIds == null) return true;
  if (knownIds instanceof Map || knownIds instanceof Set) return knownIds.has(targetId);
  if (Array.isArray(knownIds)) return knownIds.includes(targetId);
  if (typeof knownIds === 'object') return Object.prototype.hasOwnProperty.call(knownIds, targetId);
  return true;
}

function onlyKeys(obj, allowed) {
  const keys = Object.keys(obj);
  for (const k of keys) {
    if (!allowed.includes(k)) return false;
    const v = obj[k];
    if (v !== null && typeof v === 'object') return false; // вложенность запрещена
    if (typeof v === 'function' || typeof v === 'symbol' || typeof v === 'bigint') return false;
  }
  return true;
}

/**
 * Проверка тела действия (a) по белому списку.
 * knownIds — необязательный список/множество id игроков для targetId.
 * @returns {boolean}
 */
export function isValidActionBody(a, knownIds) {
  if (!isPlainObject(a)) return false;
  const type = a.type;
  if (typeof type !== 'string' || !ACTION_TYPES.includes(type)) return false;

  if (type === 'bet') {
    const op = a.op;
    if (typeof op !== 'string' || !BET_OPS.includes(op)) return false;
    if (op === 'add') {
      if (!onlyKeys(a, ['type', 'op', 'amount'])) return false;
      return isAmount(a.amount);
    }
    if (op === 'side') {
      if (!onlyKeys(a, ['type', 'op', 'kind', 'amount'])) return false;
      if (a.kind !== 'pp' && a.kind !== 'p3') return false;
      return isAmount(a.amount);
    }
    if (op === 'behind') {
      if (!onlyKeys(a, ['type', 'op', 'amount', 'targetId'])) return false;
      if (typeof a.targetId !== 'string' || a.targetId.length < 1 || a.targetId.length > MAX_ACTION_ID) return false;
      if (!isKnownTarget(a.targetId, knownIds)) return false;
      return isAmount(a.amount);
    }
    if (!onlyKeys(a, ['type', 'op'])) return false;
    return true;
  }

  if (type === 'insurance') {
    if (!onlyKeys(a, ['type', 'take'])) return false;
    return typeof a.take === 'boolean';
  }

  if (type === 'sit') {
    if (!onlyKeys(a, ['type', 'seat'])) return false;
    return typeof a.seat === 'number' && Number.isSafeInteger(a.seat) && a.seat >= 0 && a.seat <= MAX_SEAT;
  }

  if (type === 'repay') {
    if (!onlyKeys(a, ['type', 'amount'])) return false;
    if (a.amount === undefined) return true;
    return isAmount(a.amount);
  }

  if (NO_ARG_TYPES.has(type)) {
    return onlyKeys(a, ['type']);
  }

  return false;
}

function validateActionMessage(msg, knownIds) {
  if (!isPlainObject(msg)) return { ok: false, code: 'bad-message', message: 'Некорректное действие' };
  const keys = Object.keys(msg);
  if (keys.some((k) => k !== 't' && k !== 'id' && k !== 'a')) {
    return { ok: false, code: 'bad-message', message: 'Лишние поля в сообщении действия' };
  }
  if (msg.t !== MSG.ACTION) return { ok: false, code: 'bad-message', message: 'Ожидалось действие' };
  if (!isId(msg.id)) return { ok: false, code: 'bad-message', message: 'Некорректный id действия' };
  if (!isValidActionBody(msg.a, knownIds)) {
    return { ok: false, code: 'bad-message', message: 'Недопустимое действие' };
  }
  return { ok: true, action: { ...msg.a } };
}

/**
 * Валидация сообщения-действия {t:'action', id, a}.
 * knownIds — необязательный список известных игроков для targetId ставки за спиной.
 */
export function isValidAction(msg, knownIds) {
  return validateActionMessage(msg, knownIds).ok;
}

function fail(code, message) {
  return { ok: false, error: { code, message } };
}

/**
 * Валидация любого сообщения гостя→хост.
 * raw — объект от PeerJS или JSON-строка.
 * @returns {{ok:true, msg:object}|{ok:false, error:{code:string, message:string}}}
 */
export function validateClientMessage(raw, knownIds) {
  let msg = raw;
  if (typeof raw === 'string') {
    if (raw.length > MAX_MESSAGE_BYTES) return fail('bad-message', 'Сообщение слишком большое');
    try { msg = JSON.parse(raw); } catch { return fail('bad-message', 'Некорректное сообщение'); }
  } else if (raw && typeof raw === 'object') {
    if (!checkSize(raw)) return fail('bad-message', 'Сообщение слишком большое');
  } else {
    return fail('bad-message', 'Некорректное сообщение');
  }
  if (!isPlainObject(msg)) return fail('bad-message', 'Некорректное сообщение');

  const t = msg.t;
  if (typeof t !== 'string') return fail('bad-message', 'Не указан тип сообщения');

  if (t === MSG.HELLO) {
    if (!onlyKeys(msg, ['t', 'v', 'name', 'token'])) return fail('bad-message', 'Некорректное приветствие');
    if (msg.v !== PROTOCOL_VERSION) return fail('version', 'Версия игры устарела. Обновите страницу.');
    if (typeof msg.name !== 'string') return fail('bad-message', 'Не указано имя');
    if (msg.token !== undefined && msg.token !== null) {
      if (typeof msg.token !== 'string' || msg.token.length < 8 || msg.token.length > MAX_TOKEN) {
        return fail('bad-message', 'Некорректный токен');
      }
    }
    const out = { t: MSG.HELLO, v: PROTOCOL_VERSION, name: sanitizeName(msg.name) };
    if (typeof msg.token === 'string' && msg.token.length) out.token = msg.token;
    return { ok: true, msg: out };
  }

  if (t === MSG.ACTION) {
    const res = validateActionMessage(msg, knownIds);
    if (!res.ok) return fail(res.code, res.message);
    return { ok: true, msg: { t: MSG.ACTION, id: msg.id, a: res.action } };
  }

  if (t === MSG.CHAT) {
    if (!onlyKeys(msg, ['t', 'id', 'text'])) return fail('bad-message', 'Некорректное сообщение чата');
    if (!isId(msg.id)) return fail('bad-message', 'Некорректный id сообщения');
    if (typeof msg.text !== 'string') return fail('bad-message', 'Пустое сообщение чата');
    const text = sanitizeChat(msg.text);
    if (!text) return fail('bad-message', 'Пустое сообщение чата');
    return { ok: true, msg: { t: MSG.CHAT, id: msg.id, text } };
  }

  if (t === MSG.REACTION) {
    if (!onlyKeys(msg, ['t', 'id', 'reaction', 'to'])) return fail('bad-message', 'Некорректная реакция');
    if (!isId(msg.id)) return fail('bad-message', 'Некорректный id реакции');
    if (typeof msg.reaction !== 'string' || !REACTIONS.includes(msg.reaction)) {
      return fail('bad-message', 'Неизвестная реакция');
    }
    if (msg.to !== undefined && msg.to !== null && (typeof msg.to !== 'string' || msg.to.length > MAX_ACTION_ID)) {
      return fail('bad-message', 'Некорректный адресат реакции');
    }
    const out = { t: MSG.REACTION, id: msg.id, reaction: msg.reaction, to: typeof msg.to === 'string' ? msg.to : null };
    return { ok: true, msg: out };
  }

  if (t === MSG.PING) {
    if (!onlyKeys(msg, ['t', 'ts'])) return fail('bad-message', 'Некорректный ping');
    if (msg.ts !== undefined && (typeof msg.ts !== 'number' || !Number.isFinite(msg.ts))) {
      return fail('bad-message', 'Некорректный ping');
    }
    return { ok: true, msg: { t: MSG.PING, ts: typeof msg.ts === 'number' ? msg.ts : 0 } };
  }

  if (t === MSG.BYE) {
    if (!onlyKeys(msg, ['t'])) return fail('bad-message', 'Некорректное сообщение');
    return { ok: true, msg: { t: MSG.BYE } };
  }

  return fail('bad-message', 'Неизвестный тип сообщения');
}