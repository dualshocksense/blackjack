// Конфигурация сети: PeerJS, ICE и лимиты.
// Здесь же место для собственного TURN-сервера.
//
// Как подключить свой TURN (например, coturn или Metered):
//   <script>
//     window.BJ_NET_CONFIG = {
//       iceServers: [
//         { urls: 'stun:stun.l.google.com:19302' },
//         {
//           urls: ['turn:turn.example.com:3478?transport=udp', 'turn:turn.example.com:3478?transport=tcp'],
//           username: 'user',
//           credential: 'password',
//         },
//       ],
//     };
//   </script>
// Этот скрипт должен идти ДО js/main.js. Можно также задать PEERSERVER ниже
// (например, собственный PeerServer, если публичный облачный недоступен).

/** Уникальный префикс Peer ID игры: код комнаты превращается в PEER_PREFIX + code. */
export const PEER_PREFIX = 'bj-club-v1-';

/** Алфавит кода комнаты без похожих символов: без 0/O, 1/I/L. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;

/**
 * Свой PeerServer. null — публичный облачный PeerJS (по умолчанию).
 * Пример: { host: 'peer.example.com', port: 443, path: '/', secure: true }.
 */
export const PEERSERVER = null;

/** Базовые опции PeerJS. */
export const PEERSERVER_OPTIONS = { debug: 0 };

/** STUN по умолчанию. TURN в публичный список не кладём: он требует учётных данных. */
export const DEFAULT_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' },
];

/** Достаёт настройки ICE из window.BJ_NET_CONFIG (место под TURN). */
export function resolveIceServers(override) {
  if (Array.isArray(override) && override.length) return override;
  const cfg = globalThis.BJ_NET_CONFIG;
  if (cfg && Array.isArray(cfg.iceServers) && cfg.iceServers.length) return cfg.iceServers;
  return DEFAULT_ICE_SERVERS;
}

/**
 * Опции для new Peer(id, options).
 * iceServersOverride — массив RTCIceServer; если не задан, берутся
 * BJ_NET_CONFIG.iceServers или STUN по умолчанию.
 */
export function buildPeerOptions(iceServersOverride) {
  return {
    ...PEERSERVER_OPTIONS,
    config: { iceServers: resolveIceServers(iceServersOverride) },
  };
}

/** Добавляет к опциям PeerJS настройки собственного PEERSERVER, если он задан. */
export function withPeerServer(options) {
  if (!PEERSERVER) return options;
  const { host, port, path, secure } = PEERSERVER;
  return { ...options, host, port, path, secure: !!secure };
}

/** Реакции, доступные в чате (белый список). */
export const REACTIONS = ['bravo', 'aha', 'oh', 'clap', 'think', 'luck'];

/** Лимиты чата. */
export const CHAT_LIMITS = {
  maxHistory: 50,
  maxText: 200,
  messages: 5,
  windowMs: 5000,
};

/** Лимиты входящих сообщений на соединение (хост). */
export const RATE_LIMITS = {
  capacity: 40,
  refillPerSec: 20,
  spamMessages: 200,
  spamWindowMs: 10000,
  helloTimeoutMs: 10000,
  reconnectWindowMs: 60000,
  tickMs: 250,
};

/** Константы клиента. */
export const CLIENT_LIMITS = {
  connectTimeoutMs: 12000,
  reconnectAttempts: 8,
  reconnectDelayMs: 2500,
  retryUnavailableAttempts: 2,
  retryDelayMs: 1200,
  attemptTimeoutMs: 8000,
};
