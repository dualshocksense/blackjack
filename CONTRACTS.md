# CONTRACTS.md — контракты блэкджека

Источник правды — `SPEC.md`. Этот файл фиксирует имена, формы данных и границы модулей. Меняем только по согласованию (через `DECISIONS.md`).

## Границы

- `js/engine/*` — чистые функции, ноль DOM, ноль сети, ноль `setTimeout`. Время и случайность приходят снаружи (`ctx = { now, rng }`).
- `js/net/*` — транспорт. Единственное место, знающее PeerJS. Хост зовёт движок; гости шлют намерения и получают снимки.
- `js/ui/*`, `js/main.js`, `css/*` — DOM. Не импортируют PeerJS и не знают про WebRTC. Получают `transport`, `snapshot`, `events`.
- `tests/*` — `node --test`, только `node:test`, `node:assert`, импорт движка через относительные пути.

## Термины

- **Карта**: `{ id: 's3-A', r: 'A'|'2'..'K', s: '♠'|'♥'|'♦'|'♣' }` (`id` уникален в шузе, префикс колоды).
- **Снимок (snapshot)**: публичное состояние для UI. Никогда не содержит `shoe`, соли, порядка колоды, закрытых карт (кроме рубашек), токенов.
- **Намерение (action)**: `{ type, ... }` от игрока. Хост подставляет `playerId` из соединения и вызывает `dispatch`.

## Деньги

Только целые числа. Ставки кратны 10. Лимиты стола `minBet=10`, `maxBet=1000` (настраивает хост, кратны 10). Старт `bankroll=5000`. Долг: `borrow(state, playerId)` → +1000 к банку и долгу; `repay(state, playerId, amount)`.

## Движок: `js/engine/`

Модули: `cards`, `shoe`, `hand`, `rules`, `payouts`, `bank`, `errors`, `state`,
`wallet`, `settle`, `turns`, `insurance`, `auto`, `deal`, `betting`, `players`,
`snapshot`, `persistence`, `round`. Публичный API движка весь живёт в `round.js`
(тонкий оркестратор: `dispatch`/`tick` и ре-экспорт остальных функций), поэтому
импортёры (`js/net/*`, `tests/*`) зависят только от `round.js`, `shoe.js` и
`errors.js`. Разделение сделано по правилу SPEC «файл длиннее ~300 строк дели на
модули»; контракты ниже описывают публичный API, а не внутренние границы.

### cards.js
- `RANKS`, `SUITS`, `SUIT_NAMES`, `SUIT_IS_RED`
- `rankValue(r)` → 1..10 (A=1, J/Q/K=10)
- `createDeck(deckIndex)` → 52 карты
- `cardLabel(card)` → `'A♠'`, `isRed(card)`

### shoe.js
- `createShoe({ decks=6, penetration=0.75, rng=secureRng })` → `{ decks, cards, pos: 0, cut: Math.floor(52*decks*penetration), salt, hash: null, history: [] }` (перемешанный Фишером–Йетсом; `cut=234` для 6 колод)
- `secureRng(max)` → целое `[0,max)` без смещения (`crypto.getRandomValues`, rejection sampling)
- `shuffle(cards, rng)` → новый массив
- `needsShuffle(shoe)` → `shoe.pos >= shoe.cut`
- `drawCard(shoe)` → мутирует `shoe` (`pos++`), возвращает карту или `null`
- `commitShoe(shoe)` → `Promise<{hash, salt}>` (SHA-256 hex от JSON-строки `cards` + `':'` + `salt`)
- `verifyCommitment(cards, salt, hash)` → `Promise<boolean>`
- `hashCards(cards, salt)` → `Promise<string>`

### hand.js
- `handValue(cards)` → `{ value, soft, isBust, isBlackjack }` (`isBlackjack` — ровно 2 карты и 21; мягкая 21 A+A+9: `value=21, soft=true, isBlackjack=false`)
- `isPairByValue(cards)` → две карты равного достоинства (10/J/Q/K — пара; для сплита)
- `dealerShouldHit(cards)` → `handValue(cards).value < 17` (S17)

