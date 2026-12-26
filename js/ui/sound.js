// Звук: всё синтезируется через Web Audio, никаких файлов.
// Контекст создаётся только после первого жеста пользователя (unlock).

let ctx = null;
let master = null;
let enabled = true;
let volume = 0.7;
let noiseBuffer = null;

function ensureCtx() {
  if (ctx) return ctx;
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return null;
  try {
    ctx = new AC();
  } catch { return null; }
  master = ctx.createGain();
  master.gain.value = enabled ? volume : 0;
  master.connect(ctx.destination);
  // буфер белого шума для карт и фишек
  const len = Math.floor(ctx.sampleRate * 0.6);
  noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return ctx;
}

export function unlock() {
  const c = ensureCtx();
  if (c && c.state === 'suspended') c.resume().catch(() => {});
}

export function setEnabled(on) {
  enabled = !!on;
  if (master && ctx) master.gain.setTargetAtTime(enabled ? volume : 0, ctx.currentTime, 0.02);
}

export function setVolume(v) {
  volume = Math.max(0, Math.min(1, Number(v) || 0));
  if (master && ctx) master.gain.setTargetAtTime(enabled ? volume : 0, ctx.currentTime, 0.02);
}

function now() { return ctx.currentTime; }

function envelope(gainNode, t0, attack, decay, peak = 1) {
  const g = gainNode.gain;
  g.cancelScheduledValues(t0);
  g.setValueAtTime(0.0001, t0);
  g.linearRampToValueAtTime(peak, t0 + attack);
  g.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
}

function tone(freq, t0, dur, { type = 'triangle', peak = 0.18, glideTo = null } = {}) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, t0 + dur);
  envelope(g, t0, 0.008, dur, peak);
  osc.connect(g).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noise(t0, dur, { freq = 1800, q = 0.9, peak = 0.2, type = 'bandpass', sweepTo = null } = {}) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(freq, t0);
  filter.Q.value = q;
  if (sweepTo) filter.frequency.exponentialRampToValueAtTime(sweepTo, t0 + dur);
  const g = ctx.createGain();
  envelope(g, t0, 0.012, dur, peak);
  src.connect(filter).connect(g).connect(master);
  src.start(t0);
  src.stop(t0 + dur + 0.05);
}

const SOUNDS = {
  click() { tone(1200, now(), 0.03, { type: 'square', peak: 0.035 }); },
  card() {
    const t = now();
    noise(t, 0.09, { freq: 2400, q: 0.7, peak: 0.16, sweepTo: 1200 });
  },
  chip() {
    const t = now();
    noise(t, 0.035, { freq: 3800, q: 1.4, peak: 0.2, type: 'bandpass' });
    tone(1750, t, 0.045, { type: 'triangle', peak: 0.07 });
    tone(880, t + 0.012, 0.05, { type: 'sine', peak: 0.06 });
  },
  turn() {
    const t = now();
    tone(659, t, 0.14, { type: 'sine', peak: 0.13 });
    tone(880, t + 0.11, 0.2, { type: 'sine', peak: 0.13 });
  },
  shuffle() {
    const t = now();
    for (let i = 0; i < 5; i++) noise(t + i * 0.07, 0.12, { freq: 1800 + i * 260, q: 0.8, peak: 0.12, sweepTo: 900 + i * 120 });
  },
  win() {
    const t = now();
    [523.25, 659.25, 783.99].forEach((f, i) => tone(f, t + i * 0.085, 0.3, { type: 'triangle', peak: 0.15 }));
  },
  blackjack() {
    const t = now();
    [392, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, t + i * 0.08, 0.34, { type: 'triangle', peak: 0.16 }));
    noise(t, 0.3, { freq: 5200, q: 0.6, peak: 0.05, type: 'highpass' });
  },
  lose() {
    const t = now();
    tone(220, t, 0.28, { type: 'sine', peak: 0.14, glideTo: 110 });
  },
  push() {
    const t = now();
    tone(440, t, 0.14, { type: 'sine', peak: 0.1 });
    tone(440, t + 0.14, 0.16, { type: 'sine', peak: 0.08 });
  },
  react() {
    const t = now();
    tone(740, t, 0.1, { type: 'sine', peak: 0.1 });
    tone(988, t + 0.07, 0.14, { type: 'sine', peak: 0.1 });
  },
  timeout() {
    const t = now();
    tone(300, t, 0.12, { type: 'square', peak: 0.05 });
    tone(240, t + 0.13, 0.16, { type: 'square', peak: 0.05 });
  },
};

/** Проиграть синтезированный звук по имени. Безопасно вызывать до unlock(). */
export function play(name) {
  if (!enabled) return;
  const c = ensureCtx();
  if (!c || c.state !== 'running') return;
  const fn = SOUNDS[name];
  if (!fn) return;
  try { fn(); } catch { /* звук не критичен */ }
}
