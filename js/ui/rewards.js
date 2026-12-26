// Жетоны-достижения и награды: рубашки карт и наборы фишек, открываемые жетонами.

export const CARD_BACKS = [
  { id: 'classic', name: 'Классика', unlock: null },
  { id: 'emerald', name: 'Изумруд', unlock: 'five_card' },
  { id: 'midnight', name: 'Полночь', unlock: 'streak3' },
  { id: 'ivory', name: 'Слоновая кость', unlock: 'split_win' },
  { id: 'charcoal', name: 'Уголь', unlock: 'comeback' },
];

export const CHIPSETS = [
  { id: 'classic', name: 'Клубный', unlock: null },
  { id: 'jade', name: 'Нефрит', unlock: 'blackjack' },
  { id: 'ivory', name: 'Слоновая кость', unlock: 'insurance_win' },
  { id: 'noir', name: 'Нуар', unlock: 'big_win' },
];

export const ACHIEVEMENTS = [
  { id: 'blackjack', glyph: 'BJ', name: 'Натурал', desc: 'Блэкджек с первых двух карт.', reward: 'Набор фишек «Нефрит»' },
  { id: 'two_sevens', glyph: '77', name: 'Две семёрки и третья', desc: 'Взять третью карту к паре семёрок.' },
  { id: 'double_11_hit', glyph: '×2', name: 'Удвоил на 11 и взял', desc: 'Удвоиться на 11 и выиграть раздачу.' },
  { id: 'bust_20', glyph: '20', name: 'Перебор с 20', desc: 'Взять карту на 20 и перебрать.' },
  { id: 'five_card', glyph: '5', name: 'Пять карт', desc: 'Пять карт в руке — и победа.', reward: 'Рубашка «Изумруд»' },
  { id: 'split_win', glyph: '1+1', name: 'Своя пара', desc: 'Выиграть рукой после сплита.', reward: 'Рубашка «Слоновая кость»' },
  { id: 'comeback', glyph: '↺', name: 'Отбиться', desc: 'Просесть на 1\u202F500 фишек и вернуться к исходному банку.', reward: 'Рубашка «Уголь»' },
  { id: 'insurance_win', glyph: '2:1', name: 'Не зря страховался', desc: 'Выиграть на страховке против блэкджека дилера.', reward: 'Набор фишек «Слоновая кость»' },
  { id: 'perfect_pairs', glyph: 'PP', name: 'Идеальная пара', desc: 'Получить выплату за Perfect Pairs.' },
  { id: '21plus3_big', glyph: '21', name: '21+3 по-крупному', desc: '21+3 с выплатой от 30:1 (тройка, стрит-флеш или трипс в масть).' },
  { id: 'streak3', glyph: '3', name: 'Три подряд', desc: 'Выиграть три раздачи подряд.', reward: 'Рубашка «Полночь»' },
  { id: 'big_win', glyph: '500', name: 'Крупный куш', desc: 'Выиграть за раздачу 500 фишек и больше.', reward: 'Набор фишек «Нуар»' },
];

export const ACHIEVEMENT_BY_ID = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a]));

/** Какие награды открыты при данном наборе жетонов. */
export function unlockedRewards(achievements) {
  const have = (id) => !!(achievements && achievements[id]);
  const backs = new Set(CARD_BACKS.filter((b) => !b.unlock || have(b.unlock)).map((b) => b.id));
  const chipsets = new Set(CHIPSETS.filter((c) => !c.unlock || have(c.unlock)).map((c) => c.id));
  return { backs, chipsets };
}
