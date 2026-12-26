// Помощники PeerJS: человекочитаемый текст ошибки и однократное открытие пира.
// PeerJS берётся лениво из globalThis.Peer, поэтому конструктор передаётся аргументом.

/** Открыть peer один раз: resolve {ok:true, peer} либо {ok:false, type, error}. */
export function openPeerOnce(PeerCtor, peerId, options) {
  return new Promise((resolve) => {
    let peer;
    let done = false;
    try {
      peer = new PeerCtor(peerId, options);
    } catch (err) {
      resolve({ ok: false, type: 'constructor', error: err });
      return;
    }
    const finish = (res) => {
      if (done) return;
      done = true;
      if (!res.ok) {
        try { peer.removeAllListeners?.(); } catch { /* ignore */ }
        try { peer.destroy(); } catch { /* ignore */ }
      }
      resolve(res);
    };
    peer.on('open', () => finish({ ok: true, peer }));
    peer.on('error', (err) => finish({ ok: false, type: (err && err.type) || 'error', error: err }));
  });
}

export function peerErrorMessage(type) {
  switch (type) {
    case 'network':
    case 'socket-error':
    case 'socket-closed':
    case 'server-error':
      return 'Не удалось связаться с сервером PeerJS. Проверьте интернет и попробуйте ещё раз.';
    case 'webrtc':
    case 'ice-servers':
      return 'Не удалось установить соединение с игроком. P2P-соединение может блокироваться сетью.';
    case 'browser-incompatible':
      return 'Этот браузер не поддерживает WebRTC. Откройте игру в современном браузере.';
    default:
      return 'Сетевая ошибка. Попробуйте ещё раз.';
  }
}