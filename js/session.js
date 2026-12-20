// Timeboxed daily practice: sight reading → ear → rhythm → review of mistakes.
import { saveDailyRecord } from './store.js';
import { weakNoteCount } from './notes-ex.js';
import { weakRhythmCount } from './rhythm-ex.js';

export const PART_LABEL = { sight: 'Sight reading', ear: 'Ear training', rhythm: 'Rhythm', review: 'Retry mistakes' };
export const PART_ICON = { sight: '🎼', ear: '🎧', rhythm: '🥁', review: '🔁' };

const pad = (n) => String(n).padStart(2, '0');
export const todayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fmt = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${pad(s % 60)}`; };

/**
 * app: { S, ui, launch(kind, opts, onEnd) -> exercise, showSessionBar(state), sessionDone(record) }
 * kind for launch: sight | ear | rhythm | review-notes | review-rhythm
 */
export class DailySession {
  constructor(app) {
    this.app = app;
    const D = app.S.daily;
    this.parts = ['sight', 'ear', 'rhythm', 'review'].map((type) => ({ type, ms: (D[type] || 0) * 60000 })).filter((p) => p.ms > 0);
    this.plannedMs = this.parts.reduce((a, p) => a + p.ms, 0);
    this.i = -1;
    this.ex = null;
    this.paused = false;
    this.ended = false;
    this.timer = 0;
    this.rec = {
      id: Date.now(), date: todayKey(), start: Date.now(), end: null, plannedMin: Math.round(this.plannedMs / 60000),
      completed: false, parts: [],
    };
  }

  get part() { return this.parts[this.i]; }

  start() {
    this.nextPart();
    this.timer = setInterval(() => this.tick(), 250);
  }

  // elapsed time of the current part (only while an exercise is running)
  partElapsed() {
    const p = this.part;
    if (!p) return 0;
    return p.used + (p.runningSince ? performance.now() - p.runningSince : 0);
  }

  totalElapsed() {
    return this.parts.reduce((a, p, idx) => a + (idx < this.i ? p.ms : 0), 0) + Math.min(this.partElapsed(), this.part?.ms || 0);
  }

  tick() {
    if (this.ended || !this.part) return;
    const p = this.part;
    const left = p.ms - this.partElapsed();
    if (left <= 0 && this.ex && !p.stopRequested) {
      p.stopRequested = true;
      this.ex.stopAfterCurrent();
    } else if (p.kind === 'review-rhythm' && p.rhythmCapMs && this.ex && !p.rhythmStopRequested && this.partElapsed() >= p.rhythmCapMs) {
      p.rhythmStopRequested = true; // rhythm's share of the review is used: notes next
      this.ex.stopAfterCurrent();
    }
    this.app.showSessionBar({
      icon: PART_ICON[p.type], label: PART_LABEL[p.type], step: `${this.i + 1}/${this.parts.length}`,
      left: left > 0 ? fmt(left) : 'finishing…', progress: this.totalElapsed() / this.plannedMs, paused: this.paused,
    });
  }

  nextPart() {
    this.i++;
    if (this.i >= this.parts.length) return this.complete();
    const p = this.part;
    Object.assign(p, { used: 0, runningSince: 0, stopRequested: false, rounds: 0, correct: 0, subStep: 0 });
    this.intro(p);
  }

  intro(p) {
    const ui = this.app.ui;
    ui.timer(null);
    ui.staff(`<div class="intro"><div class="intro-icon">${PART_ICON[p.type]}</div><div class="intro-title">${PART_LABEL[p.type]}</div>
      <div class="muted">${Math.round(p.ms / 60000)} min · part ${this.i + 1} of ${this.parts.length}</div></div>`);
    let n = 3;
    const go = () => { clearInterval(this.introTimer); this.introTimer = 0; if (!this.ended && !this.paused) this.launchPart(); };
    ui.feedback(`<span class="muted">Starting in ${n}…</span>`);
    ui.actions(`<button type="button" class="small primary" data-act="go">Start now</button>`, { go });
    this.introTimer = setInterval(() => {
      n--;
      if (n <= 0) go();
      else ui.feedback(`<span class="muted">Starting in ${n}…</span>`);
    }, 1000);
    this.tick();
  }

  launchPart() {
    const p = this.part;
    this.app.ui.actions('');
    let kind = p.type;
    if (p.type === 'review') {
      // First failed rhythms (mixed with fresh ones), then weak notes mixed with ordinary ones for the rest of the time.
      // Rhythm rounds are slow (~10 s), so when there are weak notes too, rhythms get at most 2 failed patterns
      // and 40 % of the part; the notes (sight and ear) get the rest.
      if (p.subStep === 0 && weakRhythmCount() > 0) kind = 'review-rhythm';
      else if (weakNoteCount() > 0) { kind = 'review-notes'; p.subStep = 1; }
      else return this.nothingToReview();
    }
    const share = kind === 'review-rhythm' && weakNoteCount() > 0;
    p.kind = kind;
    p.rhythmCapMs = share ? p.ms * 0.4 : 0;
    const opts = { sessionId: this.rec.id, rounds: 0, maxWeak: share ? 2 : 3 };
    p.runningSince = performance.now();
    this.ex = this.app.launch(kind, opts, (record) => this.exerciseEnded(record, kind));
  }

  nothingToReview() {
    const ui = this.app.ui;
    ui.staff('<div class="intro"><div class="intro-icon">🎉</div><div class="intro-title">No mistakes to review</div></div>');
    ui.feedback('<span class="muted">Everything is clean — well done!</span>');
    setTimeout(() => !this.ended && this.closePart(), 1800);
  }

  exerciseEnded(record, kind) {
    const p = this.part;
    if (!p) return;
    if (p.runningSince) p.used += performance.now() - p.runningSince;
    p.runningSince = 0;
    this.ex = null;
    if (record) { p.rounds += record.rounds; p.correct += record.correct; }
    if (this.paused || this.ended) return;
    // review: after rhythm retries continue with notes if time remains
    if (kind === 'review-rhythm' && p.ms - p.used > 5000 && weakNoteCount() > 0) {
      p.subStep = 1;
      return this.launchPart();
    }
    this.closePart();
  }

  closePart() {
    const p = this.part;
    this.rec.parts.push({ type: p.type, ms: Math.round(p.used), rounds: p.rounds, correct: p.correct });
    this.save();
    this.nextPart();
  }

  pause() {
    if (this.paused || this.ended) return;
    this.paused = true;
    if (this.introTimer) { clearInterval(this.introTimer); this.introTimer = 0; }
    if (this.ex) this.ex.stop(); // records the partial run; exerciseEnded() keeps the part open
    const ui = this.app.ui;
    ui.staff('<div class="intro"><div class="intro-icon">⏸</div><div class="intro-title">Paused</div></div>');
    ui.feedback('');
    ui.actions(`<button type="button" class="primary" data-act="resume">Resume</button>`, { resume: () => this.resume() });
    this.tick();
  }

  resume() {
    if (!this.paused || this.ended) return;
    this.paused = false;
    this.app.ui.actions('');
    if (this.part.ms - this.part.used <= 0) this.closePart();
    else this.launchPart();
  }

  quit() {
    if (this.ended) return;
    if (this.introTimer) clearInterval(this.introTimer);
    this.paused = true; // prevents exerciseEnded from advancing
    if (this.ex) this.ex.stop();
    const p = this.part;
    if (p && p.used > 0) this.rec.parts.push({ type: p.type, ms: Math.round(p.used), rounds: p.rounds, correct: p.correct });
    this.end(false);
  }

  complete() {
    this.end(true);
  }

  end(completed) {
    this.ended = true;
    clearInterval(this.timer);
    this.rec.completed = completed;
    this.rec.end = Date.now();
    this.save();
    this.app.sessionDone(this.rec);
  }

  save() {
    this.rec.end = Date.now();
    saveDailyRecord(this.rec);
  }

  // Exercise in progress gets the notes.
  handleNote(m, ts) {
    this.ex?.handleNote(m, ts);
  }
}
