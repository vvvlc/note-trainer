// 16th-note ladder: one new one-beat rhythm at a time, mixed with quarters, counted with the syllables of
// "ko-lo-běž-ka". The tempo moves with your results and the syllable help fades as it gets faster.
import { RhythmExercise } from './rhythm-ex.js';
import { onsets } from './rhythm.js';
import { loadLadder, saveLadder } from './store.js';

export const LADDER_CELLS = [
  { id: '1.1.1.1', ev: [[1, 0], [1, 0], [1, 0], [1, 0]], say: 'ko-lo-běž-ka' },
  { id: '1.1.2', ev: [[1, 0], [1, 0], [2, 0]], say: 'ko-lo-běž' },
  { id: '2.1.1', ev: [[2, 0], [1, 0], [1, 0]], say: 'ko · běž-ka' },
  { id: '3.1', ev: [[3, 0], [1, 0]], say: 'ko · · ka' },
  { id: 'mix', ev: null, say: 'Mix: 16ths + eighths + rests' },
];
export const SYLLABLES = ['ko', 'lo', 'běž', 'ka'];
export const MIN_BPM = 40, MAX_BPM = 70;
const RUN_MS = 5 * 60e3;
const QUARTER = [[4, 0]];

export const helpFor = (bpm) => (bpm <= 50 ? 'full' : bpm <= 60 ? 'word' : 'none');
const HELP_TEXT = { full: 'all syllables', word: 'whole words', none: 'no syllables' };

export const cellState = (all, id) => ({ bpm: MIN_BPM, ok: 0, bad: 0, top: [], ...(all.cells?.[id] || {}) });
export const mastered = (st) => st.top.length >= 10 && st.top.filter(Boolean).length >= 8;

/** Next state after a round: 3 clean rounds in a row = +5 BPM, 2 failed in a row = -5 BPM. */
export function advance(st, pass) {
  const s = { ...st, ok: pass ? st.ok + 1 : 0, bad: pass ? 0 : st.bad + 1, top: st.bpm === MAX_BPM ? [...st.top, !!pass].slice(-10) : st.top };
  if (s.ok >= 3 && s.bpm < MAX_BPM) Object.assign(s, { bpm: s.bpm + 5, ok: 0 });
  if (s.bad >= 2 && s.bpm > MIN_BPM) Object.assign(s, { bpm: s.bpm - 5, bad: 0 });
  return s;
}

// Mix: what the 16ths are combined with.
const MIX_OTHER = [QUARTER, [[2, 0], [2, 0]], [[2, 1], [2, 0]], [[4, 1]]];
const pickFrom = (list, random) => list[Math.floor(random() * list.length)];

/** One 4/4 bar. Mix: two beats of any 16th rhythm, two of quarters, eighths or rests. A single rhythm: the new cell on 2 or 3 of the beats, quarters on the others. */
export function ladderPattern(cell, random = Math.random) {
  if (cell.id === 'mix') {
    const sixteenths = LADDER_CELLS.filter((c) => c.ev).map((c) => c.ev);
    const at = [0, 1, 2, 3].sort(() => random() - 0.5).slice(0, 2);
    return { beats: 4, measures: 1, cells: [0, 1, 2, 3].map((b) => ({ pos: b * 4, ev: pickFrom(at.includes(b) ? sixteenths : MIX_OTHER, random) })) };
  }
  const n = random() < 0.5 ? 2 : 3;
  const beats = [0, 1, 2, 3].sort(() => random() - 0.5).slice(0, n);
  return { beats: 4, measures: 1, cells: [0, 1, 2, 3].map((b) => ({ pos: b * 4, ev: beats.includes(b) ? cell.ev : QUARTER })) };
}