### rules.js
- `SUITS`, `isStraight3(r1,r2,r3)` (A-2-3 и Q-K-A, без K-A-2)
- `evalPerfectPairs(c1,c2)` → `{ key:'perfect'|'color'|'mixed'|'none', name, mult }` (25/12/6/0)
- `eval21plus3(c1,c2,c3)` → `{ key:'suitedTrips'|'straightFlush'|'trips'|'straight'|'flush'|'none', name, mult }` (100/40/30/10/5/0)
- `canDouble(hand)` — ровно 2 карты, не split-ace, не закончена
- `canSplit(pr, hand, handsCount)` — ровно 2 карты равного достоинства, `handsCount < 4`
- `canSurrender(hand)` — ровно 2 карты, не после сплита, не удвоена
- `canHit`, `canStand`

### payouts.js
- `settleHand(hand, dealerCards, { dealerBJ })` → `{ outcome:'blackjack'|'win'|'push'|'lose'|'surrender', profit, returned }`
  - `profit` — изменение капитала игрока относительно уже списанной ставки (БД: +1.5×bet, победа +bet, ничья 0, поражение −bet, сдача −bet/2). `returned` — сколько фишек возвращается на стол (bet+profit) и сразу в банк.
  - `hand.evenMoney` → прибыль +bet всегда (1:1).
  - 21 после сплита — `win` 1:1 (не блэкджек).
- `settleSideBets(pr, dealerUpcard)` → `{ pp:{key,name,mult,stake,profit}|null, p3:{...}|null }`
- `settleInsurance(pr, dealerBJ)` → `{ stake, profit }`

### bank.js
- `placeBet` / `returnBet` — списание и возврат с фишек в ставку (внутри `round.js`)
- `applyLoan(player)`, `applyRepay(player, amount)` → мутируют `bankroll`, `debt`
- `updateStats(player, result)` — `played, won, best, streak, bestStreak, net`
- `CHIPS = [10,50,100,500,1000]`, `START_BANKROLL=5000`, `LOAN_AMOUNT=1000`

### round.js — машина состояний
Экспорт:
- `GameError extends Error { code }`
- `createGame(options)` → state. `options: { code, decks=6, minBet=10, maxBet=1000, timers }`. `timers = { betting:20000, turn:20000, insurance:10000, peek:5000, settle:5000 }`.
- `addPlayer(state, { id, name }, ctx)` → `{ state, events }` (свободное место → садится; иначе зритель)
- `removePlayer(state, id)` → `{ state, events }`
- `sit(state, id, seat)` / `standUp(state, id)` → `{ state, events, error? }`
- `dispatch(state, action, ctx)` → `{ state, events }`, бросает `GameError` с русским `message` (текст показывается игроку). `ctx = { now, rng }`.
- `tick(state, now)` → `{ state, events }` — обрабатывает истёкшие таймеры (`phaseEndsAt`, `peek.endsAt`), идемпотентно.
- `publicSnapshot(state)` → снимок (см. ниже)
- `privateView(state, playerId)` → `{ peek?: { hand, card } }` — только для владельца руки с отложенным показом после Double
- `legalActions(state, playerId)` → `string[]` (например `['hit','stand','double','split','surrender']`)
- `serializeHost(state)` → JSON-строка; `deserializeHost(json)` → state (для localStorage хоста). При восстановлении незаконченный раунд отменяется, ставки возвращаются (`recoverFromReload`).
- `seatOrder(state)` → id игроков по местам 0..5

Фазы: `lobby → betting → dealing → insurance → turns → dealer → settle → betting`. Из `insurance` можно уйти в `settle` (БД дилера) или `turns`; `lobby` — пока хост не нажал «Начать игру» (`action {type:'start'}`). После `settle` по таймеру `settle` → `betting`.

`state`:
```js
{
  code, createdAt, config:{decks,minBet,maxBet,timers},
  phase, phaseEndsAt, phaseStartedAt, roundNo,
  players: { [id]: { id, name, seat, bankroll, debt, stats, lastBet:{main,pp,p3}, connected, isHost, achievements:[] } },
  pending: { [id]: { main, pp, p3, ready } },   // ставки в фазе betting (уже списаны с bankroll)
  shoe: { ... } | null,
  round: {
    no, participants:[id], players:{ [id]:{
      hands:[ { cards:[], bet, doubled, fromSplit, splitAces, finished, stood, surrendered, bust, evenMoney, peek:null|{card,endsAt,revealed} } ],
      handIndex:0, sideBets:{pp,p3}, sideResults:null, insurance:0, insuranceResult:null,
      behind:[{fromId,amount}], result:null
    } },
    dealer:{ cards:[], holeRevealed:false },
    turnOrder:[id], turnPos:-1, turnStartedAt:0, insuranceDone:{}, insuranceOrder:[id], insurancePos:-1
  } | null,
  events: [],            // последние события (для отладки/снимка не обязательны)
  settleInfo: null | { no, results:[...] }  // итоги последнего раунда для UI в фазе settle
}
```

