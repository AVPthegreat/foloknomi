// Sound effects, made on the spot with Web Audio (no audio files to load). play('dice') and so on; the names are the keys
// of SOUNDS. Browsers allow sound only after a tap or key press, so the audio starts on the first one.
import { useSyncExternalStore } from 'react';
import { HOP_MS, DICE } from '../../shared/beats.js';

const KEY = 'folonomy:sound';
let prefs = { on: true, vol: 0.7 };
try { prefs = { ...prefs, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* ignore */ }
const subs = new Set();
export function setSound(patch) {
  prefs = { ...prefs, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
  if (master) master.gain.value = prefs.on ? prefs.vol * 2.4 : 0;
  subs.forEach((f) => f());
}
export const useSound = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => prefs);

let ctx = null;
let master = null;
let hiss = null;
function wake() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  if (!ctx) {
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = prefs.on ? prefs.vol * 2.4 : 0;
    const squash = ctx.createDynamicsCompressor(); // several sounds at once stay under the limit
    master.connect(squash).connect(ctx.destination);
    hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = hiss.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
}
if (typeof window !== 'undefined') for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, wake, { capture: true, passive: true });

// One note: frequency (or [from, to]), start (s), length (s), wave, loudness.
function tone(f, at = 0, len = 0.15, type = 'sine', vol = 0.2) {
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  const [a, b] = Array.isArray(f) ? f : [f, f];
  o.type = type;
  o.frequency.setValueAtTime(a, t);
  if (b !== a) o.frequency.exponentialRampToValueAtTime(b, t + len);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + len + 0.02);
}
// A burst of filtered noise: knocks, paper, swishes.
function burst(f, at = 0, len = 0.05, vol = 0.3, q = 1.2, type = 'bandpass') {
  const t = ctx.currentTime + at;
  const s = ctx.createBufferSource();
  const flt = ctx.createBiquadFilter();
  const g = ctx.createGain();
  const [a, b] = Array.isArray(f) ? f : [f, f];
  s.buffer = hiss;
  flt.type = type;
  flt.Q.value = q;
  flt.frequency.setValueAtTime(a, t);
  if (b !== a) flt.frequency.exponentialRampToValueAtTime(b, t + len);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  s.connect(flt).connect(g).connect(master);
  s.start(t, Math.random() * 0.5, len + 0.02);
}
// One die striking the table (or the other die), worked out sample by sample: the hard click of the plastic (a few high,
// unrelated tones that die within about 10 ms), a breath of noise on contact, and the dull knock of the wood under it.
function clack(at, force, { pitch = 1, wood = 1 } = {}) {
  const rate = ctx.sampleRate;
  const n = Math.floor(rate * 0.16);
  const buf = ctx.createBuffer(1, n, rate);
  const d = buf.getChannelData(0);
  const p = pitch * (0.94 + Math.random() * 0.12); // no two strikes land on the same corner
  const parts = [[2350 * p, 0.5, 0.011], [3870 * p, 0.42, 0.008], [6120 * p, 0.25 * force, 0.005], [215, 0.75 * wood, 0.032], [388, 0.35 * wood, 0.02]];
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    let v = (Math.random() * 2 - 1) * 0.55 * Math.exp(-t / 0.0022);
    for (const [f, a, fall] of parts) v += a * Math.sin(2 * Math.PI * f * t) * Math.exp(-t / fall);
    d[i] = v * Math.min(1, t / 0.0003);
  }
  const src = ctx.createBufferSource();
  const g = ctx.createGain();
  src.buffer = buf;
  g.gain.value = force * 0.55;
  src.connect(g).connect(master);
  src.start(ctx.currentTime + at);
}
// The throw: the dice knock together leaving the hand, then one clack for every strike you see, each softer than the last.
function diceSound(still) {
  if (still) { clack(0, 0.7); clack(0.05, 0.5, { pitch: 1.12 }); return; }
  clack(0.01, 0.2, { pitch: 1.25, wood: 0 });
  clack(0.055, 0.14, { pitch: 1.4, wood: 0 });
  DICE.forEach((die, i) => die.hits.forEach((ms, k) => clack(ms / 1000, 0.62 ** k, { pitch: i ? 1.13 : 1 })));
}
const run = (notes, step, len, type, vol) => notes.forEach((f, k) => tone(f, k * step, len, type, vol));
const coin = (at = 0, vol = 0.12) => { tone(1568, at, 0.09, 'square', vol * 0.5); tone(2093, at + 0.07, 0.26, 'square', vol * 0.5); tone(2093, at + 0.07, 0.3, 'sine', vol); };

