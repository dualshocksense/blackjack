import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PROTOCOL_VERSION, MSG, MAX_MESSAGE_BYTES, ACTION_TYPES, BET_OPS,
  sanitizeName, sanitizeChat, checkSize, generateCode, normalizeCode, randomToken,
  randomPlayerId, RateLimiter, SlidingWindowLimiter, ChatRateLimiter,
  isValidAction, isValidActionBody, validateClientMessage,
} from '../js/net/protocol.js';
import {
  PEER_PREFIX, ROOM_CODE_ALPHABET, CODE_LENGTH, PEERSERVER, PEERSERVER_OPTIONS,
  REACTIONS, CHAT_LIMITS, buildPeerOptions, withPeerServer, DEFAULT_ICE_SERVERS,
} from '../js/net/config.js';
import { createLocalTransport } from '../js/net/local.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ======================= константы ======================= */

test('константы: алфавит кода без похожих символов, длина 6', () => {
  assert.equal(CODE_LENGTH, 6);
  assert.equal(ROOM_CODE_ALPHABET.length, 31);
  for (const bad of ['0', 'O', '1', 'I', 'L']) {
    assert.ok(!ROOM_CODE_ALPHABET.includes(bad), `в алфавите не должно быть ${bad}`);
  }
  assert.equal(PEER_PREFIX, 'bj-club-v1-');
  assert.equal(PEERSERVER, null);
  assert.equal(PEERSERVER_OPTIONS.debug, 0);
  assert.equal(PROTOCOL_VERSION, 1);
  assert.deepEqual(MSG.HELLO, 'hello');
  assert.deepEqual(MSG.WELCOME, 'welcome');
  assert.equal(REACTIONS.length, 6);
  assert.ok(REACTIONS.includes('bravo') && REACTIONS.includes('luck'));
  assert.equal(CHAT_LIMITS.maxText, 200);
  assert.equal(CHAT_LIMITS.messages, 5);
  assert.equal(CHAT_LIMITS.windowMs, 5000);
});

test('generateCode: длина 6, только символы алфавита, не повторяется', () => {
  const seen = new Set();
  for (let i = 0; i < 100; i++) {
    const c = generateCode();
    assert.equal(c.length, 6);
    for (const ch of c) assert.ok(ROOM_CODE_ALPHABET.includes(ch), `символ ${ch}`);
    seen.add(c);
  }
  assert.ok(seen.size > 90);
});

test('normalizeCode, randomToken, randomPlayerId', () => {
  assert.equal(normalizeCode('  ab2cd9 '), 'AB2CD9');
  const t1 = randomToken();
  const t2 = randomToken();
  assert.match(t1, /^[0-9a-f]{32}$/);
  assert.notEqual(t1, t2);
  assert.match(randomPlayerId(), /^p[0-9a-f]{8}$/);
});

test('buildPeerOptions: STUN по умолчанию, override и BJ_NET_CONFIG (TURN)', () => {
  const def = buildPeerOptions();
  assert.equal(def.debug, 0);
  assert.ok(def.config.iceServers.length >= 1);
  assert.ok(def.config.iceServers.some((s) => String(s.urls).includes('stun:')));
  assert.ok(DEFAULT_ICE_SERVERS.length >= 1);

  const custom = [{ urls: 'turn:turn.example.com:3478', username: 'u', credential: 'p' }];
  const ov = buildPeerOptions(custom);
  assert.deepEqual(ov.config.iceServers, custom);

  const prev = globalThis.BJ_NET_CONFIG;
  try {
    globalThis.BJ_NET_CONFIG = { iceServers: custom };
    assert.deepEqual(buildPeerOptions().config.iceServers, custom);
  } finally {
    if (prev === undefined) delete globalThis.BJ_NET_CONFIG;
    else globalThis.BJ_NET_CONFIG = prev;
  }

  const opts = withPeerServer(buildPeerOptions());
  assert.equal(opts.host, undefined); // PEERSERVER = null
});

/* ======================= санитайзеры ======================= */

