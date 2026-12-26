// Описания кнопок панели управления: подписи, действия, номиналы фишек.
// Вынесено из controls.js; импортеры продолжают брать всё из controls.js.

export const CHIP_DENOMS = [10, 50, 100, 500, 1000];

export function kbd(key) {
  return `<span class="ctrl-kbd"><kbd>${key}</kbd></span>`;
}

// def: { id, cls, act, title? }
export const BTN_DEFS = [
  { id: 'ready', cls: 'btn btn--primary', act: 'bet.ready' },
  { id: 'repeat', cls: 'btn', act: 'bet.repeat' },
  { id: 'doubleBet', cls: 'btn', act: 'bet.double' },
  { id: 'undo', cls: 'btn', act: 'bet.undo' },
  { id: 'clear', cls: 'btn', act: 'bet.clear' },
  { id: 'skip', cls: 'btn btn--ghost', act: 'bet.skip' },
  { id: 'hit', cls: 'btn btn--hit', act: 'hit' },
  { id: 'stand', cls: 'btn btn--stand', act: 'stand' },
  { id: 'double', cls: 'btn', act: 'double' },
  { id: 'split', cls: 'btn', act: 'split' },
  { id: 'surrender', cls: 'btn btn--ghost', act: 'surrender' },
  { id: 'reveal', cls: 'btn btn--primary', act: 'reveal' },
  { id: 'insYes', cls: 'btn btn--primary', act: 'insurance:yes' },
  { id: 'insNo', cls: 'btn', act: 'insurance:no' },
  { id: 'loan', cls: 'btn', act: 'loan' },
  { id: 'repay', cls: 'btn btn--ghost', act: 'repay' },
  { id: 'sit', cls: 'btn btn--primary', act: 'sit' },
  { id: 'standUp', cls: 'btn btn--ghost', act: 'standUp' },
  { id: 'continue', cls: 'btn btn--primary', act: 'continue' },
];

export const LABELS = {
  ready: 'Готов',
  repeat: `Повторить${kbd('Пробел')}`,
  doubleBet: 'Удвоить ставку',
  undo: 'Снять последнюю',
  clear: 'Очистить',
  skip: 'Пропустить',
  hit: `Взять${kbd('H')}`,
  stand: `Хватить${kbd('S')}`,
  double: `Удвоить${kbd('D')}`,
  split: `Разделить${kbd('P')}`,
  surrender: `Сдаться${kbd('R')}`,
  reveal: 'Открыть карту',
  insYes: 'Да',
  insNo: 'Нет',
  loan: 'Занять 1\u202F000',
  repay: 'Погасить долг',
  sit: 'Сесть за стол',
  standUp: 'Встать из-за стола',
  continue: 'Продолжить',
};

/** action — что отправить в движок (или функция, возвращающая действие). */
export function makeActions(ui) {
  return {
    ready: () => ({ type: 'bet', op: 'ready' }),
    repeat: () => ({ type: 'bet', op: 'repeat' }),
    doubleBet: () => ({ type: 'bet', op: 'double' }),
    undo: () => ({ type: 'bet', op: 'undo' }),
    clear: () => ({ type: 'bet', op: 'clear' }),
    skip: () => ({ type: 'bet', op: 'skip' }),
    hit: () => ({ type: 'hit' }),
    stand: () => ({ type: 'stand' }),
    double: () => ({ type: 'double' }),
    split: () => ({ type: 'split' }),
    surrender: () => ({ type: 'surrender' }),
    reveal: () => ({ type: 'reveal' }),
    insYes: () => ({ type: 'insurance', take: true }),
    insNo: () => ({ type: 'insurance', take: false }),
    loan: () => ({ type: 'loan' }),
    repay: () => ({ type: 'repay' }),
    sit: () => ({ type: 'sit', seat: ui.freeSeat }),
    standUp: () => ({ type: 'standUp' }),
    continue: () => ({ type: 'continue' }),
  };
}