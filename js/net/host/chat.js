// Чат и реакции хоста: лимит частоты, записи чата, локальные и гостевые сообщения.

import { sanitizeChat, ChatRateLimiter, MSG } from '../protocol.js';
import { REACTIONS, CHAT_LIMITS } from '../config.js';
import { HOST_ID } from './constants.js';

export function createChatModule(ctx) {
  const { s } = ctx;
  const safeCall = ctx.safeCall;
  let chatCounter = 0;

  function pushChat(entry) {
    s.chat.push(entry);
    if (s.chat.length > CHAT_LIMITS.maxHistory) s.chat = s.chat.slice(s.chat.length - CHAT_LIMITS.maxHistory);
  }

  const hostChatLimiter = new ChatRateLimiter({
    limit: CHAT_LIMITS.messages,
    windowMs: CHAT_LIMITS.windowMs,
  });

  function hostChat(text) {
    if (s.destroyed) return;
    const clean = sanitizeChat(text);
    if (!clean) return;
    if (!hostChatLimiter.allow(Date.now())) {
      safeCall(ctx.onError, { code: 'rate-limit', message: 'Слишком часто. Подождите пару секунд.' });
      return;
    }
    chatCounter++;
    pushChat({ id: 'm' + chatCounter, from: HOST_ID, name: ctx.name, text: clean, ts: Date.now() });
    ctx.broadcastChat();
  }

  function hostReact(reaction, toPlayerId) {
    if (s.destroyed) return;
    if (typeof reaction !== 'string' || !REACTIONS.includes(reaction)) {
      safeCall(ctx.onError, { code: 'bad-message', message: 'Неизвестная реакция' });
      return;
    }
    if (!hostChatLimiter.allow(Date.now())) {
      safeCall(ctx.onError, { code: 'rate-limit', message: 'Слишком часто. Подождите пару секунд.' });
      return;
    }
    const to = (typeof toPlayerId === 'string' && s.state.players[toPlayerId]) ? toPlayerId : null;
    chatCounter++;
    pushChat({ id: 'm' + chatCounter, from: HOST_ID, name: ctx.name, reaction, to, ts: Date.now() });
    ctx.broadcastChat();
  }

  function handleGuestChat(rec, msg) {
    if (!rec.chatLimiter.allow(Date.now())) {
      ctx.trySend(rec, { t: MSG.ERROR, id: msg.id, code: 'rate-limit', message: 'Слишком часто. Подождите пару секунд.' });
      return;
    }
    const p = s.state.players[rec.playerId];
    const fromName = p ? p.name : ctx.name;
    chatCounter++;
    pushChat({ id: 'm' + chatCounter, from: rec.playerId, name: fromName, text: msg.text, ts: Date.now() });
    ctx.broadcastChat();
  }

  function handleGuestReaction(rec, msg) {
    if (!rec.chatLimiter.allow(Date.now())) {
      ctx.trySend(rec, { t: MSG.ERROR, id: msg.id, code: 'rate-limit', message: 'Слишком часто. Подождите пару секунд.' });
      return;
    }
    const p = s.state.players[rec.playerId];
    const fromName = p ? p.name : ctx.name;
    const to = (msg.to && s.state.players[msg.to]) ? msg.to : null;
    chatCounter++;
    pushChat({ id: 'm' + chatCounter, from: rec.playerId, name: fromName, reaction: msg.reaction, to, ts: Date.now() });
    ctx.broadcastChat();
  }

  return { hostChat, hostReact, handleGuestChat, handleGuestReaction };
}