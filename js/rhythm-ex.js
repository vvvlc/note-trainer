// Rhythm exercise: read (and optionally hear) a pattern, count-in, play it on any key; timing is scored.
import { generatePattern, renderRhythm, onsets, patternLength, patternId, evaluate } from './rhythm.js';
import { addRun, loadWeakRhythms, saveWeakRhythms } from './store.js';
import { audio, click, tick, perfToAudio, stopAll } from './audio.js';
import { RunContext } from './runlog.js';
import { logRhythmRound } from './log.js';

// Review queue: each failed pattern paired with a fresh one, in random order, never two failed ones in a row.
// patterns: retry only these (one run's failed patterns) instead of the saved weak ones.
function buildReviewQueue(maxWeak, patterns = null) {
  const weak = patterns ? patterns.map((pattern) => ({ pattern }))
    : loadWeakRhythms().filter((r) => r.w > 0).sort((a, b) => b.w - a.w).slice(0, maxWeak);
  const q = [];
  for (const r of weak.sort(() => Math.random() - 0.5)) {
    if (Math.random() < 0.5) q.push({ weak: r.pattern }, { fresh: true });
    else q.push({ fresh: true }, { weak: r.pattern });
  }
  for (let i = 1; i < q.length; i++) if (q[i].weak && q[i - 1].weak) q.splice(i, 0, { fresh: true });
  return q;
}

export const weakRhythmCount = () => loadWeakRhythms().filter((r) => r.w > 0).length;

function bumpWeakRhythm(pattern, delta) {
  const list = loadWeakRhythms();
  const id = patternId(pattern);
  let e = list.find((x) => x.id === id);
  if (!e && delta <= 0) return;
  if (!e) list.push((e = { id, pattern, w: 0, misses: 0 }));
  e.w = Math.max(0, Math.min(5, e.w + delta));
  if (delta > 0) e.misses++;
  e.last = Date.now();
  saveWeakRhythms(list.filter((x) => x.w > 0 || Date.now() - (x.last || 0) < 30 * 864e5));
}

/**
 * env: { S, ui, onEnd(record) }
 * opts: { rounds (0 = endless), review: bool (failed patterns mixed with fresh ones), maxWeak, sessionId }
 */
export class RhythmExercise {
  constructor(env, opts = {}) {
    this.S = env.S;
    this.ui = env.ui;
    this.onEnd = env.onEnd;
    this.roundsLimit = opts.rounds ?? 0;
    this.review = !!opts.review;
    this.sessionId = opts.sessionId || null;
    this.queue = this.review ? buildReviewQueue(opts.maxWeak || 5, opts.patterns) : null;
    if (this.review) this.roundsLimit = 0; // the queue decides the length
    this.timers = [];
    this.raf = 0;
    this.ended = false;
    this.stopping = false;
    this.cur = null;
    this.ctx = new RunContext(env, this.review ? 'review' : 'rhythm');
    this.roundSeq = 0;
    this.paused = false;
    this.looping = false;
    this.repeats = 0; // scored rounds that replayed a pattern (↻ / 🔁): they don't use up the run
    this.run = { start: this.ctx.startMs, rounds: 0, correct: 0, scores: [], errs: [], absErrs: [], mistakes: [] };
  }

  get type() { return 'rhythm'; }
  get empty() { return this.review && !this.queue.some((q) => q.weak); }
  keyboardRange() { return null; }

  later(fn, at) {
    this.timers.push(setTimeout(fn, Math.max(0, at - performance.now())));
  }

