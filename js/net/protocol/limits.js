// Лимитеры частоты сообщений: токен-бакет и скользящее окно.

/**
 * Токен-бакет: не более refillPerSec сообщений в секунду, burst — запас.
 * Время передаётся явно (allow(now)) или берётся из Date.now().
 */
export class RateLimiter {
  constructor({ capacity = 40, refillPerSec = 20, now } = {}) {
    this.capacity = Math.max(1, Number(capacity) || 1);
    this.refillPerSec = Math.max(0, Number(refillPerSec) || 0);
    this.tokens = this.capacity;
    this.last = null;
    this._now = typeof now === 'function' ? now : () => Date.now();
  }

  /** @returns {boolean} можно ли пропустить сообщение в момент now (мс). */
  allow(now = this._now()) {
    const t = Number.isFinite(now) ? now : this._now();
    if (this.last === null) this.last = t;
    const dt = t > this.last ? t - this.last : 0;
    if (dt > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + (dt / 1000) * this.refillPerSec);
      this.last = t;
    }
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return true;
    }
    return false;
  }

  reset() {
    this.tokens = this.capacity;
    this.last = null;
  }
}

/** Скользящее окно: не более limit событий за windowMs. */
export class SlidingWindowLimiter {
  constructor({ limit = 5, windowMs = 5000, now } = {}) {
    this.limit = Math.max(1, Number(limit) || 1);
    this.windowMs = Math.max(0, Number(windowMs) || 0);
    this.events = [];
    this._now = typeof now === 'function' ? now : () => Date.now();
  }

  allow(now = this._now()) {
    const t = Number.isFinite(now) ? now : this._now();
    const cutoff = t - this.windowMs;
    while (this.events.length && this.events[0] <= cutoff) this.events.shift();
    if (this.events.length >= this.limit) return false;
    this.events.push(t);
    return true;
  }

  reset() {
    this.events = [];
  }
}

/** Лимит чата: 5 сообщений / реакций за 5 секунд. */
export class ChatRateLimiter extends SlidingWindowLimiter {
  constructor({ limit = 5, windowMs = 5000, now } = {}) {
    super({ limit, windowMs, now });
  }
}