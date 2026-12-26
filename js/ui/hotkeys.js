// Горячие клавиши: преобразование нажатия в действие движка (вынесено из controls.js).

/** Горячая клавиша → действие движка (или null). */
export function hotkeyAction(app, key) {
  if (!app.snapshot || app.busy) return null;
  const snap = app.snapshot;
  const legal = (app.privateView && app.privateView.legal) || [];
  const has = (x) => legal.includes(x);
  const k = key.length === 1 ? key.toLowerCase() : key;
  if (snap.phase === 'betting') {
    if (k === ' ' || k === 'Spacebar' || k === 'space') return has('bet.repeat') ? { type: 'bet', op: 'repeat' } : null;
    return null;
  }
  if (snap.phase === 'turns') {
    if (k === 'h' && has('hit')) return { type: 'hit' };
    if (k === 's' && has('stand')) return { type: 'stand' };
    if (k === 'd' && has('double')) return { type: 'double' };
    if (k === 'p' && has('split')) return { type: 'split' };
    if (k === 'r' && has('surrender')) return { type: 'surrender' };
  }
  return null;
}