Действия (`action.type`):
- `start` (только хост) — `lobby → betting`
- `bet` — `{ op:'add'|'undo'|'clear'|'repeat'|'double'|'ready'|'skip'|'side', amount?, kind?:'pp'|'p3' }` — только в `betting`.
- `insurance` — `{ take:true|false }` — в фазе `insurance` для игроков из `insuranceOrder`; для блэкджека это «равные деньги».
- `hit`, `stand`, `double`, `split`, `surrender` — в `turns` для активного игрока.
- `reveal` — в `turns`, владелец руки после Double открывает карту досрочно (раньше 5 с).
- `sit` `{ seat }`, `standUp` — в любой фазе; посреди раунда `sit` только зрителю (ждёт следующей раздачи), `standUp` действующего игрока запрещён.

События (`events[]`, каждый `{ type, ... }`): `phase`, `dealt` (`{to:{kind:'player',id,hand}|{kind:'dealer'}, hidden, card?}`), `reveal` (`{to, card}`), `turn` (`{id, hand}`), `bet`, `chips` (`{ playerId, from, to, amount }`), `result` (`{ playerId, ... }`), `say` (`{ key, text }` — реплика дилера), `shuffle`, `shuffleReveal`, `timeout`. События для закрытых карт НЕ содержат `card`.

Таймауты (`tick`): `betting` → все, кто не ready, становятся ready (если есть основная ставка) или skip; `insurance` → отказ; `turns` → `stand` активной руки; `peek.endsAt` → `reveal`; `settle` → `betting`. В `dealing`/`dealer` таймеров нет (переходы мгновенные).

### Снимок
```js
{
  code, phase, phaseEndsAt, now: <не в снимке — время клиента>, serverNow,
  roundNo, minBet, maxBet, timers, config:{decks,minBet,maxBet},
  players: [ { id, name, seat, bankroll, debt, stats, connected, isHost, achievements, lastBet } ], // по местам, затем зрители
  spectators: [ { id, name } ],
  pending: { main, pp, p3, ready, skipped },   // для viewerId (null для зрителей)
  shoeInfo: { decks, played, total, cut, hash, shuffleNo }, // только счётчики и commitment; порядок скрыт
  round: null | {
    no, dealer:{ cards:[{hidden:true}|card], holeRevealed }, dealerValue: number|null,
    turnPos, turnId, turnHand,
    players: { [id]: { hands:[ { cards:[card|{hidden:true}], bet, doubled, splitAces, fromSplit, finished, stood, surrendered, bust, evenMoney, peek:{hidden:boolean, card?} } ], handIndex, sideBets, sideResults, insurance, insuranceResult, behind:[{fromId,amount}], result, active } },
    turnOrder, participants
  },
  settleInfo,
  legal: { [viewerId]: [...] } // вычисляется на клиенте из фазы/снимка или приходит только в приватном виде
  revealedShoe?: { cards, salt, hash, verified? } // после перетасовки — для проверки печати шуза
  chat: [ { id, from, name, text, ts, reaction? } ]  // последние 50 сообщений (держится слоем сети)
}
```
`serverNow` нужен клиенту для оценки остатка таймера: `remaining = phaseEndsAt - (clientNow + offset)`.

## Сеть: `js/net/`