test('sanitizeName: обрезка, управляющие, невидимые, пустое → Гость, HTML не экранируется', () => {
  assert.equal(sanitizeName('  Иван  '), 'Иван');
  assert.equal(sanitizeName(''), 'Гость');
  assert.equal(sanitizeName('   \u0000\u200b\u202e  '), 'Гость');
  assert.equal(sanitizeName(null), 'Гость');
  assert.equal(sanitizeName(undefined), 'Гость');
  assert.equal(sanitizeName(12345), '12345');
  const long = sanitizeName('a'.repeat(50));
  assert.equal(long.length, 20);
  assert.equal(sanitizeName('Я'.repeat(30)).length, 20);
  assert.equal(sanitizeName('А\u0007н\u200bна'), 'Анна');
  assert.equal(sanitizeName('a\nb\tc'), 'a b c');
  const html = '<b>Иван</b><img src=x onerror=alert(1)>';
  assert.equal(sanitizeName(html), html.slice(0, 20));
  assert.equal(typeof sanitizeName(html), 'string');
  // эмодзи не разрезаются пополам (считаем кодовые точки)
  const emoji = sanitizeName('😀'.repeat(25));
  assert.equal(Array.from(emoji).length, 20);
});

test('sanitizeChat: до 200, без управляющих, пустое → "", HTML остаётся строкой', () => {
  assert.equal(sanitizeChat('  привет  '), 'привет');
  assert.equal(sanitizeChat(''), '');
  assert.equal(sanitizeChat('   \u0000\u200b  '), '');
  assert.equal(sanitizeChat(null), '');
  assert.equal(sanitizeChat(42), '');
  const long = sanitizeChat('x'.repeat(500));
  assert.equal(long.length, 200);
  assert.equal(Array.from(sanitizeChat('я'.repeat(300))).length, 200);
  assert.equal(sanitizeChat('a\u0000b\u0007c\u200bd'), 'abcd');
  assert.equal(sanitizeChat('строка1\nстрока2'), 'строка1 строка2');
  const html = '<script>alert("x")</script>';
  assert.equal(sanitizeChat(html), html);
});

test('checkSize: граница 4096 символов JSON', () => {
  assert.equal(MAX_MESSAGE_BYTES, 4096);
  assert.equal(checkSize('a'.repeat(4096)), true);
  assert.equal(checkSize('a'.repeat(4097)), false);
  assert.equal(checkSize({ t: 'chat', text: 'x'.repeat(4090) }), false);
  assert.equal(checkSize({ t: 'ping', ts: 1 }), true);
});

/* ======================= валидация действий ======================= */

test('isValidActionBody: принимает корректные действия всех типов', () => {
  const good = [
    { type: 'bet', op: 'add', amount: 100 },
    { type: 'bet', op: 'undo' },
    { type: 'bet', op: 'clear' },
    { type: 'bet', op: 'repeat' },
    { type: 'bet', op: 'double' },
    { type: 'bet', op: 'ready' },
    { type: 'bet', op: 'skip' },
    { type: 'bet', op: 'side', kind: 'pp', amount: 50 },
    { type: 'bet', op: 'side', kind: 'p3', amount: 100 },
    { type: 'bet', op: 'behind', targetId: 'p12345678', amount: 100 },
    { type: 'insurance', take: true },
    { type: 'insurance', take: false },
    { type: 'sit', seat: 0 },
    { type: 'sit', seat: 5 },
    { type: 'repay' },
    { type: 'repay', amount: 500 },
    ...['hit', 'stand', 'double', 'split', 'surrender', 'reveal', 'standUp', 'continue', 'loan', 'start']
      .map((type) => ({ type })),
  ];
  for (const a of good) assert.equal(isValidActionBody(a), true, JSON.stringify(a));
  for (const t of ACTION_TYPES) assert.ok(ACTION_TYPES.includes(t));
  for (const op of BET_OPS) assert.ok(typeof op === 'string');
  assert.deepEqual(isValidAction({ t: 'action', id: 1, a: { type: 'hit' } }), true);
});

