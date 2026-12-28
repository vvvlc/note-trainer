// Note exercises: sight reading ("sight"), ear training ("ear") and mistake review ("review").
import { notePool, step, noteName, noteKey, midiName, midiToNote, makeNote, CLEF_LABEL } from './music.js';
import { addRun, loadWeak, saveWeak } from './store.js';
import { renderStaff } from './staff.js';
import { playNote, audio, stopAll, audioToPerf } from './audio.js';
import { RunContext, PromptLog } from './runlog.js';

// ---------- weak-note store (shared) ----------
let weak = loadWeak();
export const reloadWeak = () => (weak = loadWeak());
export const getWeak = () => weak;
export const weakNoteCount = () => Object.values(weak).filter((v) => v.w > 0).length;

export function bumpWeak(clef, n, delta) {
  const key = noteKey(clef, n);
  let e = weak[key];
  if (!e && delta <= 0) return;
  e ||= weak[key] = { w: 0, clef, note: { letter: n.letter, octave: n.octave, acc: n.acc }, misses: 0 };
  e.w = Math.max(0, Math.min(10, e.w + delta));
  if (delta > 0) e.misses = (e.misses || 0) + 1;
  saveWeak(weak);
}

const clefForNotes = (notes) => (notes.reduce((a, n) => a + n.midi, 0) / notes.length >= 60 ? 'treble' : 'bass');

function earPool(lo, hi, accidentals) {
  const out = [];
  for (let m = (lo + 1) * 12; m <= (hi + 1) * 12 + 11; m++) {
    const n = midiToNote(m);
    if (accidentals || n.acc === 0) out.push(n);
  }
  return out;
}

function weightedPick(items, wfn) {
  const ws = items.map(wfn);
  let r = Math.random() * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < items.length; i++) if ((r -= ws[i]) <= 0) return items[i];
  return items[items.length - 1];
}
const weightedShuffle = (items, wfn) =>
  items.map((it) => ({ it, k: Math.pow(Math.random(), 1 / wfn(it)) })).sort((a, b) => b.k - a.k).map((x) => x.it);

const sameNote = (a, b) => a.letter === b.letter && a.octave === b.octave && a.acc === b.acc;

/**
 * env: { S, ui, onEnd(record) }
 * opts: { mode: sight|ear|review, rounds (0 = endless), sessionId }
 */
export class NotesExercise {
  constructor(env, opts) {
    this.S = env.S;
    this.ui = env.ui;
    this.onEnd = env.onEnd;
    this.mode = opts.mode;
    this.roundsLimit = opts.rounds ?? 0;
    this.sessionId = opts.sessionId || null;
    // review of one run's mistakes only: [{ clef, note: { letter, octave, acc } }]; each must be answered right
    // twice (never twice in a row, and the run opens with an ordinary note), so even one mistake isn't trivial
    this.only = opts.only ? new Map(opts.only.map((x) => [noteKey(x.clef, x.note), { ...x, left: 2 }])) : null;
    this.stopping = false;
    this.ended = false;
    this.prompt = null;
    this.timers = [];
    this.raf = 0;
    this.ctx = new RunContext(env, this.mode);
    this.run = {
      start: this.ctx.startMs, rounds: 0, correct: 0, notesTotal: 0, notesCorrect: 0, times: [], mistakes: [],
      retry: [], streak: 0, bestStreak: 0, perClef: {},
    };
    this.groups = this.buildGroups();
  }

  get type() { return this.mode; }
  get empty() { return this.groups.length === 0 || (this.mode === 'review' && this.groups.every((g) => !this.liveWeak(g).length)); }

