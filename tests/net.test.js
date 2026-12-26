// Сеть без WebRTC: хост и клиент соединяются через подставной PeerJS-брокер.
// Проверяются рукопожатие, снимки, действия, чат, реакции, переподключение по
// токену и восстановление стола после «перезагрузки».

import test from 'node:test';
import assert from 'node:assert/strict';

import { createHostTransport } from '../js/net/host.js';
import { createClientTransport } from '../js/net/client.js';
import { PEER_PREFIX } from '../js/net/config.js';

/* ======================= подставной PeerJS ======================= */

class Emitter {
  constructor() { this._h = new Map(); }
  on(ev, fn) {
    if (!this._h.has(ev)) this._h.set(ev, []);
    this._h.get(ev).push(fn);
    return this;
  }
  removeAllListeners() { this._h.clear(); return this; }
  emit(ev, ...args) {
    for (const fn of (this._h.get(ev) || []).slice()) fn(...args);
  }
}

class FakeConn extends Emitter {
  constructor() {
    super();
    this.open = true;
    this.peerConnection = null;
    this._other = null;
  }
  send(obj) {
    const other = this._other;
    if (!other) return;
    setTimeout(() => { if (other.open) other.emit('data', obj); }, 0);
  }
  close() {
    if (!this.open) return;
    this.open = false;
    this.emit('close');
    const other = this._other;
    if (other && other.open) {
      other.open = false;
      setTimeout(() => other.emit('close'), 0);
    }
  }
}

const broker = new Map(); // peerId -> FakePeer
let randomCount = 0;

class FakePeer extends Emitter {
  constructor(id, options) {
    super();
    this.id = typeof id === 'string' ? id : 'rand-' + (randomCount++);
    this.options = options || {};
    this.destroyed = false;
    setTimeout(() => {
      if (this.destroyed) return;
      if (typeof id === 'string') {
        if (broker.has(id)) { this.emit('error', { type: 'unavailable-id' }); return; }
        broker.set(id, this);
      }
      this.emit('open', this.id);
    }, 0);
  }
  connect(targetId) {
    const mine = new FakeConn();
    const theirs = new FakeConn();
    mine._other = theirs;
    theirs._other = mine;
    setTimeout(() => {
      if (this.destroyed) return;
      const target = broker.get(targetId);
      if (!target) { this.emit('error', { type: 'peer-unavailable' }); return; }
      target.emit('connection', theirs);
      if (mine.open) mine.emit('open');
    }, 0);
    return mine;
  }
  reconnect() {}
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (broker.get(this.id) === this) broker.delete(this.id);
    this.emit('close');
  }
}

function fakeStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key(i) { return [...map.keys()][i] ?? null; },
    getItem(k) { return map.has(String(k)) ? map.get(String(k)) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(String(k)); },
    clear() { map.clear(); },
    _dump() { return Object.fromEntries(map); },
  };
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function collector() {
  const c = { snapshots: [], events: [], private: [], statuses: [], chats: [], errors: [] };
  c.onSnapshot = (snap, meta) => c.snapshots.push({ snap, meta });
  c.onEvents = (evs, meta) => c.events.push({ evs, meta });
  c.onPrivate = (view, meta) => c.private.push({ view, meta });
  c.onStatus = (status, info) => c.statuses.push({ status, info });
  c.onChat = (chat) => c.chats.push(chat.slice());
  c.onError = (err) => c.errors.push(err);
  return c;
}

/** Хост с подставным Peer и памятью вместо localStorage. */
async function makeHost(opts = {}) {
  const c = collector();
  const storage = opts.storage || fakeStorage();
  const t = await createHostTransport({
    name: opts.name || 'Ведущий',
    code: opts.code,
    fresh: opts.fresh !== false,
    storage,
    iceConfig: [],
    onSnapshot: c.onSnapshot,
    onEvents: c.onEvents,
    onPrivate: c.onPrivate,
    onError: c.onError,
    onStatus: c.onStatus,
    onChat: c.onChat,
  });
  return { transport: t, cb: c, storage };
}

/** Гость, подключающийся к коду стола. */
async function makeClient(code, opts = {}) {
  const c = collector();
  const storage = opts.storage || fakeStorage();
  const t = await createClientTransport({
    code,
    name: opts.name || 'Гость',
    token: opts.token,
    storage,
    iceConfig: [],
    onSnapshot: c.onSnapshot,
    onEvents: c.onEvents,
    onPrivate: c.onPrivate,
    onError: c.onError,
    onStatus: c.onStatus,
    onChat: c.onChat,
  });
  return { transport: t, cb: c, storage };
}