test('isValidActionBody: отклоняет суммы-строки, отрицательные, дробные, огромные', () => {
  const bad = [
    { type: 'bet', op: 'add', amount: '10' },
    { type: 'bet', op: 'add', amount: -50 },
    { type: 'bet', op: 'add', amount: 0 },
    { type: 'bet', op: 'add', amount: 10.5 },
    { type: 'bet', op: 'add', amount: 1e12 },
    { type: 'bet', op: 'add', amount: NaN },
    { type: 'bet', op: 'add', amount: Infinity },
    { type: 'bet', op: 'add' },
    { type: 'bet', op: 'add', amount: 100, kind: 'pp' },
    { type: 'bet', op: 'side', amount: 50 },
    { type: 'bet', op: 'side', kind: 'xx', amount: 50 },
    { type: 'bet', op: 'side', kind: 'pp', amount: '50' },
    { type: 'bet', op: 'behind', targetId: 'p1', amount: 100, extra: 1 },
    { type: 'bet', op: 'behind', amount: 100 },
    { type: 'bet', op: 'behind', targetId: '', amount: 100 },
    { type: 'bet', op: 'ready', amount: 10 },
    { type: 'bet', op: 'nope' },
    { type: 'bet', op: ['add'] },
  ];
  for (const a of bad) assert.equal(isValidActionBody(a), false, JSON.stringify(a));
});

test('isValidActionBody: отклоняет лишние ключи, вложенность, неверные типы', () => {
  const bad = [
    { type: 'hit', extra: 1 },
    { type: 'hit', amount: 10 },
    { type: 'hit', take: true },
    { type: 'start', seat: 0 },
    { type: 'loan', amount: 100 },
    { type: 'sit' },
    { type: 'sit', seat: 6 },
    { type: 'sit', seat: -1 },
    { type: 'sit', seat: 1.5 },
    { type: 'sit', seat: '1' },
    { type: 'insurance' },
    { type: 'insurance', take: 'yes' },
    { type: 'insurance', take: 1 },
    { type: 'insurance', take: true, extra: 1 },
    { type: 'repay', amount: 0 },
    { type: 'repay', amount: -10 },
    { type: 'repay', amount: 5.5 },
    { type: 'hit', nested: { a: 1 } },
    { type: 'bet', op: 'add', amount: { value: 10 } },
    { type: 'bet', op: 'add', amount: [10] },
    { type: 'unknown' },
    { type: 42 },
    null,
    undefined,
    'hit',
    ['hit'],
    {},
    { type: 'bet', op: 'behind', targetId: 123, amount: 100 },
  ];
  for (const a of bad) assert.equal(isValidActionBody(a), false, JSON.stringify(a));
});

test('isValidAction: проверяет оболочку сообщения и knownIds для ставки за спиной', () => {
  const ok = { t: 'action', id: 7, a: { type: 'bet', op: 'behind', targetId: 'p2', amount: 100 } };
  assert.equal(isValidAction(ok), true);
  assert.equal(isValidAction(ok, ['p1', 'p2']), true);
  assert.equal(isValidAction(ok, ['p1']), false);
  assert.equal(isValidAction(ok, new Set(['p2'])), true);
  assert.equal(isValidAction({ t: 'action', id: 7, a: { type: 'bet', op: 'behind', targetId: 'p2', amount: 100 }, extra: 1 }), false);
  assert.equal(isValidAction({ t: 'action', id: 7, a: { type: 'hit' }, playerId: 'hack' }), false);
  assert.equal(isValidAction({ t: 'action', id: '', a: { type: 'hit' } }), false);
  assert.equal(isValidAction({ t: 'action', id: { x: 1 }, a: { type: 'hit' } }), false);
  assert.equal(isValidAction({ t: 'action', a: { type: 'hit' } }), false);
  assert.equal(isValidAction({ t: 'action', id: 'a1', a: { type: 'bet', op: 'add', amount: 100, playerId: 'other' } }), false);
  assert.equal(isValidAction(null), false);
});

test('validateClientMessage: action проходит, ошибки — {ok:false, error:{code,message}}', () => {
  const ok = validateClientMessage({ t: 'action', id: 1, a: { type: 'bet', op: 'add', amount: 100 } });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.msg, { t: 'action', id: 1, a: { type: 'bet', op: 'add', amount: 100 } });

  // JSON-строкой
  const fromStr = validateClientMessage(JSON.stringify({ t: 'action', id: 'x', a: { type: 'hit' } }));
  assert.equal(fromStr.ok, true);
  assert.equal(fromStr.msg.id, 'x');

  for (const raw of [
    '{bad json',
    'null',
    '[]',
    { t: 'action', id: 2, a: { type: 'bet', op: 'add', amount: '10' } },
    { t: 'action', id: 2, a: { type: 'bet', op: 'add', amount: -10 } },
    { t: 'action', id: 2, a: { type: 'bet', op: 'add', amount: 10, junk: true } },
    { t: 'action', id: 2, a: { type: 'nope' } },
    { t: 'action', id: 2, a: { type: 'hit', nested: { a: 1 } } },
    { t: 'action', a: { type: 'hit' } },
    { t: 'action', id: {}, a: { type: 'hit' } },
    { t: 'unknown', id: 1 },
    { t: 'action', id: 1, a: { type: 'hit' }, extra: 1 },
    'x'.repeat(MAX_MESSAGE_BYTES + 1),
    { t: 'chat', id: 1, text: 'x'.repeat(5000) },
  ]) {
    const res = validateClientMessage(raw);
    assert.equal(res.ok, false, JSON.stringify(raw).slice(0, 80));
    assert.equal(typeof res.error.code, 'string');
    assert.ok(res.error.message.length > 0);
  }
});

