// Сброс полей app при входе за стол и выходе к входу. Только данные, без DOM.

/** Поля при входе за стол (tr — транспорт, уже проверен на наличие). */
export function resetForEnter(app, tr) {
  app.activeTable = true;
  app.sessionId = (app.sessionId || 0) + 1;
  app.myId = tr.playerId || app.myId;
  app.mode = tr.mode || app.mode;
  app.code = tr.code || (app.snapshot && app.snapshot.code) || app.code;
  app.name = tr.name || app.name;
  app.ui.target = 'main';
  app.ui.behindTargetId = null;
  app.unread = 0;
  app.chat = [];
  app.seenChat = new Set();
  app.chatPrimed = false;
  app.busy = false;
  app.count = null;
  app.lastPhase = null;
}

/** Поля при выходе к входу. */
export function resetForLeave(app) {
  app.activeTable = false;
  app.sessionId = (app.sessionId || 0) + 1;
  app.snapshot = null;
  app.privateView = null;
  app.earlyEvents = [];
  app.busy = false;
  app.myId = '';
  app.mode = null;
  app.code = '';
  app.conn = { status: 'idle' };
  app.ui.target = 'main';
  app.ui.behindTargetId = null;
  app.ui.freeSeat = null;
  app.ui.seat = null;
  app.count = null;
  app.session = null;
  app.lastSeq = 0;
  app.chat = [];
  app.seenChat = new Set();
  app.chatPrimed = false;
  app.unread = 0;
}
