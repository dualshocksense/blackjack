// Реплики дилера: короткие уместные фразы по событиям без повтора подряд,
// изредка — короткая шутка.

const QUIPS = {
  player_blackjack: [
    'Блэкджек. Ставка платит три к двум.',
    'Двадцать одно с раздачи — красиво.',
    'Блэкджек. Фишки ваши.',
  ],
  dealer_blackjack: [
    'У дилера блэкджек.',
    'Блэкджек у дилера. Бывает.',
    'Двадцать одно у дилера.',
  ],
  insurance: [
    'Туз наверху. Если хотите — страховка.',
    'Туз. Страховка — половина ставки.',
  ],
  bust: [
    'Перебор.',
    'Много. Перебор.',
    'Увы, перебор.',
  ],
  dealer_bust: [
    'У дилера перебор.',
    'Дилер перебрал — ставки ваши.',
    'Перебор у дилера.',
  ],
  player_win: [
    'Ставки сыграли.',
    'Ваша взяла.',
    'Хорошая рука.',
  ],
  player_wins_bj: [
    'Блэкджек в игре — платит три к двум.',
    'Двадцать одно, и это блэкджек.',
  ],
  dealer_win: [
    'Дилер забирает.',
    'Ставки — заведению.',
    'В этот раз дилер старше.',
  ],
};

const JOKES = [
  'Карты — как погода: обещают, но не всегда.',
  'В этом клубе не принято считать карты. Но никто и не запрещает.',
  'Совет дня: играйте на фишки, а не на квартиру. Здесь другие и не принимаются.',
  'Говорят, новичкам везёт. Проверим на следующей раздаче.',
  'Терпение — тоже часть стратегии. Особенно на шестнадцати.',
  'Дилер не злится. Дилер просто тянет карту.',
];

const lastQuip = new Map();

/** Реплика по ключу события без повтора подряд; изредка — короткая шутка. */
export function pickQuip(key, rng = Math.random) {
  const list = QUIPS[key];
  if (!list || !list.length) return '';
  const rare = rng() < 0.07 && !lastQuip.get('__joke');
  if (rare) {
    const prev = lastQuip.get('__jokeText');
    const pool = JOKES.filter((j) => j !== prev);
    const joke = pool[Math.floor(rng() * pool.length)];
    lastQuip.set('__joke', true);
    lastQuip.set('__jokeText', joke);
    return joke;
  }
  lastQuip.set('__joke', false);
  const prev = lastQuip.get(key);
  const pool = list.length > 1 ? list.filter((q) => q !== prev) : list;
  const text = pool[Math.floor(rng() * pool.length)];
  lastQuip.set(key, text);
  return text;
}