  clearTimers() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
    cancelAnimationFrame(this.raf);
  }

  start() {
    audio();
    this.next();
  }

  // ---------- pause / retry / loop ----------
  // Drop the round in progress (it is not scored) and everything scheduled for it.
  abort() {
    this.clearTimers();
    stopAll();
    if (this.cur) this.cur.done = true;
  }

  pause() {
    if (this.ended || this.paused) return;
    this.paused = true;
    this.abort();
    this.draw();
    this.ui.feedback('<span class="muted">⏸ Paused</span>');
  }

  resume() {
    if (this.ended || !this.paused) return;
    this.paused = false;
    const c = this.cur;
    this.next(c && (!c.scored || this.looping) ? c : null);
  }

  /** Play the current pattern again from the count-in. */
  retry() {
    if (this.ended || !this.cur) return;
    this.paused = false;
    this.abort();
    this.next(this.cur);
  }

  toggleLoop() {
    this.looping = !this.looping;
    return this.looping;
  }

  next(again = null) {
    if (this.ended || this.paused) return;
    if (!again && this.looping && this.cur?.scored) again = this.cur;
    if (this.stopping) return this.finish();
    if (!again && this.roundsLimit > 0 && this.run.rounds - this.repeats >= this.roundsLimit) return this.finish();
    if (!again && this.review && this.queue.length === 0) return this.finish();
    const R = this.S.rhythm;
    const item = !again && this.review ? this.queue.shift() : null;
    const pattern = again?.pattern || item?.weak || this.makePattern(R);
    const beatMs = 60000 / R.bpm;
    const sixteenth = beatMs / 4;
    const patMs = patternLength(pattern) * sixteenth;
    const c = this.cur = { pattern, isWeak: again ? again.isWeak : !!item?.weak, repeat: !!again && (again.scored || again.repeat), beatMs, sixteenth, patMs, taps: [], tapMeta: [], ignored: [], phase: 'read', done: false,
      perf0: performance.now(), wall0: Date.now(), demo: !!R.demo, metronome: !!R.metronome, slidingBar: R.cursor !== false };
    this.updateScore();
    this.ui.kb.clearMarks();
    this.ui.timer(null);
    this.draw();

    let t = performance.now() + 1500;
    if (R.demo) {
      this.ui.feedback('<span class="muted">Read the rhythm — it will play once first</span>');
      c.demoStart = t;
      this.schedulePattern(t, pattern, sixteenth, R.metronome);
      this.later(() => this.phase('demo', c.demoStart), t);
      t += patMs + this.demoGap(beatMs);
    } else {
      this.ui.feedback('<span class="muted">Read the rhythm…</span>');
    }
    c.countStart = t;
    for (let b = 0; b < pattern.beats; b++) {
      const bt = t + b * beatMs;
      click(perfToAudio(bt), b === 0);
      this.later(() => !c.done && c === this.cur && this.ui.feedback(`<span class="count">${'●'.repeat(b + 1)}${'○'.repeat(pattern.beats - b - 1)}</span>`), bt);
    }
    c.playStart = t + pattern.beats * beatMs;
    c.expected = onsets(pattern).map((e) => c.playStart + e.pos * sixteenth);
    if (R.metronome) {
      for (let b = 0; b < patternLength(pattern) / 4; b++) click(perfToAudio(c.playStart + b * beatMs), b % pattern.beats === 0, 0.35);
    }
    this.later(() => this.phase('count'), c.countStart);
    this.later(() => this.phase('play', c.playStart), c.playStart - 60);
    c.endAt = c.playStart + patMs + beatMs * 0.6;
    this.later(() => this.evaluate(), c.endAt);
  }

  // hooks for variants (see ladder.js)
  makePattern(R) { return generatePattern({ level: R.level, beats: R.beats, measures: R.measures }); }
  syllableMode() { return null; }
  demoGap(beatMs) { return beatMs; } // silence between the demo and the count-in
  afterRound() { return ''; }
  logExtra() { return {}; }
  recordExtra() { return {}; }

  schedulePattern(t0, pattern, sixteenth, withClicks) {
    for (const e of onsets(pattern)) tick(perfToAudio(t0 + e.pos * sixteenth), 0.6);
    if (withClicks) {
      for (let b = 0; b < patternLength(pattern) / 4; b++) click(perfToAudio(t0 + b * 4 * sixteenth), b % pattern.beats === 0, 0.25);
    }
  }

  phase(name, cursorStart) {
    const c = this.cur;
    if (!c || c.done) return;
    c.phase = name;
    if (name === 'demo') this.ui.feedback('<span class="muted">🎧 Listen…</span>');
    if (name === 'play') this.ui.feedback('<span class="go">Play!</span>');
    cancelAnimationFrame(this.raf);
    // the sliding bar can be turned off in Settings (rhythm.cursor)
    if (cursorStart != null && this.S.rhythm.cursor !== false) {
      const loop = () => {
        if (c.done || c.phase !== name) return;
        const pos = (performance.now() - cursorStart) / c.sixteenth;
        if (pos > patternLength(c.pattern)) return this.draw();
        this.draw(null, pos);
        this.raf = requestAnimationFrame(loop);
      };
      loop();
    } else this.draw();
  }

  draw(result = null, cursor = null) {
    const c = this.cur;
    const opts = { cursor, syllables: this.syllableMode(result) };
    if (result) {
      opts.states = result.res.map((r) => r.grade);
      const toPos = (t) => (t - c.playStart) / c.sixteenth;
      opts.taps = c.taps.map((t) => ({ pos: toPos(t), cls: result.extras.includes(t) ? 'extra' : 'hit' }))
        .filter((x) => x.pos > -2 && x.pos < patternLength(c.pattern) + 4);
    }
    this.ui.staff(renderRhythm(c.pattern, opts));
  }

  handleNote(m, ts = performance.now(), source = null) {
    const c = this.cur;
    if (!c || c.done) return;
    const lat = this.ui.latency ? this.ui.latency() : this.S.rhythm.latency || 0;
    const t = ts - lat;
    this.ctx.activity(ts);
    if (t < c.playStart - c.beatMs * 0.5) { c.ignored.push({ raw: ts, corrected: t, source }); return; } // reading / demo / early count-in
    c.taps.push(t);
    c.tapMeta.push({ raw: ts, source });
    this.ui.kb.mark(m, 'good');
    setTimeout(() => this.ui.kb.clearMarks(), 120);
  }

  evaluate() {
    const c = this.cur;
    if (!c || c.done) return;
    c.done = true;
    c.scored = true;
    cancelAnimationFrame(this.raf);
    const r = evaluate(c.expected, c.taps, c.beatMs);
    this.logRound(c, r);
    const run = this.run;
    run.rounds++;
    if (c.repeat) this.repeats++;
    run.scores.push(r.score);
    if (r.meanErr != null) { run.errs.push(r.meanErr); run.absErrs.push(r.meanAbsErr); }
    if (r.pass) run.correct++;
    // a repeated pattern doesn't change the saved weak rhythms
    if (this.saveMistakes !== false && !c.repeat) {
      if (c.isWeak) bumpWeakRhythm(c.pattern, r.pass ? -1 : +1);
      else if (!r.pass) bumpWeakRhythm(c.pattern, +2);
    }
    const note = this.afterRound(c, r);
    if (!r.pass && this.saveMistakes !== false && !c.repeat) {
      run.mistakes.push({ kind: 'rhythm', pattern: patternId(c.pattern), miss: r.miss, extra: r.extra, t: Date.now() });
      (this.failed ||= new Map()).set(patternId(c.pattern), c.pattern);
    }
    this.ui.mistakesChanged?.();
    this.draw(r);
    if (this.saveMistakes !== false) this.updateScore(); // variants update it in afterRound
    this.ui.flash(r.pass);
    const tend = r.meanErr == null ? '' : Math.abs(r.meanErr) < 20 ? ' · right on the beat' : ` · ${Math.round(Math.abs(r.meanErr))} ms ${r.meanErr > 0 ? 'late' : 'early'}`;
    if (r.pass) this.ui.feedback(`<span class="ok">✓ ${r.score}%${tend}</span>${note ? ` <span class="muted">${note}</span>` : ''}`);
    else {
      const bits = [];
      if (r.miss) bits.push(`${r.miss} missed`);
      if (r.extra) bits.push(`${r.extra} extra`);
      this.ui.feedback(`<span class="bad">✗ ${bits.join(', ')}${tend}</span>${note ? ` <span class="muted">${note}</span>` : ''}`);
    }
    this.timers.push(setTimeout(() => this.next(), r.pass ? 1600 : 2600));
  }

  // One record per scored round. All times are ms from the round start on the performance.now() clock.
  logRound(c, r) {
    const off = (p) => (p == null ? null : Math.round((p - c.perf0) * 10) / 10);
    const lat = this.ui.latencyInfo ? this.ui.latencyInfo() : { key: 'latency', ms: this.S.rhythm.latency || 0, soundsOnPiano: null };
    this.roundSeq++;
    logRhythmRound({
      ...this.logExtra(),
      runId: this.ctx.id, runType: this.review ? 'review' : 'rhythm', roundSeq: this.roundSeq, t: c.wall0,
      roundStartRunMs: this.ctx.off(c.perf0), patternId: patternId(c.pattern), pattern: c.pattern, isRetryPattern: c.isWeak, isRepeat: c.repeat,
      bpm: Math.round(60000 / c.beatMs), beats: c.pattern.beats, measures: c.pattern.measures, level: this.review ? null : this.S.rhythm.level,
      demo: c.demo, metronome: c.metronome, slidingBar: c.slidingBar, latencyKey: lat.key, latencyMs: lat.ms, soundsOnPiano: lat.soundsOnPiano,
      beatMs: c.beatMs, goodWindowMs: r.goodWindow, okWindowMs: r.okWindow,
      countInStartMs: off(c.countStart), playStartMs: off(c.playStart), endMs: off(c.endAt),
      score: r.score, pass: r.pass, good: r.good, ok: r.ok, miss: r.miss, extra: r.extra,
      meanErrMs: r.meanErr == null ? null : Math.round(r.meanErr * 10) / 10,
      meanAbsErrMs: r.meanAbsErr == null ? null : Math.round(r.meanAbsErr * 10) / 10,
      expected: c.expected.map((e, i) => ({ onsetIndex: i, expectedMs: off(e), tapIndex: r.res[i].tap, grade: r.res[i].grade,
        offsetMs: r.res[i].err == null ? null : Math.round(r.res[i].err * 10) / 10 })),
      taps: c.taps.map((t, j) => ({ tapIndex: j, rawMs: off(c.tapMeta[j].raw), correctedMs: off(t), source: c.tapMeta[j].source,
        extra: r.extraIdx.includes(j) })),
      ignoredTaps: c.ignored.map((x) => ({ rawMs: off(x.raw), correctedMs: off(x.corrected), source: x.source })),
    });
  }

  updateScore() {
    const r = this.run;
    const label = this.roundsLimit > 0 ? `${Math.min(r.rounds - (this.repeats || 0) + 1, this.roundsLimit)} / ${this.roundsLimit}` : `#${r.rounds + 1}`;
    this.ui.score({ label, ok: r.correct, bad: r.rounds - r.correct, streak: null });
  }

  settingsInEffect() {
    const lat = this.ui.latencyInfo ? this.ui.latencyInfo() : null;
    const R = this.S.rhythm;
    return { bpm: R.bpm, level: this.review ? null : R.level, beats: R.beats, measures: R.measures, demo: R.demo, metronome: R.metronome, slidingBar: R.cursor !== false,
      clickSound: R.clickSound, soundShiftMs: R.soundShift || 0, retryPatterns: this.review, latencyKeyUsed: lat?.key ?? null, latencyMsUsed: lat?.ms ?? null,
      soundsOnPiano: lat?.soundsOnPiano ?? null };
  }

  stopAfterCurrent() {
    this.stopping = true;
    if (!this.cur || this.cur.done) {
      this.clearTimers();
      this.finish();
    }
  }

  stop() {
    return this.finish();
  }

  finish() {
    if (this.ended) return this.record;
    this.ended = true;
    this.clearTimers();
    stopAll();
    const r = this.run;
    const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
    this.record = {
      id: r.start, type: this.review ? 'review' : 'rhythm', rhythm: true, start: r.start, end: Date.now(),
      rounds: r.rounds, correct: r.correct, avgScore: avg(r.scores), meanErr: avg(r.errs), meanAbsErr: avg(r.absErrs),
      avgMs: null, mistakes: r.mistakes, sessionId: this.sessionId, settings: { ...this.S.rhythm },
      ...this.ctx.end(this.settingsInEffect()),
      ...this.recordExtra(),
    };
    if (r.rounds > 0) addRun(this.record);
    this.record.retryPatterns = [...(this.failed?.values() || [])]; // for "Retry these mistakes" (not saved with the run)
    this.onEnd?.(this.record);
    return this.record;
  }
}

