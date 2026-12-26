// Чек вечера: текстовая раскладка, DOM-рендер и сохранение картинкой через canvas.

const PAPER = '#FBF8F0';
const INK = '#1E1613';
const INK_SOFT = '#57463D';

/** Строки чека из данных сессии. Возвращает массив элементов раскладки. */
export function buildReceiptLines(data) {
  const money = (n) => {
    const v = Math.trunc(Number(n) || 0);
    const s = String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202F');
    if (v > 0) return '+' + s;
    if (v < 0) return '−' + s;
    return '0';
  };
  const plain = (n) => String(Math.trunc(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202F');
  const lines = [];
  lines.push({ type: 'center', big: true, text: 'БЛЭКДЖЕК-КЛУБ' });
  lines.push({ type: 'center', text: 'Чек вечера' });
  lines.push({ type: 'center', small: true, text: data.subtitle || '' });
  lines.push({ type: 'rule' });
  lines.push({ type: 'line', left: 'Раундов сыграно', right: plain(data.rounds || 0) });
  if (data.best) lines.push({ type: 'line', left: `Лучший момент · раунд №${data.best.no}`, right: money(data.best.profit), plus: data.best.profit > 0 });
  if (data.worst) lines.push({ type: 'line', left: `Худший момент · раунд №${data.worst.no}`, right: money(data.worst.profit), minus: data.worst.profit < 0 });
  lines.push({ type: 'line', left: 'Чистый итог', right: money(data.net || 0), plus: data.net > 0, minus: data.net < 0 });
  lines.push({ type: 'rule' });
  lines.push({ type: 'line', left: 'В банке', right: plain(data.bankroll || 0) });
  lines.push({ type: 'line', left: 'Долг заведению', right: plain(data.debt || 0), minus: data.debt > 0 });
  lines.push({ type: 'rule' });
  lines.push({ type: 'center', text: `Жетоны: ${data.tokensUnlocked.length} из ${data.tokensTotal}` });
  if (data.tokensUnlocked.length) {
    // по два названия в строке, чтобы чек не вытянулся
    const names = data.tokensUnlocked.map((t) => t.name);
    for (let i = 0; i < names.length; i += 2) {
      lines.push({ type: 'center', small: true, text: names.slice(i, i + 2).join(' · ') });
    }
  } else {
    lines.push({ type: 'center', small: true, text: 'Пока ни одного. Всё впереди.' });
  }
  lines.push({ type: 'rule', dashed: true });
  lines.push({ type: 'center', small: true, text: 'Фишки и ставки здесь только игровые.' });
  lines.push({ type: 'center', small: true, text: 'Спасибо за вечер за столом!' });
  return lines;
}

/** Рисует чек в DOM-элемент .receipt-paper (только textContent). */
export function renderReceiptPaper(paperEl, lines) {
  paperEl.textContent = '';
  for (const ln of lines) {
    if (ln.type === 'rule') {
      const d = document.createElement('div');
      d.className = 'r-rule';
      if (ln.dashed) d.style.borderTopStyle = 'dashed';
      paperEl.appendChild(d);
    } else if (ln.type === 'line') {
      const d = document.createElement('div');
      d.className = 'r-line';
      const l = document.createElement('span');
      l.textContent = ln.left;
      const r = document.createElement('span');
      r.textContent = ln.right;
      if (ln.plus) r.className = 'r-plus';
      if (ln.minus) r.style.color = '#8E241C';
      d.append(l, r);
      paperEl.appendChild(d);
    } else {
      const d = document.createElement('div');
      d.className = ln.big ? 'r-center r-big' : (ln.small ? 'r-center' : 'r-center');
      if (ln.small) d.style.opacity = '0.8';
      d.textContent = ln.text;
      paperEl.appendChild(d);
    }
  }
}

/** Рисует чек на canvas и возвращает canvas. */
export function drawReceiptCanvas(lines, width = 660) {
  const scale = 2;
  const padX = 46;
  const padY = 44;
  const rowH = 30;
  const bigH = 46;
  const rules = new Set(lines.map((l, i) => (l.type === 'rule' ? i : -1)));
  const totalRows = lines.reduce((s, l, i) => s + (l.type === 'rule' ? 22 : (l.big || rules.has(i) ? bigH : rowH)), 0);
  const height = padY * 2 + totalRows + 16;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  // бумага с зубчатым нижним краем
  ctx.fillStyle = PAPER;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(width, 0);
  ctx.lineTo(width, height - 12);
  const teeth = 28;
  const step = width / teeth;
  for (let i = 0; i < teeth; i++) {
    const x0 = width - i * step;
    ctx.lineTo(x0 - step / 2, height);
    ctx.lineTo(x0 - step, height - 12);
  }
  ctx.closePath();
  ctx.fill();

  // легкая тень слева и справа
  ctx.strokeStyle = 'rgba(30,22,19,0.12)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(1, 0); ctx.lineTo(1, height - 12); ctx.moveTo(width - 1, 0); ctx.lineTo(width - 1, height - 12); ctx.stroke();

  let y = padY;
  const mono = "'Cascadia Mono', Consolas, 'Golos Text', monospace";
  const serif = "'Prata', Georgia, 'Times New Roman', serif";
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (ln.type === 'rule') {
      y += 11;
      ctx.strokeStyle = 'rgba(30,22,19,0.5)';
      ctx.lineWidth = 1;
      ctx.setLineDash(ln.dashed ? [4, 4] : []);
      ctx.beginPath(); ctx.moveTo(padX, y); ctx.lineTo(width - padX, y); ctx.stroke();
      ctx.setLineDash([]);
      y += 11;
    } else if (ln.type === 'line') {
      y += rowH;
      ctx.font = `500 19px ${mono}`;
      ctx.fillStyle = INK;
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.fillText(ln.left, padX, y - 7);
      ctx.textAlign = 'right';
      ctx.fillStyle = ln.minus ? '#8E241C' : INK;
      ctx.font = `${ln.plus ? '700' : '600'} 19px ${mono}`;
      ctx.fillText(ln.right, width - padX, y - 7);
      ctx.textAlign = 'left';
    } else if (ln.big) {
      ctx.font = `700 31px ${serif}`;
      ctx.fillStyle = INK;
      ctx.textAlign = 'center';
      ctx.fillText(ln.text, width / 2, y + 31);
      y += bigH;
      ctx.textAlign = 'left';
    } else {
      y += rowH;
      ctx.font = ln.small ? `400 15px ${mono}` : `600 19px ${mono}`;
      ctx.fillStyle = ln.small ? INK_SOFT : INK;
      ctx.textAlign = 'center';
      ctx.fillText(ln.text, width / 2, y - 8);
      ctx.textAlign = 'left';
    }
  }
  return canvas;
}

/** Сохранить чек картинкой PNG. Возвращает имя файла или null при неудаче. */
export async function downloadReceipt(lines, filename = 'blackjack-check.png') {
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch { /* не критично */ }
  const canvas = drawReceiptCanvas(lines);
  const blob = await new Promise((resolve) => {
    if (canvas.toBlob) canvas.toBlob((b) => resolve(b), 'image/png');
    else resolve(null);
  });
  const url = blob ? URL.createObjectURL(blob) : canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (blob) setTimeout(() => URL.revokeObjectURL(url), 4000);
  return filename;
}
