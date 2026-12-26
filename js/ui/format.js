// Форматирование денег и экранирование HTML (вынесено из table.js).

export function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function fmt(n) {
  const v = Math.trunc(Number(n) || 0);
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202F');
}

export function signed(n) {
  const v = Math.trunc(Number(n) || 0);
  if (v > 0) return '+' + fmt(v);
  if (v < 0) return '−' + fmt(-v);
  return '0';
}

export function moneyHtml(n) {
  const cls = n > 0 ? 'money' : (n < 0 ? 'money money--minus' : 'money');
  return `<span class="${cls} num">${signed(n)}</span>`;
}

export function plural(n, one, few, many) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b === 1) return one;
  if (b >= 2 && b <= 4) return few;
  return many;
}