/** Measure input latency: play along with 8 clicks; returns median offset (ms). */
export class LatencyCalibration {
  constructor(env) {
    this.ui = env.ui;
    this.onEnd = env.onEnd;
    this.taps = [];
    this.timers = [];
    this.ended = false;
  }
  get type() { return 'calibration'; }
  keyboardRange() { return null; }
  start() {
    audio();
    const beat = 60000 / 80;
    const t0 = performance.now() + 1200;
    this.clicks = [];
    this.ui.staff('<div class="ear-placeholder">⏱</div>');
    this.ui.feedback('<span class="muted">Listen to 4 clicks, then play any key exactly on the next 8 clicks</span>');
    for (let i = 0; i < 12; i++) {
      const t = t0 + i * beat;
      click(perfToAudio(t), i % 4 === 0);
      if (i >= 4) this.clicks.push(t);
      this.timers.push(setTimeout(() => this.ui.feedback(`<span class="count">${i < 4 ? 'Get ready ' + (i + 1) : 'Play! ' + (i - 3) + ' / 8'}</span>`), t - performance.now()));
    }
    this.timers.push(setTimeout(() => this.finish(), t0 + 12 * beat - performance.now()));
  }
  handleNote(m, ts = performance.now()) {
    this.taps.push(ts);
  }
  stopAfterCurrent() { this.stop(); }
  stop() {
    this.timers.forEach(clearTimeout);
    stopAll();
    if (!this.ended) { this.ended = true; this.onEnd?.(null); }
  }
  finish() {
    if (this.ended) return;
    this.ended = true;
    const offs = [];
    for (const c of this.clicks) {
      let best = null;
      for (const t of this.taps) if (best == null || Math.abs(t - c) < Math.abs(best - c)) best = t;
      if (best != null && Math.abs(best - c) < 300) offs.push(best - c);
    }
    offs.sort((a, b) => a - b);
    const result = offs.length >= 5 ? Math.round(offs[Math.floor(offs.length / 2)]) : null;
    this.onEnd?.({ latency: result, n: offs.length });
  }
}

