import { createDeck } from './cards.js';

/** Криптостойкий генератор целых [0, max) без смещения по модулю. */
export function secureRng(max) {
  if (!Number.isInteger(max) || max <= 0) throw new RangeError('max must be a positive integer');
  if (max === 1) return 0;
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  const c = globalThis.crypto;
  if (!c || !c.getRandomValues) throw new Error('crypto.getRandomValues is required');
  for (;;) {
    c.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % max;
  }
}

/** Fisher–Yates. Возвращает новый массив, исходный не меняет. */
export function shuffle(cards, rng = secureRng) {
  const a = cards.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng(i + 1);
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}

export function randomSalt(bytes = 16) {
  const arr = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(arr);
  let s = '';
  for (const b of arr) s += b.toString(16).padStart(2, '0');
  return s;
}

export function createShoe({ decks = 6, penetration = 0.75, rng = secureRng } = {}) {
  const cards = [];
  for (let d = 0; d < decks; d++) cards.push(...createDeck(d));
  const shuffled = shuffle(cards, rng);
  const total = shuffled.length;
  const cut = Math.max(1, Math.floor(total * penetration));
  return {
    decks,
    cards: shuffled,
    pos: 0,
    cut,
    salt: randomSalt(),
    hash: null,       // SHA-256 от порядка карт и соли (commitment)
    shuffleNo: 1,
    history: [],      // { cards, salt, hash, verified? } — раскрытые прошлые шузы
  };
}

export function needsShuffle(shoe) {
  return shoe.pos >= shoe.cut;
}

/** Тянет карту из шуза. Если карты кончились — null. */
export function drawCard(shoe) {
  if (shoe.pos >= shoe.cards.length) return null;
  return shoe.cards[shoe.pos++];
}

/** Сколько карт осталось до отрезной карты (минимум 0). */
export function cardsUntilCut(shoe) {
  return Math.max(0, shoe.cut - shoe.pos);
}

function bytesToHex(buf) {
  const u = new Uint8Array(buf);
  let s = '';
  for (const b of u) s += b.toString(16).padStart(2, '0');
  return s;
}

export async function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (!subtle) {
    // Node без globalThis.crypto.subtle (старые версии)
    const { createHash } = await import('node:crypto');
    return createHash('sha256').update(data).digest('hex');
  }
  return bytesToHex(await subtle.digest('SHA-256', data));
}

export function shoeCommitString(cards, salt) {
  return cards.map((c) => c.r + c.s).join(',') + '|' + salt;
}

export function hashCards(cards, salt) {
  return sha256Hex(shoeCommitString(cards, salt));
}

/** Печать шуза: хеш от ПОРЯДКА КАРТ и соли. */
export async function commitShoe(shoe) {
  const hash = await hashCards(shoe.cards, shoe.salt);
  shoe.hash = hash;
  return { hash, salt: shoe.salt };
}

export async function verifyCommitment(cards, salt, hash) {
  const h = await hashCards(cards, salt);
  return h === hash;
}

/** Раскрывает шуз: возвращает порядок карт, соль и хеш. */
export function revealShoe(shoe) {
  return { cards: shoe.cards.slice(), salt: shoe.salt, hash: shoe.hash };
}
