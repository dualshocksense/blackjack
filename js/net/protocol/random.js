// Случайные коды и токены: код комнаты, hex-токены, id игроков.
// Без смещения по модулю (rejection sampling).

import { CODE_LENGTH, ROOM_CODE_ALPHABET } from '../config.js';

function randomUint32() {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0];
}

/** Код комнаты из CODE_LENGTH символов алфавита (без смещения по модулю). */
export function generateCode(length = CODE_LENGTH) {
  const n = ROOM_CODE_ALPHABET.length;
  const limit = Math.floor(0x100000000 / n) * n;
  let code = '';
  for (let i = 0; i < length; i++) {
    let v;
    do { v = randomUint32(); } while (v >= limit);
    code += ROOM_CODE_ALPHABET[v % n];
  }
  return code;
}

/** Нормализация кода комнаты: trim + верхний регистр. */
export function normalizeCode(code) {
  return String(code == null ? '' : code).trim().toUpperCase();
}

/** Случайный hex-токен (по умолчанию 16 байт → 32 hex-символа). */
export function randomToken(bytes = 16) {
  const arr = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(arr);
  let out = '';
  for (let i = 0; i < arr.length; i++) out += arr[i].toString(16).padStart(2, '0');
  return out;
}

/** Короткий случайный id игрока: 'p' + 8 hex. */
export function randomPlayerId() {
  return 'p' + randomToken(4);
}