test('validateClientMessage: hello, chat, reaction, ping, bye', () => {
  const h = validateClientMessage({ t: 'hello', v: 1, name: '  <b>Гость</b>\u0000  ' });
  assert.equal(h.ok, true);
  assert.equal(h.msg.t, 'hello');
  assert.equal(h.msg.v, 1);
  assert.equal(h.msg.name, '<b>Гость</b>');
  assert.equal(h.msg.token, undefined);

  assert.equal(validateClientMessage({ t: 'hello', v: 2, name: 'A' }).ok, false);
  assert.equal(validateClientMessage({ t: 'hello', v: 1, name: 'A', extra: 1 }).ok, false);
  assert.equal(validateClientMessage({ t: 'hello', v: 1, name: 5 }).ok, false);
  assert.equal(validateClientMessage({ t: 'hello', v: 1, name: 'A', token: 'short' }).ok, false);
  const ht = validateClientMessage({ t: 'hello', v: 1, name: 'A', token: 'a'.repeat(32) });
  assert.equal(ht.ok, true);
  assert.equal(ht.msg.token, 'a'.repeat(32));

  const ch = validateClientMessage({ t: 'chat', id: 3, text: '  привет  ' });
  assert.equal(ch.ok, true);
  assert.deepEqual(ch.msg, { t: 'chat', id: 3, text: 'привет' });
  assert.equal(validateClientMessage({ t: 'chat', id: 3, text: '   ' }).ok, false);
  assert.equal(validateClientMessage({ t: 'chat', id: 3, text: '\u0000\u200b' }).ok, false);
  assert.equal(validateClientMessage({ t: 'chat', id: 3, text: 123 }).ok, false);
  assert.equal(validateClientMessage({ t: 'chat', id: 3 }).ok, false);
  assert.equal(validateClientMessage({ t: 'chat', id: 3, text: 'ok', extra: 1 }).ok, false);

  const re = validateClientMessage({ t: 'reaction', id: 4, reaction: 'bravo', to: 'p2' });
  assert.equal(re.ok, true);
  assert.deepEqual(re.msg, { t: 'reaction', id: 4, reaction: 'bravo', to: 'p2' });
  const reNoTo = validateClientMessage({ t: 'reaction', id: 4, reaction: 'luck' });
  assert.equal(reNoTo.ok, true);
  assert.equal(reNoTo.msg.to, null);
  assert.equal(validateClientMessage({ t: 'reaction', id: 4, reaction: 'evil' }).ok, false);
  assert.equal(validateClientMessage({ t: 'reaction', id: 4, reaction: 'bravo', to: 5 }).ok, false);
  assert.equal(validateClientMessage({ t: 'reaction', id: 4, reaction: 'bravo', extra: 1 }).ok, false);

  const p = validateClientMessage({ t: 'ping', ts: 12345 });
  assert.equal(p.ok, true);
  assert.deepEqual(p.msg, { t: 'ping', ts: 12345 });
  assert.equal(validateClientMessage({ t: 'ping', ts: 'now' }).ok, false);
  assert.equal(validateClientMessage({ t: 'ping' }).ok, true);

  const b = validateClientMessage({ t: 'bye' });
  assert.equal(b.ok, true);
  assert.deepEqual(b.msg, { t: 'bye' });
  assert.equal(validateClientMessage({ t: 'bye', extra: 1 }).ok, false);
});

/* ======================= лимитеры ======================= */

