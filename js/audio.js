// Web Audio: simple piano-like synth, metronome click, and audio-clock <-> performance-clock mapping.
// Every sound can be redirected to the connected piano through the sink (setSoundSink).

let ctx = null;
// External sound sink (the connected piano). Receives { kind: 'note'|'click'|'tick', midi, accent, at (perf ms), durMs, vol }
// and returns true when it played the sound, in which case the phone stays silent.
let sink = null;
let stopHook = null;

/** Route all app sounds to the piano when connected (see app.js). */
export function setSoundSink(fn, onStop) {
  sink = fn;
  stopHook = onStop;
}

function toSink(ev, when) {
  if (!sink) return false;
  const c = audio();
  const at = c ? audioToPerf(Math.max(when, c.currentTime)) : performance.now();
  return sink({ ...ev, at });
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

// Extra delay the browser doesn't report (mostly Bluetooth headphones / speakers), set by ear in Settings.
// The browser can't say what is connected, but Bluetooth shows up as a large reported output delay.
let shift = () => ({ ms: 0, mode: 'auto' });
export const setSoundShift = (fn) => { shift = fn; };
export const BLUETOOTH_MS = 150;

// The reported delay reads 0 until sound has started, so fall back to the last real reading.
let lastReported = 0;
function reportedLatency() {
  const now = ctx ? ctx.outputLatency || 0 : 0;
  if (now > 0) lastReported = now;
  return lastReported;
}

/** { reportedMs (null = not known yet), appliedMs, mode } */
export function soundShiftInfo() {
  const { ms, mode } = shift();
  const reportedMs = Math.round(reportedLatency() * 1000);
  const on = mode === 'always' || (mode === 'auto' && reportedMs >= BLUETOOTH_MS);
  return { reportedMs: reportedMs || null, appliedMs: on ? ms : 0, mode };
}

const outLatency = () => (ctx ? (reportedLatency() || ctx.baseLatency || 0) + soundShiftInfo().appliedMs / 1000 : 0);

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
  if (toSink({ kind: 'note', midi, durMs: dur * 1000, vol }, when)) return;
  const c = audio();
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
  if (toSink({ kind: 'click', accent, durMs: 80, vol }, when)) return;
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
  if (toSink({ kind: 'tick', durMs: 150, vol }, when)) return;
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

/** What the browser reports about audio output (null when unknown). */
export function audioInfo() {
  const c = ctx;
  return {
    outputLatencyMs: c && typeof c.outputLatency === 'number' ? Math.round(c.outputLatency * 1000) : null,
    baseLatencyMs: c && typeof c.baseLatency === 'number' ? Math.round(c.baseLatency * 1000) : null,
    sampleRate: c ? c.sampleRate : null,
  };
}

export function stopAll() {
  stopHook?.();
  for (const n of active) {
    try { n.stop(); } catch { /* already stopped */ }
  }
  active.clear();
}