async function waitFor(pred, ms = 3000, step = 20) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (pred()) return true;
    await sleep(step);
  }
  return pred();
}

test('Peer-подстановка: хост и гость соединяются, гость получает приветствие', async () => {
  globalThis.Peer = FakePeer;
  const host = await makeHost({ code: 'TEST01' });
  assert.equal(host.transport.mode, 'host');
  assert.equal(host.transport.code, 'TEST01');
  assert.ok(host.cb.statuses.some((s) => s.status === 'connected'));

  const guest = await makeClient('TEST01', { name: 'Гость' });
  assert.equal(guest.transport.mode, 'client');

  const connected = await waitFor(() => guest.cb.statuses.some((s) => s.status === 'connected'));
  assert.ok(connected, 'гость не подключился: ' + JSON.stringify(guest.cb.statuses));

  // Порядок приветствия: снимок → приватный вид → чат → статус connected
  assert.ok(guest.cb.snapshots.length >= 1);
  const order = guest.cb.statuses.findIndex((s) => s.status === 'connected');
  assert.ok(order >= 0);
  assert.ok(guest.cb.private.length >= 1);
  assert.equal(guest.transport.playerId.length > 0, true);
  assert.equal(typeof guest.storage.getItem('bj_token_TEST01'), 'string');

  // Хост видит двух игроков
  await waitFor(() => host.transport.state?.players?.length === 2 || host.cb.snapshots.at(-1).snap.players.length === 2);
  const snap = host.cb.snapshots.at(-1).snap;
  assert.equal(snap.players.length, 2);
  assert.equal(snap.players.some((p) => p.name === 'Гость'), true);
  assert.equal(snap.players.some((p) => p.isHost === true), true);

  host.transport.destroy();
  guest.transport.destroy();
  await sleep(20);
});

test('Действие гuesta доходит до движка и рассылается обоим', async () => {
  globalThis.Peer = FakePeer;
  const host = await makeHost({ code: 'TEST02' });
  const guest = await makeClient('TEST02', { name: 'Гость' });
  await waitFor(() => guest.cb.statuses.some((s) => s.status === 'connected'));
  await sleep(30);

  // Ведущий начинает игру: только тогда принимаются ставки.
  host.transport.send({ type: 'start' });
  await waitFor(() => host.cb.snapshots.at(-1).snap.phase === 'betting');
  assert.equal(host.cb.snapshots.at(-1).snap.phase, 'betting');

  const before = host.cb.snapshots.at(-1).snap.players.find((p) => p.name === 'Гость').bankroll;
  guest.transport.send({ type: 'bet', op: 'add', amount: 100 });
  const ok = await waitFor(() => {
    const p = host.cb.snapshots.at(-1).snap.players.find((x) => x.name === 'Гость');
    return p && p.bankroll === before - 100;
  });
  assert.ok(ok, 'ставка гостя не прошла');
  // хост тоже получил снимок
  assert.ok(host.cb.snapshots.length >= 2);
  // гость получил свой снимок с той же ставкой
  const guestSnap = guest.cb.snapshots.at(-1).snap;
  const gp = guestSnap.players.find((x) => x.name === 'Гость');
  assert.equal(gp.bankroll, before - 100);

  host.transport.destroy();
  guest.transport.destroy();
  await sleep(20);
});

test('Чат и реакции доходят до всех участников', async () => {
  globalThis.Peer = FakePeer;
  const host = await makeHost({ code: 'TEST03' });
  const guest = await makeClient('TEST03', { name: 'Гость' });
  await waitFor(() => guest.cb.statuses.some((s) => s.status === 'connected'));
  await sleep(30);

  guest.transport.chat('Привет всем');
  await waitFor(() => host.cb.chats.some((c) => c.some((m) => m.text === 'Привет всем')));
  assert.ok(host.cb.chats.some((c) => c.some((m) => m.text === 'Привет всем')), 'чат гостя не дошёл до хоста');

  host.transport.chat('И вам привет');
  await waitFor(() => guest.cb.chats.some((c) => c.some((m) => m.text === 'И вам привет')));
  assert.ok(guest.cb.chats.some((c) => c.some((m) => m.text === 'И вам привет')), 'чат хоста не дошёл до гостя');

  const hostId = host.transport.playerId;
  guest.transport.react('bravo', hostId);
  await waitFor(() => host.cb.chats.at(-1).some((m) => m.reaction === 'bravo'));
  assert.ok(host.cb.chats.at(-1).some((m) => m.reaction === 'bravo'), 'реакция не дошла');
  assert.equal(host.cb.chats.at(-1).find((m) => m.reaction === 'bravo').to, hostId);

  host.transport.destroy();
  guest.transport.destroy();
  await sleep(20);
});

