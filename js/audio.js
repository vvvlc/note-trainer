// Web Audio: simple piano-like synth, metronome click, and audio-clock <-> performance-clock mapping.

let ctx = null;
let noteSink = null; // (midi, atPerfMs, durMs, vol) => true if an external instrument played it
let stopHook = null;

/** Route notes to the piano when connected (see app.js). */
export function setNoteSink(fn, onStop) {
  noteSink = fn;
  stopHook = onStop;
}
let master = null;
const active = new Set();

export function audio() {
  if (!ctx) {
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      master = ctx.createGain();
      master.gain.value = 0.8;
      master.connect(ctx.destination);
    } catch {
      ctx = null;
    }
  }
  if (ctx && ctx.state === 'suspended') ctx.resume();
  return ctx;
}

// Call from a user gesture (Start button) so audio is allowed to play.
export const unlockAudio = () => audio();

const outLatency = () => (ctx ? ctx.outputLatency || ctx.baseLatency || 0 : 0);

// performance.now() time (ms) at which a sound scheduled at audio time t is heard.
export function audioToPerf(t) {
  if (!ctx) return performance.now();
  return performance.now() + (t - ctx.currentTime + outLatency()) * 1000;
}

// Audio time at which to schedule a sound so it is heard at performance time p (ms).
export function perfToAudio(p) {
  if (!ctx) return 0;
  return ctx.currentTime + (p - performance.now()) / 1000 - outLatency();
}

function track(node, stopAt) {
  active.add(node);
  node.onended = () => active.delete(node);
  node.start(Math.max(stopAt[0], 0));
  node.stop(stopAt[1]);
}

// Piano-ish tone: a few decaying partials. when = audio time (0 = now).
export function playNote(midi, when = 0, dur = 1.4, vol = 0.32) {
  const c = audio();
  if (noteSink) {
    const at = c ? audioToPerf(Math.max(when, c.currentTime)) : performance.now();
    if (noteSink(midi, at, dur * 1000, vol)) return;
  }
  if (!c) return;
  const t = Math.max(when, c.currentTime);
  const f = 440 * Math.pow(2, (midi - 69) / 12);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(vol * 0.35, t + 0.35);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(master);
  [[1, 1], [2, 0.45], [3, 0.2], [4, 0.1]].forEach(([mul, amp]) => {
    const o = c.createOscillator();
    const og = c.createGain();
    o.type = mul === 1 ? 'triangle' : 'sine';
    o.frequency.value = f * mul;
    og.gain.value = amp;
    o.connect(og).connect(g);
    track(o, [t, t + dur + 0.05]);
  });
}

// Metronome click (accent = first beat of measure).
export function click(when = 0, accent = false, vol = 0.5) {
  const c = audio();
  if (!c) return;
  const t = Math.max(when, c.currentTime);
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'square';
  o.frequency.value = accent ? 1760 : 1175;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol * (accent ? 1 : 0.6), t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
  o.connect(g).connect(master);
  track(o, [t, t + 0.06]);
}

// Short percussive "wood block" used to demo rhythms.
export function tick(when = 0, vol = 0.5) {
  const c = audio();
  if (!c) return;
  const t = Math.max(when, c.currentTime);
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(880, t);
  o.frequency.exponentialRampToValueAtTime(600, t + 0.08);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
  o.connect(g).connect(master);
  track(o, [t, t + 0.14]);
}

export function stopAll() {
  stopHook?.();
  for (const n of active) {
    try { n.stop(); } catch { /* already stopped */ }
  }
  active.clear();
}