export class LadderExercise extends RhythmExercise {
  constructor(env, opts = {}) {
    super(env, { sessionId: opts.sessionId });
    this.baseS = env.S;
    const all = loadLadder();
    this.cell = LADDER_CELLS.find((c) => c.id === (opts.cell || all.cell)) || LADDER_CELLS[0];
    this.st = cellState(all, this.cell.id);
    this.startBpm = this.st.bpm;
    this.saveMistakes = false; // the ladder keeps its own progress; "Retry mistakes" is left alone
    this.roundsLimit = 0;
    this.applySettings();
  }

  // The rhythm engine reads S.rhythm; the ladder sets its own values without touching the saved settings.
  applySettings() {
    this.help = helpFor(this.st.bpm);
    this.S = { ...this.baseS, rhythm: { ...this.baseS.rhythm, bpm: this.st.bpm, level: 4, beats: 4, measures: 1,
      demo: this.help === 'full', metronome: true, cursor: this.help !== 'none' } };
  }

  pause() {
    if (this.paused) return;
    this.pausedAt = Date.now();
    super.pause();
  }

  resume() {
    if (this.paused) this.pausedMs = (this.pausedMs || 0) + Date.now() - this.pausedAt;
    super.resume();
  }

  retry() {
    if (this.paused) this.pausedMs = (this.pausedMs || 0) + Date.now() - this.pausedAt;
    super.retry();
  }

  next(again = null) {
    if (this.paused) return;
    if (!this.ended && this.run.rounds > 0 && Date.now() - this.run.start - (this.pausedMs || 0) >= RUN_MS) return this.finish();
    this.applySettings();
    super.next(again);
  }

  makePattern() { return ladderPattern(this.cell); }

  demoGap() { return 0; } // the count-in follows the demo on the very next beat, so the pulse never breaks

  syllableMode(result) { return result ? 'full' : this.help; }

  updateScore() {
    const r = this.run;
    const bpm = this.st?.bpm ?? MIN_BPM;
    this.ui.score({ label: `${bpm} BPM`, ok: r.correct, bad: r.rounds - r.correct, streak: null });
  }

  afterRound(c, r) {
    const before = this.st.bpm;
    // a repeated pattern is practice only: it doesn't move the tempo or count towards mastery
    if (!c.repeat) this.st = advance(this.st, r.pass);
    const all = loadLadder();
    saveLadder({ ...all, cell: this.cell.id, cells: { ...all.cells, [this.cell.id]: this.st } });
    const ons = onsets(c.pattern);
    const name = (i) => {
      const { pos, cell } = ons[i];
      const sixteenths = cell.ev.some(([d]) => d === 1 || d === 3);
      const syl = sixteenths ? SYLLABLES[pos % 4] : pos % 4 === 0 ? 'tá' : 'ta';
      return `${syl} (beat ${Math.floor(pos / 4) + 1})`;
    };
    const missed = r.res.map((x, i) => (x.grade === 'miss' ? name(i) : null)).filter(Boolean);
    const off = r.res.map((x, i) => (x.grade === 'ok' ? `${name(i)} ${x.err > 0 ? 'late' : 'early'}` : null)).filter(Boolean);
    const notes = c.repeat ? ['repeat: tempo unchanged'] : [];
    if (missed.length) notes.push(`missed: ${missed.slice(0, 3).join(', ')}`);
    else if (off.length) notes.push(off.slice(0, 2).join(', '));
    if (this.st.bpm !== before) notes.push(`${this.st.bpm > before ? '⬆' : '⬇'} ${this.st.bpm} BPM, ${HELP_TEXT[helpFor(this.st.bpm)]}`);
    this.updateScore();
    return notes.join(' · ');
  }

  logExtra() { return { ladderCell: this.cell.id, syllableHelp: this.help }; }

  settingsInEffect() {
    return { ...super.settingsInEffect(), ladderCell: this.cell.id, ladderStartBpm: this.startBpm, ladderEndBpm: this.st.bpm };
  }

  recordExtra() {
    return { ladder: this.cell.id, ladderNote: `🪜 ${this.cell.say} · ${this.startBpm} → ${this.st.bpm} BPM${mastered(this.st) ? ' · ★ mastered' : ''}` };
  }
}
