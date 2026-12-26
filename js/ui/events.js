// Реакция на события движка: звук, реплики дилера, тосты, жетоны и запуск анимаций.
// Вызывается после того, как снимок уже отрисован (цели анимаций существуют в DOM).

import { pickQuip, recordResult, ACHIEVEMENT_BY_ID } from './features.js';
import { saveProfile } from './shell.js';

const STAGGER_MS = 180;

const TIMEOUT_TEXT = {
  stand: 'Время вышло — дилер остановил вашу руку.',
  insurance: 'Время вышло — страховка не выбрана.',
  reveal: 'Пять секунд прошло — карта открыта автоматически.',
};

export function processEvents(events, app, els, api) {
  if (!Array.isArray(events) || !events.length) return;
  const me = app.myId;
  const snap = app.snapshot;
  const playerName = (id) => {
    const p = snap && snap.players.find((x) => x.id === id);
    return p ? p.name : 'Игрок';
  };
  const timers = api.timers('events');
  let soundDelay = 0;
  let sayDelay = 0;

  for (const ev of events) {
    switch (ev.type) {
      case 'dealt':
      case 'reveal': {
        api.later(timers, () => api.sound('card'), soundDelay);
        soundDelay += ev.type === 'reveal' ? 520 : STAGGER_MS;
        break;
      }
      case 'shuffle': {
        api.sound('shuffle');
        api.say('Новая колода. Тасуем…');
        break;
      }
      case 'say': {
        const text = pickQuip(ev.key);
        if (text) api.say(text, sayDelay);
        sayDelay += 1600;
        break;
      }
      case 'turn': {
        if (ev.id === me) {
          api.later(timers, () => {
            api.sound('turn');
            api.vibrate(60);
            const multi = snap && snap.round && snap.round.players[me] && snap.round.players[me].hands.length > 1;
            api.announce(multi ? `Ваш ход, рука ${Number(ev.hand) + 1}.` : 'Ваш ход.');
          }, soundDelay);
        }
        break;
      }
      case 'timeout': {
        if (ev.playerId === me) {
          api.toast(TIMEOUT_TEXT[ev.what] || 'Время вышло.', 'info', 3800);
          api.sound('timeout');
        }
        break;
      }
      case 'loan': {
        if (ev.playerId === me) {
          api.sound('chip');
          api.toast(`Заём ${api.fmt(ev.amount)} фишек. Долг заведению растёт — погасите его, когда сможете.`, 'info', 4200);
        }
        break;
      }
      case 'repay': {
        if (ev.playerId === me) {
          api.sound('chip');
          api.toast(`Долг погашен на ${api.fmt(ev.amount)} фишек.`, 'success', 3200);
        }
        break;
      }
      case 'bet': {
        if (ev.op === 'add' || ev.op === 'side' || ev.op === 'behind' || ev.op === 'repeat' || ev.op === 'double') api.sound('chip');
        else if (ev.op === 'undo' || ev.op === 'clear') api.sound('chip');
        break;
      }
      case 'insurance':
      case 'evenMoney': {
        if (ev.playerId === me) {
          api.sound('chip');
          if (ev.type === 'evenMoney') api.toast(`Равные деньги: ${api.fmt(ev.amount)} фишек за блэкджек.`, 'success', 3600);
        }
        break;
      }
      case 'connection': {
        if (ev.id !== me) {
          api.toast(`${playerName(ev.id)} ${ev.connected ? 'вернулся за стол' : 'потерял связь'}.`, ev.connected ? 'info' : 'error', 3000);
        }
        break;
      }
      case 'recovered': {
        api.toast('Стол восстановлен после перезагрузки. Незавершённая раздача отменена, ставки возвращены.', 'info', 5200);
        break;
      }
      case 'behindResult': {
        if (ev.fromId === me) {
          const sign = ev.profit > 0 ? `+${api.fmt(ev.profit)}` : ev.profit < 0 ? `−${api.fmt(-ev.profit)}` : '0';
          api.toast(`Ставка за спиной (${playerName(ev.targetId)}): ${sign} фишек.`, ev.profit > 0 ? 'success' : 'info', 3600);
        }
        break;
      }
      case 'result': {
        if (ev.playerId === me) {
          const total = Number(ev.totalProfit) || 0;
          if (total > 0) api.sound('win');
          else if (total < 0) api.sound('lose');
          else api.sound('push');
          const fresh = recordResult(app, ev);
          if (fresh.length) {
            saveProfile(app.profile);
            for (const id of fresh) {
              const a = ACHIEVEMENT_BY_ID[id];
              if (!a) continue;
              const reward = a.reward ? ` Награда: ${a.reward}.` : '';
              api.toast(`Жетон «${a.name}». ${a.desc}${reward}`, 'success', 6200);
            }
            api.announce(`Новые жетоны: ${fresh.map((id) => ACHIEVEMENT_BY_ID[id] && ACHIEVEMENT_BY_ID[id].name).filter(Boolean).join(', ')}.`);
            if (typeof api.onRewards === 'function') api.onRewards(fresh);
          }
          if (typeof api.onResult === 'function') api.onResult(ev);
        }
        break;
      }
      default:
        break;
    }
  }

  api.anim.playEvents(events, app, els);
}