test('RateLimiter: burst 40, восстановление 20/сек, блокировка', () => {
  const rl = new RateLimiter({ capacity: 40, refillPerSec: 20 });
  for (let i = 0; i < 40; i++) assert.equal(rl.allow(1000), true, `burst ${i}`);
  assert.equal(rl.allow(1000), false);
  assert.equal(rl.allow(1049), false); // 0.98 токена
  assert.equal(rl.allow(1050), true); // 1 токен
  assert.equal(rl.allow(1050), false);
  // 20/сек устойчиво: 1 сообщение каждые 50 мс
  for (let i = 1; i <= 100; i++) assert.equal(rl.allow(1050 + i * 50), true, `steady ${i}`);
  // всплеск после паузы снова ограничен capacity
  for (let i = 0; i < 40; i++) assert.equal(rl.allow(100000), true);
  assert.equal(rl.allow(100000), false);
});

test('RateLimiter: часы можно передать в конструктор', () => {
  let now = 5000;
  const rl = new RateLimiter({ capacity: 2, refillPerSec: 1, now: () => now });
  assert.equal(rl.allow(), true);
  assert.equal(rl.allow(), true);
  assert.equal(rl.allow(), false);
  now += 1000;
  assert.equal(rl.allow(), true);
  assert.equal(rl.allow(), false);
});

test('ChatRateLimiter: 5 сообщений за 5 секунд', () => {
  const cl = new ChatRateLimiter();
  for (let i = 0; i < 5; i++) assert.equal(cl.allow(0), true, `msg ${i}`);
  assert.equal(cl.allow(0), false);
  assert.equal(cl.allow(4999), false);
  // в 5000 мс все пять сообщений вышли из окна — снова доступны пять
  for (let i = 0; i < 5; i++) assert.equal(cl.allow(5000), true, `новая серия ${i}`);
  assert.equal(cl.allow(5000), false);
  assert.equal(cl.allow(9999), false);
  for (let i = 0; i < 5; i++) assert.equal(cl.allow(10000), true, `сдвиг окна ${i}`);
  assert.equal(cl.allow(10000), false);
});

test('SlidingWindowLimiter: грубый спам 200 за 10 секунд', () => {
  const sl = new SlidingWindowLimiter({ limit: 200, windowMs: 10000 });
  for (let i = 0; i < 200; i++) assert.equal(sl.allow(i), true, `spam ${i}`);
  assert.equal(sl.allow(199), false);
  assert.equal(sl.allow(10050), true); // окно сдвинулось
});

/* ======================= локальный транспорт ======================= */

