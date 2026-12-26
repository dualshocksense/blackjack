// Полёт реакции по столу: от места отправителя к адресату по дуге, затем «поп» у места.

import * as anim from './animations.js';
import * as sound from './sound.js';
import { REACTION_SVGS, REACTION_LABELS } from './reaction-art.js';

function reactionAnchor(seatEl) {
  if (!seatEl) return null;
  const head = seatEl.querySelector('.seat-head') || seatEl;
  const r = head.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/**
 * @param {HTMLElement} layer слой реакций над столом (#reaction-layer)
 * @param {object} entry запись чата с reaction
 */
export function playReaction(layer, entry) {
  if (!entry || !entry.reaction) return;
  if (!layer) return;
  const fromSeat = document.querySelector(`.seat[data-player-id="${CSS.escape(entry.from)}"]`);
  const toSeat = entry.to ? document.querySelector(`.seat[data-player-id="${CSS.escape(entry.to)}"]`) : fromSeat;
  const target = toSeat || fromSeat;
  if (!target) return;
  const layerRect = layer.getBoundingClientRect();
  let from = reactionAnchor(fromSeat);
  if (!from) from = { x: layerRect.left + layerRect.width / 2, y: layerRect.top + 46 };
  const to = reactionAnchor(target) || from;
  const svg = REACTION_SVGS[entry.reaction] || REACTION_SVGS.aha;
  const label = REACTION_LABELS[entry.reaction] || 'Реакция';
  anim.flyReaction(layer, from, to, svg, {
    duration: 640,
    onArrive: () => {
      if (!target.isConnected && target !== toSeat) return;
      anim.showReactionPop(target, svg, label, 2600);
    },
  });
  sound.play('react');
}