- `protocol.js` — фасад над `protocol/constants.js` (`PROTOCOL_VERSION`, `MSG`, `ACTION_TYPES`, `BET_OPS`), `protocol/sanitize.js` (`sanitizeName`, `sanitizeChat`), `protocol/random.js` (`generateCode`, `normalizeCode`, `randomToken`, `randomPlayerId`), `protocol/limits.js` (`RateLimiter`, `SlidingWindowLimiter`, `ChatRateLimiter`), `protocol/validate.js` (`isValidAction`, `isValidActionBody`, `validateClientMessage`). Все прежние экспорты сохранены в фасаде.
- `config.js` — `PEER_PREFIX='bj-club-v1-'`, `PEER_OPTIONS` (config ICE с публичными STUN и местом под TURN из `window.BJ_NET_CONFIG`), `PEERSERVER` (по умолчанию публичный PeerJS cloud), `RATE_LIMITS`, `CLIENT_LIMITS`, `CHAT_LIMITS`, `ROOM_CODE_ALPHABET='ABCDEFGHJKMNPQRSTUVWXYZ23456789'` (без 0/O/1/I/L), `CODE_LENGTH=6`.
- `storage.js` — общие хелперы транспортов: `makeSafeCall(tag)`, `defaultStorage/storageGet/storageSet/storageRemove`, `buildInviteUrl`, `repairSeatBetting`.
- `peerUtils.js` — `openPeerOnce(PeerCtor, peerId, options)`, `peerErrorMessage(type)`.
- `local.js` — `createLocalTransport({ onSnapshot, onEvents, onError, onPrivate })` → `transport` для одиночной игры без PeerJS. Объект `transport`: `{ mode:'local', start(name), send(action), destroy() }`. У локального транспорта НЕТ `chat`/`react` — UI сообщает, что чат и реакции доступны только по сети.
- `host.js` — `createHostTransport(opts)` → `Promise<transport>`; `{ mode:'host', playerId, code, name, inviteUrl, send, chat, react, destroy }`. Внутри: `host/constants.js` (ключи localStorage), `host/broadcast.js` (снимок/события/приватный вид, `persist`/`persistSecrets`, печать шуза), `host/chat.js` (чат/реакции с лимитом), `host/connections.js` (жизненный цикл Peer-соединений: hello/token, welcome, входящие сообщения, отключение и 60-секундное удержание места).
- `client.js` — `createClientTransport(opts)` → `Promise<transport>`; `{ mode:'client', playerId, code, name, get state(), send, chat, react, destroy }`. Внутри: `client/attempt.js` (одна попытка подключения: новый Peer + DataConnection + hello), `client/ingest.js` (перевод времени снимков, welcome; `transport.playerId` мутируется после welcome).
  - `onStatus` значения: `'connecting'|'connected'|'host-lost'|'reconnecting'|'not-found'|'rejected'|'closed'`.
- Сообщения (все JSON, `v:1`):
  - гость→хост: `{t:'hello', v, name, token?}`; `{t:'action', id, a:<action>}`; `{t:'chat', id, text}`; `{t:'reaction', id, to?, reaction}`; `{t:'ping', ts}`; `{t:'bye'}`
  - хост→гость: `{t:'welcome', v, playerId, token, seat, hostName, state:<snapshot>, chat, serverNow, seq}`; `{t:'state', seq, state, chat?, serverNow}`; `{t:'events', seq, events}` (можно объединить в state); `{t:'private', seq, view}`; `{t:'error', id?, code, message}`; `{t:'pong', ts}`; `{t:'host-shutdown'}`; `{t:'joined', ...}` (для гостя без токена — токен в welcome, хранится в localStorage `bj_token_<CODE>`).
- Секреты: `token` — случайная строка 32 hex, живёт в `player.secret`, в `publicSnapshot` не попадает. Переподключение с тем же токеном возвращает место, если с последнего отключения прошло < 60 с (иначе место освобождается, токен аннулируется).
- Перезагрузка хоста: `serializeHost` в localStorage `bj_host_state`; при загрузке страницы с `?room=CODE` (или из сохранённого) хост может восстановить стол с тем же кодом; незаконченный раунд отменяется, ставки возвращаются (`recoverFromReload`).
- Лимиты: частота сообщений — не более 20 сообщений/сек на гостя (burst 40), размер сообщения ≤ 4 КБ, чат ≤ 200 символов, имя ≤ 20. Нарушение → `error` с `code:'rate-limit'` / `'bad-message'`; при грубом нарушении — закрытие соединения.

## UI: `js/ui/`, `js/main.js`, `js/entry-*.js`