const SOUNDS = {
  dice: diceSound,
  move: (hops = 1) => { for (let k = 0; k < Math.min(hops, 12); k++) { const t = (k + 0.85) * (HOP_MS / 1000); tone([420 + k * 22, 300 + k * 16], t, 0.07, 'triangle', 0.22); burst(1500, t, 0.02, 0.12); } },
  jump: () => { tone([260, 880], 0, 0.24, 'triangle', 0.2); tone([880, 330], 0.24, 0.2, 'triangle', 0.18); },
  buy: () => { burst(2600, 0, 0.05, 0.4); burst(1700, 0.07, 0.06, 0.4); coin(0.14, 0.16); run([523, 659, 784], 0.08, 0.28, 'triangle', 0.12); },
  won: () => { burst(500, 0, 0.09, 0.7, 2); tone(160, 0, 0.12, 'triangle', 0.35); burst(500, 0.2, 0.09, 0.7, 2); tone(160, 0.2, 0.12, 'triangle', 0.35); coin(0.42, 0.14); },
  auction: () => { burst(500, 0, 0.09, 0.7, 2); tone(170, 0, 0.12, 'triangle', 0.35); run([392, 494], 0.12, 0.2, 'triangle', 0.12); },
  bid: () => { tone(740, 0, 0.07, 'triangle', 0.2); tone(988, 0.06, 0.12, 'triangle', 0.18); },
  nobids: () => run([392, 311], 0.14, 0.2, 'triangle', 0.14),
  sell: () => { burst([3200, 900], 0, 0.14, 0.25); coin(0.1); coin(0.24, 0.08); },
  mortgage: () => { burst(420, 0, 0.09, 0.7, 1.5); tone([240, 120], 0, 0.14, 'triangle', 0.3); coin(0.2, 0.08); },
  unmortgage: () => { burst([700, 2600], 0, 0.15, 0.22); run([440, 660], 0.09, 0.2, 'triangle', 0.14); },
  build: () => { [0, 0.15, 0.3].forEach((t) => { burst(2300, t, 0.035, 0.5, 4); tone(330, t, 0.06, 'square', 0.08); }); tone(784, 0.44, 0.28, 'triangle', 0.16); },
  pay: () => { tone([520, 260], 0, 0.22, 'triangle', 0.2); burst([2400, 800], 0, 0.12, 0.18); },
  cash: () => { coin(0); coin(0.13, 0.09); },
  salary: () => { run([523, 659, 784, 1047], 0.07, 0.22, 'triangle', 0.15); coin(0.3); },
  tax: () => { burst(380, 0, 0.12, 0.8, 1.5); tone([196, 130], 0.02, 0.36, 'sawtooth', 0.1); },
  card: () => { burst([900, 4200], 0, 0.18, 0.3, 0.8); tone(988, 0.2, 0.12, 'sine', 0.14); tone(1319, 0.28, 0.26, 'sine', 0.14); },
  good: () => { run([659, 880], 0.09, 0.22, 'triangle', 0.16); coin(0.2, 0.1); },
  outage: () => { [0, 0.34, 0.68].forEach((t) => { tone([620, 440], t, 0.17, 'square', 0.07); tone([440, 620], t + 0.17, 0.17, 'square', 0.07); }); },
  jail: () => { [0, 0.09].forEach((t) => { burst(1800, t, 0.1, 0.5, 6); tone(110, t, 0.5, 'square', 0.09); tone(277, t, 0.4, 'square', 0.04); }); tone([220, 98], 0.3, 0.6, 'triangle', 0.2); },
  freed: () => { burst(2600, 0, 0.05, 0.4, 5); run([392, 523, 784], 0.09, 0.25, 'triangle', 0.16); },
  stuck: () => run([233, 196], 0.17, 0.26, 'triangle', 0.22),
  rest: () => { [0, 0.14, 0.27].forEach((t, k) => tone([700 + k * 90, 1000 + k * 90], t, 0.09, 'sine', 0.12)); run([523, 440, 349], 0.22, 0.45, 'sine', 0.14); },
  soft: () => tone(587, 0, 0.18, 'sine', 0.12),
  offer: () => run([784, 988, 784], 0.11, 0.18, 'sine', 0.18),
  trade: () => { run([523, 659, 784, 1047], 0.09, 0.32, 'triangle', 0.16); burst(1200, 0, 0.05, 0.3); coin(0.4, 0.09); },
  tradeNo: () => run([440, 330], 0.15, 0.24, 'triangle', 0.16),
  turn: () => { tone(659, 0, 0.18, 'sine', 0.2); tone(988, 0.13, 0.4, 'sine', 0.2); },
  out: () => run([392, 349, 311, 233], 0.22, 0.42, 'triangle', 0.18),
  win: () => { run([523, 523, 523, 698, 880, 784, 880, 1047], 0.14, 0.34, 'triangle', 0.17); run([262, 349, 440, 523], 0.28, 0.5, 'sine', 0.12); },
  error: () => run([208, 175], 0.1, 0.13, 'square', 0.07),
  click: () => { tone(880, 0, 0.05, 'triangle', 0.12); },
};

export function play(name, arg) {
  if (!ctx || !prefs.on || ctx.state !== 'running' || (typeof document !== 'undefined' && document.hidden && name !== 'turn')) return;
  try { SOUNDS[name]?.(arg); } catch { /* sound never breaks the game */ }
}
