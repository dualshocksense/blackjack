// Форма входа и её помощники: имя, код стола, сохранённое состояние хоста,
// обновление кнопки «Открыть стол» и очистка сообщений входа.

import { byId, storageGet, storageSet, setEntryBusy, setEntryError } from './ui/shell.js';
import { sanitizeName, normalizeCode } from './net/protocol.js';
import { CODE_LENGTH } from './net/config.js';

export const NAME_KEY = 'bj_name_v1';
export const HOST_STATE_KEY = 'bj_host_state_v1';
export const HOST_SECRETS_KEY = 'bj_host_secrets_v1';
export const CODE_RE = new RegExp(`^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{${CODE_LENGTH}}$`);
export const HOST_LEAVE_ERR = 'Стол закрыт. Вы вышли к входу.';

export function hasSavedHostState() {
  const raw = storageGet(HOST_STATE_KEY);
  if (!raw) return false;
  try {
    const s = JSON.parse(raw);
    return !!(s && typeof s === 'object' && typeof s.phase === 'string' && s.players);
  } catch { return false; }
}

export function readName() {
  const raw = (byId('entry-name')?.value || '').trim();
  if (!raw) return { ok: false, error: 'Введите имя за столом.' };
  const name = sanitizeName(raw);
  storageSet(NAME_KEY, name);
  return { ok: true, name };
}

export function readCode() {
  const code = normalizeCode(byId('entry-code')?.value || '');
  if (!CODE_RE.test(code)) return { ok: false, error: 'Код стола — шесть букв и цифр из приглашения.' };
  return { ok: true, code };
}

export function refreshEntryMode() {
  const open = byId('btn-open');
  const fresh = byId('btn-new-table');
  if (!open) return;
  const saved = hasSavedHostState();
  const label = saved ? 'Вернуться за свой стол' : 'Открыть стол';
  open.dataset.label = label;
  open.textContent = label;
  open.title = saved ? 'Стол сохранился в этом браузере: гости смогут вернуться к вам в течение минуты.' : '';
  if (fresh) fresh.hidden = !saved;
}

export function syncUrl() {
  try { history.replaceState(null, '', location.pathname); } catch { /* file:// и старые браузеры */ }
}

export function clearEntryUi(info = '') {
  setEntryBusy(false);
  if (info) setEntryError(info, 'info');
  else setEntryError('');
}
