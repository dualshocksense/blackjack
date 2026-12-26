// Санитайзеры текста: имя игрока и сообщение чата.
// Без управляющих и невидимых символов, нормализация NFC.

import { MAX_NAME, MAX_CHAT, MAX_MESSAGE_BYTES } from './constants.js';

// Управляющие символы, нулевой ширины и переключение направления письма.
const STRIP_RE = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;

function normalizeText(s) {
  let out = typeof s === 'string' ? s : (s == null ? '' : String(s));
  try { out = out.normalize('NFC'); } catch { /* ignore */ }
  return out;
}

/** Имя игрока: 1..20 символов, без управляющих и невидимых, пустое → «Гость». HTML не экранируется. */
export function sanitizeName(s) {
  let out = normalizeText(s);
  out = out.replace(/[\r\n\t]+/g, ' ').replace(STRIP_RE, '');
  out = out.replace(/\s+/g, ' ').trim();
  out = Array.from(out).slice(0, MAX_NAME).join('').trim();
  return out || 'Гость';
}

/** Текст чата: до 200 символов, без управляющих, trim, пустое → ''. HTML не экранируется. */
export function sanitizeChat(s) {
  if (typeof s !== 'string') return '';
  let out = normalizeText(s);
  out = out.replace(/[\r\n\t]+/g, ' ').replace(STRIP_RE, '');
  out = out.replace(/\s+/g, ' ').trim();
  out = Array.from(out).slice(0, MAX_CHAT).join('').trim();
  return out;
}

/** Проверка размера сообщения (в символах JSON) до разбора. */
export function checkSize(raw) {
  let str;
  if (typeof raw === 'string') str = raw;
  else {
    try { str = JSON.stringify(raw); } catch { return false; }
  }
  return typeof str === 'string' && str.length <= MAX_MESSAGE_BYTES;
}