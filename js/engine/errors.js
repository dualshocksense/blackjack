// Ошибка движка с машиночитаемым кодом.
export class GameError extends Error {
  constructor(message, code = 'E_RULE') {
    super(message);
    this.name = 'GameError';
    this.code = code;
  }
}

export const fail = (msg, code) => { throw new GameError(msg, code); };