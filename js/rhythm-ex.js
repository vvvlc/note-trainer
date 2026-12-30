// Rhythm exercise: read (and optionally hear) a pattern, count-in, play it on any key; timing is scored.
import { generatePattern, renderRhythm, onsets, patternLength, patternId, evaluate } from './rhythm.js';
import { addRun, loadWeakRhythms, saveWeakRhythms } from './store.js';
import { audio, click, tick, perfToAudio, stopAll, soundShiftInfo } from './audio.js';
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
      clickSound: R.clickSound, soundShiftMs: soundShiftInfo().appliedMs, soundShiftMode: R.soundShiftMode || 'auto', reportedDelayMs: soundShiftInfo().reportedMs, retryPatterns: this.review, latencyKeyUsed: lat?.key ?? null, latencyMsUsed: lat?.ms ?? null,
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

/**
 * "Play phone sounds earlier" by eye and ear: a bar slides back and forth and touches a block once a second,
 * with a click at each touch. The user moves a slider (or presses ± buttons) until they seem simultaneous. No tapping, so reaction time does not matter.
 * The shift is applied live (audio.js reads S.rhythm.soundShift) and only kept on Save.
 */
export class SoundShiftMatch {
  constructor(env) {
    this.ui = env.ui;
    this.S = env.S;
    this.onEnd = env.onEnd;
    this.before = env.S.rhythm.soundShift || 0;
    this.value = this.before;
    this.timers = [];
    this.ended = false;
    this.period = 1000;
  }
  get type() { return 'calibration-match'; }
  keyboardRange() { return null; }
  start() {
    audio();
    this.ui.staff(`<div class="cal-intro">
      <div class="intro-title">Match click to screen</div>
      <div class="cal-track" id="calTrack"><div class="cal-block l" id="calL"></div><div class="cal-bar" id="calBar"></div><div class="cal-block r" id="calR"></div></div>
      <p class="cal-ask">Does the click sound exactly when the bar touches a block?</p>
      <ul class="cal-how">
        <li>Click <b>after</b> the bar touches → move the slider <b>right</b> (+)</li>
        <li>Click <b>before</b> it touches → move it <b>left</b> (−)</li>
      </ul>
      <div class="cal-val"><span id="calVal"></span> <small>Play phone sounds earlier</small></div>
      <input type="range" id="calSlider" min="0" max="400" step="10" aria-label="Play phone sounds earlier">
      <div class="cal-steps">
        <button type="button" class="small" data-act="d-50">−50</button><button type="button" class="small" data-act="d-10">−10</button>
        <button type="button" class="small" data-act="d+10">+10</button><button type="button" class="small" data-act="d+50">+50</button>
      </div>
      <p class="hint">Watch the bar, not the numbers. Give it a few clicks to settle after each change.</p></div>`);
    this.ui.feedback('');
    this.ui.actions('<button type="button" class="primary" data-act="save">✓ Save</button><button type="button" class="ghost" data-act="cancel">Cancel</button>', {
      'd-50': () => this.nudge(-50), 'd-10': () => this.nudge(-10), 'd+10': () => this.nudge(10), 'd+50': () => this.nudge(50),
      save: () => this.save(),
      cancel: () => this.stop(),
    });
    document.getElementById('calSlider').addEventListener('input', (e) => this.setValue(Number(e.target.value)));
    this.show();
    this.t0 = performance.now() + 800; // the bar touches a block at t0 + k * period (left block for even k, right for odd k)
    this.next = 0;
    this.pump();
    this.timer = setInterval(() => this.pump(), 100);
    const loop = () => {
      if (this.ended) return;
      const bar = document.getElementById('calBar');
      const track = document.getElementById('calTrack');
      if (bar && track) {
        const now = performance.now();
        const ph = (((now - this.t0) / this.period) % 2 + 2) % 2; // 0 = left block, 1 = right block
        const x = ph < 1 ? ph : 2 - ph;
        const w = track.clientWidth;
        bar.style.transform = `translateX(${Math.round(30 + x * (w - 60 - 6))}px)`;
        const k = Math.floor((now - this.t0) / this.period);
        const hit = k >= 0 && now - (this.t0 + k * this.period) < 150;
        document.getElementById('calL').classList.toggle('on', hit && k % 2 === 0);
        document.getElementById('calR').classList.toggle('on', hit && k % 2 === 1);
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }
  show() {
    const el = document.getElementById('calVal');
    if (el) el.textContent = `${this.value} ms`;
    const sl = document.getElementById('calSlider');
    if (sl && Number(sl.value) !== this.value) sl.value = this.value;
  }
  // Schedule the clicks due in the next 400 ms with the shift in effect now.
  pump() {
    if (this.ended) return;
    const now = performance.now();
    while (this.t0 + this.next * this.period < now + 400) {
      const t = this.t0 + this.next * this.period;
      if (t > now - 50) click(perfToAudio(t), true, 0.6);
      this.next++;
    }
  }
  nudge(d) {
    if (this.ended) return;
    const v = Math.max(0, Math.min(400, this.value + d));
    if (v === this.value) { this.ui.feedback(`<span class="muted">${d < 0 ? '0' : '400'} ms is the ${d < 0 ? 'lowest' : 'highest'} setting</span>`); return; }
    this.setValue(v);
  }
  setValue(v) {
    if (this.ended || v === this.value) return;
    this.value = v;
    this.ui.feedback('');
    this.S.rhythm.soundShift = v;
    this.show();
    stopAll(); // drop clicks already scheduled with the old value, and schedule the next ones again
    const now = performance.now();
    this.next = Math.max(0, Math.floor((now - this.t0) / this.period) + 1);
    this.pump();
  }
  cleanup() {
    clearInterval(this.timer);
    cancelAnimationFrame(this.raf);
    stopAll();
  }
  save() {
    if (this.ended) return;
    this.ended = true;
    this.cleanup();
    this.onEnd?.({ ok: true, before: this.before, shift: this.value });
  }
  handleNote() {}
  stopAfterCurrent() { this.stop(); }
  stop() {
    if (this.ended) return;
    this.ended = true;
    this.cleanup();
    this.S.rhythm.soundShift = this.before;
    this.onEnd?.(null);
  }
}