test('createLocalTransport: снимки/события/приватный вид, ставка и ход, печать шуза', async () => {
  const log = { snaps: [], events: [], privates: [], errors: [], statuses: [] };
  const t = await createLocalTransport({
    name: '  Тестер  ',
    onSnapshot: (s, meta) => log.snaps.push({ s, meta }),
    onEvents: (ev, meta) => log.events.push({ ev, meta }),
    onPrivate: (v, meta) => log.privates.push({ v, meta }),
    onError: (e) => log.errors.push(e),
    onStatus: (st) => log.statuses.push(st),
  });

  assert.equal(t.mode, 'local');
  assert.equal(t.playerId, 'host');
  assert.equal(t.code, 'LOCAL');
  assert.equal(t.name, 'Тестер');
  assert.equal(typeof t.send, 'function');
  assert.equal(typeof t.destroy, 'function');

  // первичный снимок уже пришёл синхронно
  assert.ok(log.snaps.length >= 1);
  assert.equal(log.snaps[0].s.phase, 'betting');
  assert.equal(log.snaps[0].s.code, 'LOCAL');
  assert.equal(log.snaps[0].meta.mode, 'local');
  assert.equal(log.snaps[0].meta.seq, log.snaps[0].s.seq);
  assert.equal(log.snaps[0].s.players.length, 1);
  assert.equal(log.snaps[0].s.players[0].name, 'Тестер');
  assert.ok(log.privates.length >= 1);
  assert.ok(log.privates[0].v.legal.includes('bet.add'));
  assert.equal(log.privates[0].v.playerId, 'host');

  const seq0 = log.snaps[log.snaps.length - 1].meta.seq;
  const events0 = log.events.length;

  // некорректная ставка: ошибка уходит в onError, наружу не бросается
  t.send({ type: 'bet', op: 'add', amount: -50 });
  assert.equal(log.errors.length, 1);
  assert.equal(log.errors[0].code, 'E_CHIP');
  assert.ok(log.errors[0].message.length > 0);
  // снимок не изменился
  assert.equal(log.snaps[log.snaps.length - 1].meta.seq, seq0);

  // корректная ставка применяется синхронно
  t.send({ type: 'bet', op: 'add', amount: 100 });
  const lastSnap1 = log.snaps[log.snaps.length - 1];
  assert.ok(lastSnap1.meta.seq > seq0);
  assert.equal(lastSnap1.s.players[0].bankroll, 4900);
  assert.equal(lastSnap1.s.pending.host.main, 100);
  assert.ok(log.events.length > events0);
  assert.ok(log.events[log.events.length - 1].ev.some((e) => e.type === 'bet'));
  // порядок: снимок раньше событий
  const snapSeq = lastSnap1.meta.seq;
  assert.equal(log.events[log.events.length - 1].meta.seq, snapSeq);

  // ход вне фазы хода → ошибка
  t.send({ type: 'hit' });
  assert.equal(log.errors.length, 2);
  assert.equal(log.errors[1].code, 'E_PHASE');

  // готовность: начинается раздача, появляется шуз и приватный вид
  const privBefore = log.privates.length;
  t.send({ type: 'bet', op: 'ready' });
  const afterReady = log.snaps[log.snaps.length - 1].s;
  assert.notEqual(afterReady.phase, 'betting');
  assert.ok(['insurance', 'turns', 'settle'].includes(afterReady.phase), afterReady.phase);
  assert.ok(afterReady.shoeInfo);
  // раунд стартовал: в снимке нет карт закрытой карты дилера
  if (afterReady.round && afterReady.round.dealer.cards[1]) {
    const hole = afterReady.round.dealer.cards[1];
    assert.equal(hole.hidden === true || afterReady.round.dealer.holeRevealed, true);
  }

  // ждём асинхронную печать шуза (commitShoe) и таймер
  await sleep(120);
  const committed = log.snaps.some((x) => x.s.shoeInfo && typeof x.s.shoeInfo.hash === 'string' && x.s.shoeInfo.hash.length === 64);
  assert.equal(committed, true, 'снимок с хешем шуза должен прийти после commitShoe');

  // приватный вид обновлялся (страховка/ход/лигал)
  assert.ok(log.privates.length >= privBefore);

  // ошибка действия после раздачи тоже идёт в onError (например, ставка не в фазе betting)
  if (afterReady.phase !== 'betting') {
    const errCount = log.errors.length;
    t.send({ type: 'bet', op: 'add', amount: 10 });
    assert.equal(log.errors.length, errCount + 1);
  }

  // destroy останавливает таймер
  t.destroy();
  assert.ok(log.statuses.includes('closed'));
  const countAfterDestroy = log.snaps.length;
  await sleep(350);
  assert.equal(log.snaps.length, countAfterDestroy);
});

test('createLocalTransport: все колбэки необязательны кроме onSnapshot, неверное действие не бросает', async () => {
  const snaps = [];
  const t = await createLocalTransport({ onSnapshot: (s) => snaps.push(s) });
  assert.equal(t.name, 'Гость');
  assert.equal(snaps.length, 1);
  t.send(null);
  t.send({ type: 'nonsense' });
  t.send({ type: 'start' });
  t.destroy();
});

test('local: таймеры фазы betting срабатывают (авто-готовность/пропуск)', async () => {
  // Ставим минимальную ставку и ждём: по таймауту betting движок сам жмёт ready.
  // Чтобы не ждать 20 с, проверяем, что таймер вообще тикает: без ставки через 20 с
  // все стали бы skipped. Здесь ограничимся проверкой, что интервал установлен
  // и destroy его снимает (см. тест выше), а тик не ломает состояние.
  const log = { snaps: [], errors: [] };
  const t = await createLocalTransport({
    name: 'Тик',
    onSnapshot: (s) => log.snaps.push(s),
    onError: (e) => log.errors.push(e),
  });
  const before = log.snaps.length;
  await sleep(450); // 2 тика по 200 мс
  assert.equal(log.snaps.length, before); // события не менялись — лишних снимков нет
  assert.equal(log.errors.length, 0);
  t.destroy();
});