  // Groups of candidate notes: { kind: sight|ear, clef, pool, cfg }
  buildGroups() {
    const S = this.S;
    const sightCfg = { timeLimit: S.timeLimit, notesCount: S.notesCount, multiMode: S.multiMode, strict: S.strictOctave };
    const earCfg = { timeLimit: S.ear.timeLimit, notesCount: S.ear.notesCount, multiMode: S.ear.multiMode, strict: S.ear.strictOctave };
    if (this.mode === 'sight') {
      const clefs = S.clef === 'mixed' ? ['treble', 'bass'] : [S.clef];
      return clefs.map((c) => ({ kind: 'sight', clef: c, pool: notePool(S[c].lo, S[c].hi, S.accidentals), cfg: sightCfg }));
    }
    if (this.mode === 'ear') {
      return [{ kind: 'ear', clef: 'ear', pool: earPool(S.ear.lo, S.ear.hi, S.ear.accidentals), cfg: earCfg }];
    }
    // review: weak notes mixed with ordinary notes from the normal range, so a lone mistake isn't obvious
    const by = {};
    if (this.only) {
      for (const v of this.only.values()) (by[v.clef] ||= []).push(makeNote(v.note.letter, v.note.octave, v.note.acc));
    } else for (const v of Object.values(weak)) {
      if (v.w <= 0) continue;
      (by[v.clef] ||= []).push(makeNote(v.note.letter, v.note.octave, v.note.acc));
    }
    return Object.entries(by).map(([clef, weakNotes]) => {
      const normal = clef === 'ear' ? earPool(S.ear.lo, S.ear.hi, S.ear.accidentals) : notePool(S[clef].lo, S[clef].hi, S.accidentals);
      const pool = [...normal, ...weakNotes.filter((w) => !normal.some((n) => sameNote(n, w)))];
      return { kind: clef === 'ear' ? 'ear' : 'sight', clef, pool, weakNotes, cfg: clef === 'ear' ? earCfg : sightCfg };
    });
  }

  // Review: chance that a prompt is built around a weak note (the rest are ordinary "filler" notes).
  weakShare() {
    const n = this.groups.reduce((a, g) => a + this.liveWeak(g).length, 0);
    return Math.min(0.5, 0.2 + 0.08 * n);
  }

  liveWeak(g) {
    if (this.only) return (g.weakNotes || []).filter((n) => (this.only.get(noteKey(g.clef, n))?.left || 0) > 0);
    return (g.weakNotes || []).filter((n) => (weak[noteKey(g.clef, n)]?.w || 0) > 0);
  }

  // Review anchor: a weak note (never the same one twice in a row) or a filler note.
  reviewAnchor(group, avoid) {
    // never repeat a weak note that was in the previous prompt
    const live = this.liveWeak(group).filter((n) => !avoid.has(n.midi) && !(this.lastWeak && sameNote(n, this.lastWeak) && this.sinceWeak === 0));
    this.sinceWeak = (this.sinceWeak ?? 0) + 1;
    const forceWeak = this.sinceWeak >= 4; // at least one weak note every 4 prompts
    const opening = this.only && this.run.rounds === 0;
    if (live.length && !opening && (forceWeak || Math.random() < this.weakShare())) {
      const anchor = weightedPick(live, (n) => this.weightOf(group.clef, n));
      this.lastWeak = anchor;
      this.sinceWeak = 0;
      return anchor;
    }
    const fillers = group.pool.filter((n) => !avoid.has(n.midi) && !(group.weakNotes || []).some((w) => sameNote(w, n)));
    return fillers.length ? fillers[Math.floor(Math.random() * fillers.length)] : group.pool[0];
  }

  keyboardRange() {
    let lo = Infinity, hi = -Infinity;
    // Retry mistakes mixes ear and sight prompts: size the keyboard for the kind being asked, so an ear prompt
    // doesn't also get the bass and treble octaves of the sight notes.
    const kind = this.mode === 'review' ? this.prompt?.kind : null;
    for (const g of this.groups.filter((x) => !kind || x.kind === kind)) for (const n of g.pool) { lo = Math.min(lo, n.midi); hi = Math.max(hi, n.midi); }
    return isFinite(lo) ? [lo, hi] : null;
  }

  weightOf(clef, n) {
    return 1 + (this.S.focusMistakes ? (weak[noteKey(clef, n)]?.w || 0) * 3 : 0);
  }