const median = (a) => { const b = [...a].sort((x, y) => x - y); const n = b.length; return n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2; };

/** For each target time, the offset (tap − target) of the nearest tap within `win` ms; targets without a tap are skipped. */
export function matchOffsets(targets, taps, win = 350) {
  const offs = [];
  for (const c of targets) {
    let best = null;
    for (const t of taps) if (best == null || Math.abs(t - c) < Math.abs(best - c)) best = t;
    if (best != null && Math.abs(best - c) < win) offs.push(best - c);
  }
  return offs;
}

const flashWord = (name) => (name === 'flashes' ? 'flash' : 'click');

/**
 * How much earlier the phone's click must play so it is heard together with what is seen.
 * vis / snd: { targets, taps } for the flash part and the click part (taps = tap times inside that part).
 * Tap offsets (positive = late) were measured with the current shift in effect, so the difference between the
 * click part and the flash part is how much later than the flash the click is still heard.
 * Returns { ok: false, problems } with plain-language reasons when the taps cannot be trusted.
 */
export function analyzeSoundShift(vis, snd, current, { min = 5, spreadMax = 60 } = {}) {
  const problems = [];
  const parts = [['flashes', vis], ['clicks', snd]].map(([name, p]) => {
    const offs = matchOffsets(p.targets, p.taps);
    const extra = p.taps.length - offs.length;
    if (p.taps.length === 0) problems.push(`No taps on the ${name}. Tap the TAP button (or any piano key) ${name === 'flashes' ? 'each time the circle lights up' : 'on every click'}.`);
    else if (offs.length < min) problems.push(`Only ${offs.length} of ${p.targets.length} ${name} had a tap close to them (${min} needed). Tap exactly on each ${flashWord(name)}, once per beat.`);
    else if (extra >= 3) problems.push(`${p.taps.length} taps for ${p.targets.length} ${name} (${extra} extra). Tap once per ${flashWord(name)}, no double taps.`);
    return { offs, taps: p.taps.length };
  });
  const out = { ok: false, problems, current, nVis: parts[0].offs.length, nSnd: parts[1].offs.length, tapsVis: parts[0].taps, tapsSnd: parts[1].taps };
  if (problems.length) return out;
  const spread = (a) => { const m = median(a); return median(a.map((x) => Math.abs(x - m))); };
  const mv = median(parts[0].offs);
  const ms = median(parts[1].offs);
  const sp = Math.round(Math.max(spread(parts[0].offs), spread(parts[1].offs)));
  if (sp > spreadMax) {
    problems.push(`Your taps were uneven (about ±${sp} ms from beat to beat), so the result would not be reliable. Tap steadily, on the beat.`);
    return { ...out, spread: sp };
  }
  const residual = ms - mv;
  const raw = current + residual;
  return {
    ...out, ok: true, spread: sp,
    shift: Math.max(0, Math.min(400, Math.round(raw / 10) * 10)),
    clamped: raw < 0 ? 'low' : raw > 400 ? 'high' : null,
    residual: Math.round(residual), visMs: Math.round(mv), sndMs: Math.round(ms),
  };
}