Каждый файл ≤ ~300 строк; большие модули разделены, прежние экспорты сохранены
в фасадах (`features.js`, `modals.js`, `animations.js`, `protocol.js`), поэтому
импорты остальных модулей не менялись.

- `main.js` — точка входа: объект `app`, настройки/звук/горячие клавиши, верхние
  кнопки, `beforeunload`, выход через чек вечера. `index.html` грузит только его.
- `entry-flow.js` / `entry-form.js` — поток входа: сохранённый хост-стол
  («Вернуться за свой стол» + новая таблица), «Открыть стол» (`fresh:true`),
  вход по коду, `?room=CODE` (авто-вход только при сохранённом имени),
  очистка URL, ключи `bj_name_v1`, `bj_host_state_v1`, `bj_host_secrets_v1`.
- `ui/shell.js` — хранилище, тосты, `announce`, копирование, менеджер модалок,
  верхняя панель, экран входа (DOM).
- `ui/game.js` — состояние экрана: снимки/события/приватный вид → отрисовка,
  `initGame`, `hotkeyAction`, таймеры, `applyTheme`. Внутри: `transport.js`
  (колбэки транспорта), `reactions.js` (реакции), `session-state.js` (сброс app),
  `trainer-panel.js` (панель тренажёра).
- `ui/table.js` — отрисовка стола: дилер, места 0..5, оверлеи фаз. Внутри:
  `format.js` (`fmt`, `signed`, `escapeHtml`, `plural`), `cards.js` (SVG-карты и
  рубашки), `chips.js` (жетоны), `seat.js` (место и рука), `phase-overlay.js`.
- `ui/controls.js` — панель действий. Внутри: `controls-defs.js` (номиналы,
  определения кнопок), `controls-bet.js` (ряд ставок), `controls-render.js`
  (отрисовка по фазам), `hotkeys.js` (Space → repeat, h/s/d/p/r в ходах).
- `ui/chat.js` — чат-шторка, быстрые фразы, история ≤50, лимит 5 сообщений/5 с.
  SVG-реакции — в `reaction-art.js`.
- `ui/animations.js` — фасад над `anim-core.js` (реестр, `finishAll`,
  `prefersReducedMotion`), `anim-cards.js` (полёт карт), `anim-chips.js`
  (фишки), `anim-reactions.js` (реакции), `anim-events.js` (воспроизведение
  событий). Анимации не блокируют управление; новый снимок доигрывает их мгновенно.
- `ui/sound.js` — Web Audio синтез; `unlock()` по первому жесту.
- `ui/events.js` — события → звук/реплики/тосты/достижения/анимации.
- `ui/features.js` — фасад над `dealer-quips.js` (реплики), `rewards.js`
  (рубашки/наборы фишек/достижения), `achievements.js` (серии), `trainer.js`
  (базовая стратегия + Hi-Lo).
- `ui/modals.js` — фасад над `modal-rules.js`, `modal-settings.js`,
  `modal-earnings.js` (жетоны, печать шуза, чек вечера).
- `ui/receipt.js` — длинный кассовый чек (canvas → PNG).

Данные для UI:
- `onSnapshot(snapshot, meta:{seq, mode})`
- `onEvents(events)`
- `onPrivate(view)`
- `onStatus(status, info)`

## Константы достижений (id)
`two_sevens`, `double_11_hit`, `bust_20`, `blackjack`, `five_card`, `split_win`, `comeback`, `insurance_win`, `perfect_pairs`, `21plus3_big`, `streak3`, `big_win` — см. `features.js`.

## Тесты (`tests/`)
- `engine.test.js` — карты, рука, шуз, выплаты, сайдбеты, сплиты, страховка, сдача, конечный автомат.
- `simulation.test.js` — 10 000 случайных раундов, сохранение суммы фишек.
- `protocol.test.js` — санитайзеры, rate limiter, валидация действий, маскирование снимка (нет утечки закрытой карты/шуза).
- `net.test.js` — хост и клиент на моках PeerJS: код стола, hello/token, welcome,
  снимки/события/приватный вид, чат, статусы, переподключение, таймауты.
- `helpers.js` — общие моки (fake RNG, моки PeerJS/соединений).

Команда: `node --test tests/` → 75 pass / 0 fail.