  start() {
    audio();
    this.next();
  }

  later(fn, ms) {
    this.timers.push(setTimeout(fn, ms));
  }

  clearTimers() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
    cancelAnimationFrame(this.raf);
  }

  // ---------- prompt generation ----------
  buildPrompt() {
    const run = this.run;
    let group, anchor;
    const dueIdx = run.retry.findIndex((r) => r.due <= run.rounds && this.groups.some((g) => g.clef === r.clef));
    if (dueIdx >= 0) {
      const r = run.retry.splice(dueIdx, 1)[0];
      group = this.groups.find((g) => g.clef === r.clef);
      anchor = makeNote(r.note.letter, r.note.octave, r.note.acc);
    } else {
      // review: clefs (treble / bass / ear) with unfixed mistakes are picked in proportion to how many they have;
      // a clef whose mistakes are all fixed only now and then, as filler
      group = this.mode === 'review' && this.groups.length > 1
        ? weightedPick(this.groups, (g) => this.liveWeak(g).length || 0.15)
        : this.groups[Math.floor(Math.random() * this.groups.length)];
      const prev = this.prompt;
      const avoid = prev && prev.clef === group.clef ? new Set(prev.notes.map((n) => n.midi)) : new Set();
      if (this.mode === 'review') anchor = this.reviewAnchor(group, avoid);
      else {
        const cands = group.pool.filter((n) => !avoid.has(n.midi));
        anchor = weightedPick(cands.length ? cands : group.pool, (n) => this.weightOf(group.clef, n));
      }
    }
    const { cfg, clef, pool } = group;
    const k = cfg.notesCount;
    const notes = [anchor];
    if (k > 1 && cfg.multiMode === 'chord') {
      for (const c of weightedShuffle(pool, (n) => this.weightOf(clef, n))) {
        if (notes.length >= k) break;
        if (notes.some((x) => x.midi === c.midi || step(x) === step(c))) continue;
        const mids = notes.map((x) => x.midi).concat(c.midi);
        if (Math.max(...mids) - Math.min(...mids) > 12) continue; // one-hand span
        notes.push(c);
      }
      notes.sort((a, b) => a.midi - b.midi);
    } else if (k > 1) {
      while (notes.length < k) {
        const prev = notes[notes.length - 1];
        const cands = pool.filter((n) => n.midi !== prev.midi);
        notes.push(weightedPick(cands.length ? cands : pool, (n) => this.weightOf(clef, n)));
      }
      const j = Math.floor(Math.random() * notes.length);
      [notes[0], notes[j]] = [notes[j], notes[0]];
    }
    return {
      kind: group.kind, clef, notes, cfg,
      displayClef: group.kind === 'ear' ? clefForNotes(notes) : clef,
      hit: notes.map(() => false), idx: 0, start: performance.now(), done: false, ghosts: [], failed: [], listening: false,
    };
  }

  // ---------- flow ----------
  next() {
    if (this.ended) return;
    if (this.stopping || (this.roundsLimit > 0 && this.run.rounds >= this.roundsLimit) || this.empty) return this.finish();
    this.prompt = this.buildPrompt();
    const p = this.prompt;
    this.openPromptLog(p);
    if (this.mode === 'review') this.ui.relayout(); // keyboard range follows the prompt's kind
    this.ui.kb.clearMarks();
    // On-screen keyboard slides to the clef's end (bass = low, treble = high); ear prompts stay centred.
    this.ui.kb.focusClef?.(p.kind === 'sight' ? p.clef : null);
    this.updateScore();
    if (p.kind === 'ear') return this.presentEar();
    this.draw();
    // Ready = the first frame showing the note (rAF timestamp of the frame that paints it).
    p.drawnAt = performance.now();
    requestAnimationFrame((ts) => { if (p.readyAt == null) p.readyAt = Math.max(ts, p.drawnAt); });
    this.ui.feedback(`<span class="muted">${CLEF_LABEL[p.clef]} clef · ${
      p.notes.length > 1 ? (p.cfg.multiMode === 'chord' ? 'play together' : 'play in order') : 'play the note'}</span>`);
    this.ui.actions('');
    this.startTimer();
  }

  // Ear prompt in clearly separated stages: (reference C4) → listen → your turn.
  // Keys pressed before "your turn" are ignored, so an early press never counts as an answer.
  presentEar(replay = false) {
    const p = this.prompt;
    const S = this.S;
    const c = audio();
    p.listening = true;
    if (replay) p.replayCount = (p.replayCount || 0) + 1;
    cancelAnimationFrame(this.raf);
    this.ui.timer(null);
    const what = p.notes.length > 1 ? (p.cfg.multiMode === 'chord' ? 'the notes together' : 'the notes in order') : 'the same note';
    const setReplay = (enabled) => this.ui.actions(
      `<button type="button" class="small" data-act="replay"${enabled ? '' : ' disabled'}>🔊 Replay</button>`,
      { replay: () => !p.done && !p.listening && this.presentEar(true) },
    );
    setReplay(false);

    const stage = (phase) => {
      if (p.done || p !== this.prompt) return;
      p.stage = phase;
      const view = {
        ready: ['⏳', 'Next note…', 'muted'],
        ref: ['🔈', 'Reference: C4 (not the answer)', 'ear-ref'],
        listen: ['🎧', p.notes.length > 1 ? 'Listen to the notes' : 'Listen to the note', 'ear-listen'],
        turn: ['🎹', `Your turn — play ${what}`, 'ear-turn'],
      }[phase];
      this.ui.staff(`<div class="ear-stage ${view[2]}" aria-live="polite"><span class="ear-icon">${view[0]}</span><span class="ear-label">${view[1]}</span></div>`);
      this.ui.feedback(phase === 'turn' ? '' : '<span class="muted">Wait for “Your turn”</span>');
      if (phase === 'turn') {
        // responseMs counts from the moment the target audio has finished (scheduled time, not timer jitter)
        p.readyAt = p.turnAt;
        p.listening = false;
        p.start = performance.now();
        setReplay(true);
        this.startTimer();
      }
    };

    const now = c ? c.currentTime : 0;
    let t = now + (replay ? 0.2 : 0.7); // a moment of silence before every new prompt
    const at = (audioTime, phase) => this.later(() => stage(phase), Math.max(0, (c ? audioToPerf(audioTime) : performance.now()) - performance.now()));
    stage(replay ? 'listen' : 'ready');
    if (S.ear.reference && !replay) {
      at(t, 'ref');
      playNote(60, t, 0.8, 0.26);
      t += 0.8 + 0.9; // reference, then a clear gap before the note to find
    }
    at(t, 'listen');
    if (p.cfg.multiMode === 'chord') {
      p.notes.forEach((n) => playNote(n.midi, t, 1.6));
      t += 1.3;
    } else {
      p.notes.forEach((n, i) => playNote(n.midi, t + i * 0.7, 1.0));
      t += (p.notes.length - 1) * 0.7 + 1.0;
    }
    p.turnAt = c ? audioToPerf(t) : performance.now();
    at(t, 'turn');
  }

  startTimer() {
    cancelAnimationFrame(this.raf);
    const p = this.prompt;
    const limit = p.cfg.timeLimit * 1000;
    if (!limit) return this.ui.timer(null);
    const tick = () => {
      if (p.done || p !== this.prompt) return;
      const left = Math.max(0, limit - (performance.now() - p.start));
      this.ui.timer(left / limit, left < limit * 0.25);
      if (left <= 0) return this.finishPrompt(false, 'timeout');
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  draw(reveal = false) {
    const p = this.prompt;
    const seq = p.cfg.multiMode === 'sequence' && p.notes.length > 1;
    const states = p.notes.map((_, i) => {
      if (p.failed.includes(i)) return 'miss';
      if (p.hit[i]) return 'hit';
      if (seq && i === p.idx && !p.done) return 'current';
      return 'pending';
    });
    this.ui.staff(renderStaff(p.displayClef, p.notes, {
      mode: seq ? 'sequence' : 'chord', states, ghosts: p.ghosts,
      showNames: reveal || (this.S.showNames && p.kind === 'sight'),
    }));
  }

  matches(target, m) {
    return this.prompt.cfg.strict ? target.midi === m : target.midi % 12 === m % 12;
  }

  // --- answer log helpers ---
  openPromptLog(p) {
    const { promptId, promptSeq } = this.ctx.nextPromptId();
    p.id = promptId;
    p.replayCount = p.kind === 'ear' ? 0 : null;
    p.log = new PromptLog(this.ctx, {
      runId: this.ctx.id, runType: this.mode, promptId, promptSeq, kind: p.kind, clef: p.clef,
      notesInPrompt: p.notes.length, multiMode: p.notes.length > 1 ? p.cfg.multiMode : 'single',
      timeLimitMs: p.cfg.timeLimit ? Math.round(p.cfg.timeLimit * 1000) : null, strictOctave: !!p.cfg.strict,
      referenceMidi: p.kind === 'ear' ? (this.S.ear.reference ? 60 : null) : null,
    });
  }

  logRow(event, idx, m, correct, ts, source) {
    const p = this.prompt;
    const n = idx == null ? null : p.notes[idx];
    const ready = p.readyAt ?? p.drawnAt ?? null;
    p.log.add({
      event, noteIndex: idx, targetMidi: n ? n.midi : null, targetName: n ? noteName(n) : null,
      playedMidi: m ?? null, playedName: m == null ? null : midiName(m), correct,
      timedOut: event === 'timeout', inputSource: source ?? null,
      responseMs: event === 'answer' || event === 'repeat' ? (ready == null || ts == null ? null : Math.round(ts - ready)) : null,
      promptReadyMs: this.ctx.off(ready), earStage: event === 'early' ? (p.stage ?? null) : null,
      replayCount: p.replayCount, weakWeightBefore: n ? (weak[noteKey(p.clef, n)]?.w ?? 0) : null,
    }, ts);
  }

  handleNote(m, ts = performance.now(), source = null) {
    const p = this.prompt;
    if (!p || p.done) return;
    if (p.kind === 'ear' && p.listening) {
      this.logRow('early', null, m, null, ts, source);
      // Too early: the app is still playing. Ignore it (not a mistake) and say so.
      this.ui.feedback('<span class="warn">⏳ Not yet — wait for “Your turn”</span>');
      return;
    }
    const kb = this.ui.kb;
    if (p.cfg.multiMode === 'sequence' && p.notes.length > 1) {
      if (this.matches(p.notes[p.idx], m)) {
        this.logRow('answer', p.idx, m, true, ts, source);
        p.hit[p.idx] = true;
        p.idx++;
        kb.mark(m, 'good');
        if (p.idx >= p.notes.length) return this.finishPrompt(true);
        if (p.kind === 'sight') this.draw();
        return;
      }
      this.logRow('answer', p.idx, m, false, ts, source);
      return this.wrong(m, p.idx);
    }
    const i = p.notes.findIndex((n, j) => !p.hit[j] && this.matches(n, m));
    if (i >= 0) {
      this.logRow('answer', i, m, true, ts, source);
      p.hit[i] = true;
      kb.mark(m, 'good');
      if (p.hit.every(Boolean)) return this.finishPrompt(true);
      if (p.kind === 'sight') this.draw();
      return;
    }
    const again = p.notes.findIndex((n, j) => p.hit[j] && this.matches(n, m));
    if (again >= 0) { this.logRow('repeat', again, m, null, ts, source); return; } // re-pressed an already-hit note
    let best = -1;
    p.notes.forEach((n, j) => {
      if (!p.hit[j] && (best < 0 || Math.abs(n.midi - m) < Math.abs(p.notes[best].midi - m))) best = j;
    });
    this.logRow('answer', best, m, false, ts, source);
    this.wrong(m, best);
  }

  wrong(m, targetIdx) {
    const p = this.prompt;
    this.ui.kb.mark(m, 'bad');
    p.ghosts = [midiToNote(m)];
    this.recordMistake(p, p.notes[targetIdx], m);
    p.failed = [targetIdx];
    this.finishPrompt(false, 'wrong', m);
  }

  recordMistake(p, n, played) {
    const run = this.run;
    (this.missed ||= []).push({ clef: p.clef, note: { letter: n.letter, octave: n.octave, acc: n.acc } });
    run.mistakes.push({
      kind: p.kind, clef: p.clef, target: noteName(n), targetMidi: n.midi,
      played: played == null ? null : midiName(played), playedMidi: played ?? null, t: Date.now(),
    });
    bumpWeak(p.clef, n, +2);
    const o = this.only?.get(noteKey(p.clef, n));
    if (o) o.left++;
    if (this.S.retryMistakes && !run.retry.some((r) => r.clef === p.clef && sameNote(r.note, n))) {
      run.retry.push({ clef: p.clef, note: { letter: n.letter, octave: n.octave, acc: n.acc }, due: run.rounds + 3 });
    }
    this.ui.mistakesChanged?.();
  }

  finishPrompt(success, reason, played) {
    const p = this.prompt;
    if (p.done) return;
    p.done = true;
    cancelAnimationFrame(this.raf);
    const run = this.run;
    const ms = performance.now() - p.start;
    run.rounds++;
    run.notesTotal += p.notes.length;
    run.notesCorrect += p.hit.filter(Boolean).length;
    const pc = (run.perClef[p.clef] ||= { n: 0, c: 0 });
    pc.n++;

    if (success) {
      pc.c++;
      run.correct++;
      run.times.push(ms);
      run.streak++;
      run.bestStreak = Math.max(run.bestStreak, run.streak);
      for (const n of p.notes) {
        bumpWeak(p.clef, n, -1);
        const o = this.only?.get(noteKey(p.clef, n));
        if (o) o.left = Math.max(0, o.left - 1);
      }
      this.ui.mistakesChanged?.();
    } else {
      run.streak = 0;
      if (reason === 'timeout') {
        const now = performance.now();
        p.notes.forEach((n, i) => { if (!p.hit[i]) { this.logRow('timeout', i, null, false, now, null); p.failed.push(i); this.recordMistake(p, n, null); } });
      }
      for (const n of p.notes) this.ui.kb.mark(n.midi, 'hint');
    }
    p.log.flush(success ? 'correct' : reason);
    this.draw(!success || p.kind === 'ear');
    this.updateScore();
    this.ui.flash(success);
    this.ui.actions('');
    const names = p.notes.map(noteName).join(' ');
    if (success) this.ui.feedback(`<span class="ok">✓ ${(ms / 1000).toFixed(1)} s${p.kind === 'ear' ? ` — ${names}` : ''}</span>`);
    else if (reason === 'timeout') this.ui.feedback(`<span class="bad">⏱ Time's up — ${names}</span>`);
    else this.ui.feedback(`<span class="bad">✗ You played ${midiName(played)} — it was ${names}</span>`);

    if (p.kind === 'ear' && !success) {
      // Let your own (wrong) note ring out first, then play the right answer, clearly labelled,
      // then leave a pause so the next prompt is not mixed up with this one.
      const c = audio();
      const lead = reason === 'timeout' ? 0.4 : 1.0;
      const chord = p.cfg.multiMode === 'chord';
      const len = chord ? 1.2 : (p.notes.length - 1) * 0.6 + 0.9;
      const what = reason === 'timeout' ? `⏱ Time's up` : `✗ You played ${midiName(played)}`;
      this.ui.feedback(`<span class="bad">${what}</span> <span class="muted">· listen, the right note${p.notes.length > 1 ? 's' : ''}:</span> <b>${names}</b>`);
      if (c) p.notes.forEach((n, i) => playNote(n.midi, c.currentTime + lead + (chord ? 0 : i * 0.6), 0.9));
      this.later(() => this.next(), (lead + len + 1.6) * 1000);
      return;
    }
    this.later(() => this.next(), success ? (p.kind === 'ear' ? 1200 : 450) : 1900);
  }

  updateScore() {
    const r = this.run;
    const label = this.roundsLimit > 0 ? `${Math.min(r.rounds + 1, this.roundsLimit)} / ${this.roundsLimit}` : `#${r.rounds + 1}`;
    this.ui.score({ label, ok: r.correct, bad: r.rounds - r.correct, streak: r.streak });
  }

  // The settings that actually shaped this run's prompts.
  settingsInEffect() {
    const S = this.S;
    const common = { focusMistakes: S.focusMistakes, retryMistakes: S.retryMistakes };
    const sight = () => {
      const clefs = this.groups.filter((g) => g.kind === 'sight').map((g) => g.clef);
      const ranges = Object.fromEntries(clefs.map((c) => [c, { loOctave: S[c].lo, hiOctave: S[c].hi }]));
      return { clefSetting: S.clef, clefsUsed: clefs, ranges, accidentals: S.accidentals, notesCount: S.notesCount, multiMode: S.multiMode,
        timeLimitS: S.timeLimit || null, strictOctave: S.strictOctave, showNames: S.showNames, ...common };
    };
    const ear = () => ({ loOctave: S.ear.lo, hiOctave: S.ear.hi, accidentals: S.ear.accidentals, notesCount: S.ear.notesCount,
      multiMode: S.ear.multiMode, timeLimitS: S.ear.timeLimit || null, strictOctave: S.ear.strictOctave, referenceC4: S.ear.reference, ...common });
    if (this.mode === 'sight') return sight();
    if (this.mode === 'ear') return ear();
    const kinds = new Set(this.groups.map((g) => g.kind));
    return {
      sight: kinds.has('sight') ? sight() : null,
      ear: kinds.has('ear') ? ear() : null,
      weakNotesAtStart: this.groups.reduce((a, g) => a + (g.weakNotes || []).length, 0),
    };
  }

  // Finish after the prompt in progress (used by the timeboxed daily session).
  stopAfterCurrent() {
    this.stopping = true;
    if (!this.prompt || this.prompt.done) {
      // between prompts: next() is scheduled; finish right away instead
      this.clearTimers();
      this.finish();
    }
  }

  // Stop now; the prompt in progress is discarded.
  stop() {
    return this.finish();
  }

  /** The distinct notes missed in this run, for "Retry these mistakes" (not saved with the run). */
  retryItems() {
    const seen = new Map();
    for (const p of this.missed || []) seen.set(noteKey(p.clef, p.note), p);
    return [...seen.values()];
  }

  finish() {
    if (this.ended) return this.record;
    this.ended = true;
    this.clearTimers();
    stopAll();
    this.ui.timer(null);
    this.ui.actions('');
    if (this.prompt && !this.prompt.done) this.prompt.log?.flush('abandoned');
    const r = this.run;
    const avgMs = r.times.length ? Math.round(r.times.reduce((a, b) => a + b, 0) / r.times.length) : null;
    const inEffect = this.settingsInEffect();
    this.record = {
      id: r.start, type: this.mode, start: r.start, end: Date.now(), rounds: r.rounds, correct: r.correct,
      notesTotal: r.notesTotal, notesCorrect: r.notesCorrect, avgMs, bestStreak: r.bestStreak,
      mistakes: r.mistakes, perClef: r.perClef, sessionId: this.sessionId,
      settings: this.mode === 'ear'
        ? { ...this.S.ear }
        : this.mode === 'review' ? inEffect
          : { clef: this.S.clef, notesCount: this.S.notesCount, multiMode: this.S.multiMode, timeLimit: this.S.timeLimit, accidentals: this.S.accidentals },
      ...this.ctx.end(inEffect),
    };
    if (r.rounds > 0) addRun(this.record);
    this.record.retryItems = this.retryItems();
    this.onEnd?.(this.record);
    return this.record;
  }
}