/**
 * Measure "Play phone sounds earlier": tap along with 8 screen flashes (no sound), then with 8 clicks.
 * Input delay is the same in both parts, so the difference between them is how late the click is heard.
 */
export class SoundShiftCalibration {
  constructor(env) {
    this.ui = env.ui;
    this.onEnd = env.onEnd;
    this.current = env.S.rhythm.soundShift || 0;
    this.taps = [];
    this.timers = [];
    this.ended = false;
    this.begun = false;
    this.early = 0;
  }
  get type() { return 'calibration'; }
  keyboardRange() { return null; }
  start() {
    this.ui.staff(`<div class="cal-intro">
      <div class="intro-title">Match click to screen</div>
      <ol>
        <li><b>Part 1:</b> a circle flashes. Watch 4 flashes, then <b>tap the TAP button</b> (or any piano key) exactly when it lights up, 8 times.</li>
        <li><b>Part 2:</b> same with clicks, no flash. Listen to 4 clicks, then tap on each of the next 8.</li>
        <li>Use the speaker or headphones you practise with. One tap per beat, don't tap early.</li>
      </ol></div>`);
    this.ui.feedback('<span class="muted">Takes about 20 seconds. Your slider is only changed if the taps are reliable.</span>');
    this.ui.actions('<button type="button" class="primary" data-act="go">▶ Start</button><button type="button" class="ghost" data-act="cancel">Cancel</button>', {
      go: () => this.begin(),
      cancel: () => this.stop(),
    });
  }
  scene(icon) {
    this.ui.staff(`${icon === 'dot' ? '<div class="cal-dot" id="calDot"></div>' : `<div class="ear-placeholder">${icon}</div>`}<div class="cal-taps" id="calTaps">Taps: 0 / 8</div>`);
  }
  begin() {
    if (this.begun || this.ended) return;
    this.begun = true;
    this.ui.actions('');
    audio();
    const beat = (this.beat = 60000 / 80);
    const t0 = performance.now() + 1500;
    const ts0 = t0 + 14 * beat; // the click part starts two beats after the last flash
    this.flashes = [];
    this.vis = { targets: [], taps: [], from: 0, to: 0 };
    this.snd = { targets: [], taps: [], from: 0, to: 0 };
    const say = (t, html) => this.timers.push(setTimeout(() => this.ui.feedback(html), Math.max(0, t - performance.now())));
    this.scene('dot');
    for (let i = 0; i < 12; i++) {
      const t = t0 + i * beat;
      this.flashes.push(t);
      if (i >= 4) this.vis.targets.push(t);
      say(t, i < 4 ? `<span class="count">Watch ${i + 1}</span><div class="muted">don't tap yet</div>` : `<span class="count go">TAP on the flash ${i - 3} / 8</span>`);
    }
    for (let i = 0; i < 12; i++) {
      const t = ts0 + i * beat;
      click(perfToAudio(t), i % 4 === 0);
      if (i >= 4) this.snd.targets.push(t);
      say(t, i < 4 ? `<span class="count">Listen ${i + 1}</span><div class="muted">don't tap yet</div>` : `<span class="count go">TAP on the click ${i - 3} / 8</span>`);
    }
    for (const p of [this.vis, this.snd]) { p.from = p.targets[0] - beat / 2; p.to = p.targets[7] + beat / 2; }
    this.timers.push(setTimeout(() => this.scene('🔊'), Math.max(0, t0 + 12 * beat - performance.now())));
    this.timers.push(setTimeout(() => this.ui.feedback('<span class="muted">Part 2 of 2: listen to 4 clicks, then tap on each of the next 8</span>'), Math.max(0, t0 + 12 * beat - performance.now())));
    this.ui.feedback('<span class="muted">Part 1 of 2: watch 4 flashes, then tap on each of the next 8</span>');
    this.timers.push(setTimeout(() => this.finish(), ts0 + 12 * beat - performance.now()));
    const loop = () => {
      if (this.ended) return;
      const dot = document.getElementById('calDot');
      if (dot) {
        const now = performance.now();
        dot.classList.toggle('on', this.flashes.some((t) => now >= t && now < t + 120));
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }
  status(html, bad = false) {
    const el = document.getElementById('calTaps');
    if (el) { el.innerHTML = html; el.classList.toggle('bad', bad); }
  }
  handleNote(m, ts = performance.now()) {
    if (!this.begun || this.ended) return;
    const part = [this.vis, this.snd].find((p) => ts >= p.from && ts <= p.to);
    if (!part) {
      this.early++;
      this.status('Too early, wait for “TAP on the …”. This tap is ignored.', true);
      return;
    }
    let near = part.targets[0];
    for (const t of part.targets) if (Math.abs(ts - t) < Math.abs(ts - near)) near = t;
    const dup = part.taps.some((x) => Math.abs(x - near) < this.beat / 2 && Math.abs(x - near) <= Math.abs(ts - near));
    part.taps.push(ts);
    const off = Math.round(ts - near);
    const n = part.taps.length;
    this.status(dup ? `Taps: ${n} / 8 · extra tap, one tap per beat please` : `Taps: ${n} / 8 · last tap ${Math.abs(off)} ms ${off >= 0 ? 'late' : 'early'}`, dup || n > 10);
  }
  stopAfterCurrent() { this.stop(); }
  stop() {
    this.timers.forEach(clearTimeout);
    cancelAnimationFrame(this.raf);
    stopAll();
    if (!this.ended) { this.ended = true; this.onEnd?.(null); }
  }
  finish() {
    if (this.ended) return;
    this.ended = true;
    cancelAnimationFrame(this.raf);
    const res = analyzeSoundShift(this.vis, this.snd, this.current);
    this.onEnd?.({ ...res, early: this.early });
  }
}