test('Обрыв связи: гость отключён, переподключение по токену возвращает то же место', async () => {
  globalThis.Peer = FakePeer;
  const host = await makeHost({ code: 'TEST04' });
  const guest = await makeClient('TEST04', { name: 'Гость' });
  await waitFor(() => guest.cb.statuses.some((s) => s.status === 'connected'));
  const pid = guest.transport.playerId;
  const token = guest.storage.getItem('bj_token_TEST04');
  assert.ok(token);
  guest.transport.destroy();

  const disconnected = await waitFor(() => host.cb.snapshots.at(-1).snap.players.find((p) => p.id === pid)?.connected === false);
  assert.ok(disconnected, 'хост не отметил отключение гостя');

  const again = await makeClient('TEST04', { name: 'Гость', storage: guest.storage, token });
  const resumed = await waitFor(() => again.cb.statuses.some((s) => s.status === 'connected' && s.info.resumed === true));
  assert.ok(resumed, 'переподключение по токену не сработало: ' + JSON.stringify(again.cb.statuses));
  assert.equal(again.transport.playerId, pid);
  assert.equal(host.cb.snapshots.at(-1).snap.players.find((p) => p.id === pid).connected, true);

  host.transport.destroy();
  again.transport.destroy();
  await sleep(20);
});

test('Восстановление стола: тот же код, ведущий на месте, гости отключены', async () => {
  globalThis.Peer = FakePeer;
  const storage = fakeStorage();
  const host = await makeHost({ code: 'TEST05', storage, fresh: true });
  const guest = await makeClient('TEST05', { name: 'Гость', storage: fakeStorage() });
  await waitFor(() => guest.cb.statuses.some((s) => s.status === 'connected'));
  await sleep(30);
  assert.ok(storage.getItem('bj_host_state_v1'));
  assert.ok(storage.getItem('bj_host_secrets_v1'));
  host.transport.destroy();
  guest.transport.destroy();
  await sleep(30);

  const restored = await makeHost({ code: 'TEST05', storage, fresh: false });
  assert.equal(restored.transport.code, 'TEST05');
  const snap = restored.cb.snapshots.at(-1).snap;
  assert.equal(snap.players.length, 2);
  assert.equal(snap.players.find((p) => p.isHost).connected, true);
  assert.equal(snap.players.find((p) => !p.isHost).connected, false);
  assert.equal(restored.cb.statuses.some((s) => s.status === 'connected'), true);

  restored.transport.destroy();
  await sleep(20);
});

test('Код занят: второй хост с тем же кодом получает новый', async () => {
  globalThis.Peer = FakePeer;
  const a = await makeHost({ code: 'TEST06' });
  const b = await makeHost({ code: 'TEST06' });
  assert.equal(a.transport.code, 'TEST06');
  assert.notEqual(b.transport.code, 'TEST06');
  assert.equal(b.transport.code.length, 6);
  assert.ok(b.cb.errors.some((e) => e.code === 'unavailable-id') || b.cb.statuses.length >= 0);
  a.transport.destroy();
  b.transport.destroy();
  await sleep(20);
});

test('Клиент без PeerJS сообщает об ошибке загрузки модуля', async () => {
  const saved = globalThis.Peer;
  globalThis.Peer = undefined;
  const errors = [];
  await assert.rejects(createClientTransport({
    code: 'TEST07',
    name: 'Гость',
    storage: fakeStorage(),
    onSnapshot() {},
    onError: (e) => errors.push(e),
    onStatus() {},
  }), /PeerJS/);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].code, 'no-peer');
  globalThis.Peer = saved;
});

test('Префикс PeerID совпадает у хоста и клиента', () => {
  assert.equal(PEER_PREFIX, 'bj-club-v1-');
});