// Hidden Melody: read a public-domain tune note by note; the title is revealed as you go and the
// piano plays the whole melody at the end. Mistakes break the combo (no game over).
import { makeNote, noteName, midiName, CLEF_BOTTOM } from './music.js';
import { renderStaff } from './staff.js';
import { addRun, loadGames, saveGames, saveSettings } from './store.js';
import { playNote, audio, stopAll } from './audio.js';
import { bumpWeak, getWeak as weak } from './notes-ex.js';
import { SONGS, parseSong } from './songs.js';
import { RunContext, PromptLog } from './runlog.js';

// Notes visible around the current one: fewer on narrow (portrait) screens so each note is bigger.
const lookBehind = () => (innerWidth < 600 ? 1 : 2);
const lookAhead = () => (innerWidth < 600 ? 3 : 4);
const LEVEL_ORDER = { easy: 0, medium: 1, hard: 2 };
const TIME_CHOICES = [0, 2, 3, 5, 8]; // seconds per note offered on the tune list (0 = off)

// Ledger lines needed for a note on a staff whose bottom line is `bottom` (diatonic steps).
function ledgers(s, bottom) {
  const top = bottom + 8;
  return s < bottom ? Math.floor((bottom - s) / 2) : s > top ? Math.floor((s - top) / 2) : 0;
}

/** Shift a melody by whole octaves so it sits on the given clef with as few ledger lines as possible. */
export function fitToClef(parsed, clef) {
  const shifts = clef === 'bass' ? [-3, -2, -1] : [-1, 0, 1];
  let best = null;
  for (const k of shifts) {
    const cost = parsed.reduce((a, n) => a + ledgers((n.octave + k) * 7 + n.letter, CLEF_BOTTOM[clef]), 0);
    if (!best || cost < best.cost || (cost === best.cost && Math.abs(k + (clef === 'bass' ? 2 : 0)) < Math.abs(best.k + (clef === 'bass' ? 2 : 0)))) best = { k, cost };
  }
  return parsed.map((n) => ({ ...makeNote(n.letter, n.octave + best.k, n.acc), beats: n.beats }));
}

// Deterministic letter-reveal order per song, so the mask fills in the same way every time.
function revealOrder(title, seed) {
  const idx = [...title].map((ch, i) => (/[\p{L}\p{N}]/u.test(ch) ? i : -1)).filter((i) => i >= 0);
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  for (let i = idx.length - 1; i > 0; i--) {
    h = (h * 1103515245 + 12345) >>> 0;
    const j = h % (i + 1);
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx;
}

export function maskedTitle(title, fraction, seed) {
  const order = revealOrder(title, seed);
  const shown = new Set(order.slice(0, Math.floor(order.length * Math.min(1, fraction))));
  return [...title].map((ch, i) => (/[\p{L}\p{N}]/u.test(ch) && !shown.has(i) ? '_' : ch)).join('');
}

export const stars = (acc) => (acc >= 0.95 ? 3 : acc >= 0.8 ? 2 : 1);
const starStr = (n) => '★'.repeat(n) + '☆'.repeat(3 - n);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * env: { S, ui, onEnd(record) }
 * opts: { sessionId }
 */
export class MelodyGame {
  constructor(env, opts = {}) {
    this.env = env;
    this.S = env.S;
    this.ui = env.ui;
    this.onEnd = env.onEnd;
    this.sessionId = opts.sessionId || null;
    this.clef = this.S.clef === 'bass' ? 'bass' : 'treble';
    this.timers = [];
    this.ended = false;
    this.g = null; // current game
    this.lastRecord = null;
  }

  get type() { return 'game'; }
  // The on-screen keyboard is only needed while a tune is being played (not on the list or the result).
  get needsKeyboard() { return !!this.g && !this.g.done; }

  keyboardRange() {
    if (!this.g) return this.clef === 'bass' ? [36, 59] : [60, 83];
    const mids = this.g.notes.map((n) => n.midi);
    return [Math.min(...mids), Math.max(...mids)];
  }

  start() {
    audio();
    this.showPicker();
  }

  later(fn, ms) { this.timers.push(setTimeout(fn, ms)); }
  clearTimers() { this.timers.forEach(clearTimeout); this.timers = []; }

  // ---------- song list ----------
  showPicker() {
    this.saveUnfinished();
    this.clearTimers();
    stopAll();
    this.g = null;
    const games = loadGames();
    const list = SONGS.map((s, i) => ({ s, i, rec: games[`${s.id}:${this.clef}`], anyDone: Object.keys(games).some((k) => k.startsWith(`${s.id}:`) && games[k].completed) }))
      .sort((a, b) => LEVEL_ORDER[a.s.level] - LEVEL_ORDER[b.s.level] || a.i - b.i);
    const done = list.filter((x) => x.rec?.completed).length;
    this.ui.score({ label: `🎵 ${done} / ${SONGS.length} tunes`, ok: 0, bad: 0, streak: null });
    this.ui.timer(null);
    const rows = list.map(({ s, i, rec, anyDone }) => `
      <button type="button" class="song" data-act="song" data-id="${s.id}">
        <span class="song-name">${anyDone ? esc(s.title) : `Mystery tune #${i + 1}`}</span>
        <span class="song-meta"><span class="lvl lvl-${s.level}">${s.level}</span> ${parseSong(s).length} notes${anyDone ? ` · ${esc(s.by)}` : ''}</span>
        <span class="song-score">${rec?.completed ? `<b class="stars">${starStr(rec.stars)}</b><small>best ${rec.best}</small>` : '<small>not played</small>'}</span>
      </button>`).join('');
    this.ui.staff(`<div class="picker">
      <div class="picker-head">
        <div><b>Hidden Melody</b><span class="muted"> · read the notes, discover the tune</span></div>
        <div class="seg small clef-seg">
          <button type="button" data-act="clef" data-clef="treble" class="${this.clef === 'treble' ? 'on' : ''}">𝄞 Treble</button>
          <button type="button" data-act="clef" data-clef="bass" class="${this.clef === 'bass' ? 'on' : ''}">𝄢 Bass</button>
        </div>
      </div>
      <div class="picker-time"><span>⏱ Time per note</span>
        <div class="seg small clef-seg">${[...new Set([...TIME_CHOICES, this.timeLimit])].sort((a, b) => a - b).map((v) =>
          `<button type="button" data-act="tl" data-v="${v}" class="${v === this.timeLimit ? 'on' : ''}">${v ? v + ' s' : 'off'}</button>`).join('')}</div>
      </div>
      <div class="song-list">${rows}</div>
    </div>`);
    this.ui.feedback('');
    this.ui.relayout?.();
    this.ui.actions(`<button type="button" class="small primary" data-act="random">🎲 Surprise me</button>`, {
      song: (el) => this.startSong(el.dataset.id),
      clef: (el) => { this.clef = el.dataset.clef; this.showPicker(); },
      tl: (el) => {
        (this.S.game ||= {}).timeLimit = Number(el.dataset.v);
        saveSettings(this.S);
        this.ui.settingsChanged?.();
        this.showPicker();
      },
      random: () => {
        const notDone = list.filter((x) => !x.rec?.completed);
        const pool = notDone.length ? notDone : list;
        this.startSong(pool[Math.floor(Math.random() * pool.length)].s.id);
      },
    });
  }

  // ---------- playing ----------
  startSong(id) {
    const song = SONGS.find((s) => s.id === id);
    const parsed = parseSong(song);
    const notes = fitToClef(parsed, this.clef);
    const ctx = new RunContext(this.env, 'game'); // every tune is its own run
    this.g = {
      song, notes, i: 0, score: 0, combo: 0, bestCombo: 0, firstTry: 0, mistakes: [], wrongHere: false,
      promptAt: performance.now(), start: ctx.startMs, times: [], done: false, playing: false,
      missed: new Set(), timeouts: 0, locked: false, timeLimit: this.timeLimit, ctx,
      octaveShift: notes[0].octave - parsed[0].octave,
    };
    this.ui.relayout?.(); // keyboard range follows the tune
    this.ui.actions('');
    this.ui.feedback(`<span class="muted">Play the highlighted note${this.timeLimit ? ` · ${this.timeLimit} s per note` : ''}</span>`);
    this.draw();
    this.openNote();
    this.startNoteTimer();
  }

  // --- answer log: every tune note is one prompt ---
  openNote() {
    const g = this.g;
    const { promptId, promptSeq } = g.ctx.nextPromptId();
    g.plog = new PromptLog(g.ctx, {
      runId: g.ctx.id, runType: 'game', promptId, promptSeq, kind: 'game', clef: this.clef, notesInPrompt: 1, multiMode: 'single',
      timeLimitMs: g.timeLimit ? Math.round(g.timeLimit * 1000) : null, strictOctave: true, referenceMidi: null,
      songId: g.song.id, songNoteIndex: g.i,
    });
    g.drawnAt = performance.now();
    g.readyAt = null;
    const plog = g.plog;
    requestAnimationFrame((ts) => { if (g.plog === plog && g.readyAt == null) g.readyAt = Math.max(ts, g.drawnAt); });
  }

  logRow(event, m, correct, ts, source) {
    const g = this.g;
    const n = g.notes[g.i];
    const ready = g.readyAt ?? g.drawnAt;
    g.plog.add({
      event, noteIndex: 0, targetMidi: n.midi, targetName: noteName(n), playedMidi: m ?? null, playedName: m == null ? null : midiName(m),
      correct, timedOut: event === 'timeout', inputSource: source ?? null,
      responseMs: event === 'answer' && ts != null ? Math.round(ts - ready) : null, promptReadyMs: g.ctx.off(ready),
      earStage: null, replayCount: null, weakWeightBefore: weak()[`${this.clef}:${noteName(n)}`]?.w ?? 0,
    }, ts);
  }

  settingsInEffect() {
    const g = this.g;
    return { clef: this.clef, timePerNoteS: g.timeLimit || null, songId: g.song.id, songLevel: g.song.level, octaveShift: g.octaveShift };
  }

  get timeLimit() { return this.S.game?.timeLimit || 0; }

  // Optional time limit per note: when it runs out the note counts as missed and the game moves on.
  startNoteTimer() {
    cancelAnimationFrame(this.raf);
    const g = this.g;
    const lim = (g?.timeLimit || 0) * 1000;
    if (!g || !lim) return this.ui.timer(null);
    const i = g.i;
    const tick = () => {
      if (this.g !== g || g.done || g.i !== i || g.locked) return;
      const left = Math.max(0, lim - (performance.now() - g.promptAt));
      this.ui.timer(left / lim, left < lim * 0.25);
      if (left <= 0) return this.noteTimeout();
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  noteTimeout() {
    const g = this.g;
    const target = g.notes[g.i];
    this.logRow('timeout', null, false, performance.now(), null);
    g.plog.flush('timeout');
    g.mistakes.push({ kind: 'game', clef: this.clef, target: noteName(target), targetMidi: target.midi, played: null, playedMidi: null, t: Date.now() });
    if (!g.wrongHere) bumpWeak(this.clef, target, +2);
    this.ui.mistakesChanged?.();
    g.timeouts++;
    g.combo = 0;
    g.missed.add(g.i);
    g.locked = true;
    this.ui.timer(null);
    this.ui.kb.clearMarks();
    this.ui.kb.mark(target.midi, 'hint');
    this.ui.flash(false);
    this.ui.feedback(`<span class="bad">⏱ Time's up — it was ${noteName(target)}</span>`);
    this.draw();
    this.later(() => {
      if (this.g !== g || g.done) return;
      g.locked = false;
      g.i++;
      g.wrongHere = false;
      g.promptAt = performance.now();
      this.ui.kb.clearMarks();
      if (g.i >= g.notes.length) return this.complete();
      this.ui.feedback('');
      this.draw();
      this.openNote();
      this.startNoteTimer();
    }, 1000);
  }

  // A tune left before the end (Stop or All tunes) still counts in statistics, as an unfinished run.
  saveUnfinished() {
    const g = this.g;
    if (!g || g.done) return;
    g.plog?.flush(g.wrongHere ? 'wrong' : 'abandoned');
    if (g.i === 0 && !g.mistakes.length) { g.ctx.end(); g.done = true; return; }
    cancelAnimationFrame(this.raf);
    const avgMs = g.times.length ? Math.round(g.times.reduce((a, b) => a + b, 0) / g.times.length) : null;
    this.lastRecord = {
      id: g.start, type: 'game', partial: true, start: g.start, end: Date.now(), rounds: g.i + (g.wrongHere ? 1 : 0), correct: g.firstTry,
      avgMs, bestStreak: g.bestCombo, score: g.score, stars: 0, song: g.song.id, clef: this.clef, timeLimit: g.timeLimit, timeouts: g.timeouts,
      mistakes: g.mistakes, perClef: { [this.clef]: { n: g.i, c: g.firstTry } }, sessionId: this.sessionId,
      ...g.ctx.end(this.settingsInEffect()),
    };
    if (this.lastRecord.rounds > 0) addRun(this.lastRecord);
    g.done = true;
  }

  draw(cursor = null) {
    const g = this.g;
    const at = cursor ?? g.i;
    const size = lookBehind() + 1 + lookAhead();
    const from = Math.max(0, at - lookBehind());
    const to = Math.min(g.notes.length, from + size);
    const offset = Math.max(0, to - size);
    const win = g.notes.slice(offset, to);
    const states = win.map((_, j) => {
      const k = offset + j;
      if (cursor != null) return k === cursor ? 'current' : k < cursor ? 'hit' : 'pending';
      if (g.missed?.has(k)) return 'miss';
      if (k < g.i) return 'hit';
      if (k === g.i) return g.wrongHere ? 'miss' : 'current';
      return 'pending';
    });
    const frac = g.done ? 1 : g.i / g.notes.length;
    const title = g.done ? g.song.title : maskedTitle(g.song.title, frac * 0.85, g.song.id);
    const svg = renderStaff(this.clef, win, { mode: 'sequence', states });
    this.ui.staff(`<div class="hm">
      <div class="hm-title${g.done ? ' hm-done' : ''}">${g.done ? '🎉 ' : '🎵 '}${esc(title)}</div>
      <div class="hm-progress"><div style="width:${frac * 100}%"></div></div>
      <div class="hm-staff">${svg}</div>
    </div>`);
    this.ui.score({ label: `♪ ${Math.min(g.i + (g.done ? 0 : 1), g.notes.length)} / ${g.notes.length} · ${g.score} pts`, ok: g.firstTry, bad: g.mistakes.length, streak: g.combo });
  }

  multiplier() {
    return Math.min(3, 1 + 0.5 * Math.floor(this.g.combo / 5));
  }

  handleNote(m, ts = performance.now(), source = null) {
    const g = this.g;
    if (!g || g.done || g.locked) return;
    const target = g.notes[g.i];
    const kb = this.ui.kb;
    kb.clearMarks();
    if (m === target.midi) {
      this.logRow('answer', m, true, ts, source);
      g.plog.flush(g.wrongHere ? 'wrong' : 'correct');
      const ms = performance.now() - g.promptAt;
      const firstTry = !g.wrongHere;
      if (firstTry) {
        g.firstTry++;
        g.combo++;
        g.bestCombo = Math.max(g.bestCombo, g.combo);
        g.times.push(ms);
        bumpWeak(this.clef, target, -1);
      }
      const mult = this.multiplier();
      const speed = ms < 1200 ? 5 : ms < 2500 ? 2 : 0;
      const pts = firstTry ? Math.round(10 * mult + speed) : 2;
      g.score += pts;
      kb.mark(m, 'good');
      g.i++;
      g.wrongHere = false;
      g.promptAt = performance.now();
      if (g.i >= g.notes.length) return this.complete();
      this.openNote();
      this.startNoteTimer();
      this.ui.feedback(firstTry
        ? `<span class="ok">+${pts}</span>${mult > 1 ? ` <span class="combo">combo ×${mult}</span>` : ''}${speed === 5 ? ' <span class="muted">⚡</span>' : ''}`
        : '<span class="muted">Got it — keep going</span>');
      this.draw();
      return;
    }
    // wrong key: combo breaks, stay on this note
    kb.mark(m, 'bad');
    this.logRow('answer', m, false, ts, source);
    // Every wrong key is recorded for statistics; the note's weak weight goes up once per note.
    g.mistakes.push({ kind: 'game', clef: this.clef, target: noteName(target), targetMidi: target.midi, played: midiName(m), playedMidi: m, t: Date.now() });
    if (!g.wrongHere) bumpWeak(this.clef, target, +2);
    this.ui.mistakesChanged?.();
    g.wrongHere = true;
    g.combo = 0;
    this.ui.flash(false);
    this.ui.feedback(`<span class="bad">✗ ${midiName(m)} — combo lost. Try again</span>`);
    this.draw();
  }

  complete() {
    const g = this.g;
    g.done = true;
    cancelAnimationFrame(this.raf);
    this.ui.timer(null);
    const acc = g.firstTry / g.notes.length;
    const st = stars(acc);
    const games = loadGames();
    const key = `${g.song.id}:${this.clef}`;
    const prev = games[key];
    const isBest = !prev || g.score > prev.best;
    games[key] = {
      completed: true, plays: (prev?.plays || 0) + 1, best: Math.max(prev?.best || 0, g.score),
      stars: Math.max(prev?.stars || 0, st), bestCombo: Math.max(prev?.bestCombo || 0, g.bestCombo), last: Date.now(),
    };
    saveGames(games);
    const avgMs = g.times.length ? Math.round(g.times.reduce((a, b) => a + b, 0) / g.times.length) : null;
    this.lastRecord = {
      id: g.start, type: 'game', start: g.start, end: Date.now(), rounds: g.notes.length, correct: g.firstTry,
      avgMs, bestStreak: g.bestCombo, score: g.score, stars: st, song: g.song.id, clef: this.clef, timeLimit: g.timeLimit, timeouts: g.timeouts,
      mistakes: g.mistakes, perClef: { [this.clef]: { n: g.notes.length, c: g.firstTry } }, sessionId: this.sessionId,
      ...g.ctx.end(this.settingsInEffect()),
    };
    addRun(this.lastRecord);
    this.ui.relayout?.(); // hide the keyboard on the result screen
    this.ui.flash(true);
    this.draw();
    this.ui.feedback(`<div class="hm-result"><b>${esc(g.song.title)}</b> <span class="muted">· ${esc(g.song.by)}</span><br>
      <span class="stars big-stars">${starStr(st)}</span> ${g.score} pts${isBest && prev ? ' · <b>new best!</b>' : ''} · ${Math.round(acc * 100)}% first try · best combo ${g.bestCombo}${g.timeouts ? ` · ${g.timeouts} timed out` : ''}</div>`);
    this.ui.actions(`
      <button type="button" class="small" data-act="listen">▶ Listen again</button>
      <button type="button" class="small primary" data-act="next">Next tune</button>
      <button type="button" class="small ghost" data-act="list">All tunes</button>`, {
      listen: () => this.playback(),
      next: () => {
        const games2 = loadGames();
        const idx = SONGS.findIndex((s) => s.id === g.song.id);
        const order = [...SONGS.slice(idx + 1), ...SONGS.slice(0, idx + 1)];
        const nxt = order.find((s) => !games2[`${s.id}:${this.clef}`]?.completed) || order[0];
        this.startSong(nxt.id);
      },
      list: () => this.showPicker(),
    });
    this.later(() => this.playback(), 700);
  }

  // Play the whole melody in rhythm (on the piano when connected) while the staff follows along.
  playback() {
    const g = this.g;
    if (!g || g.playing) return;
    g.playing = true;
    const beat = 60000 / g.song.bpm;
    const c = audio();
    let t = 0;
    g.notes.forEach((n, k) => {
      const when = (c ? c.currentTime + 0.1 : 0) + t / 1000;
      playNote(n.midi, when, Math.max(0.25, (n.beats * beat) / 1000) * 0.95, 0.32);
      this.later(() => this.draw(k), t + 100);
      t += n.beats * beat;
    });
    this.later(() => { g.playing = false; this.draw(); }, t + 300);
  }

  stopAfterCurrent() { this.stop(); }

  stop() {
    if (this.ended) return this.lastRecord;
    this.ended = true;
    this.saveUnfinished();
    cancelAnimationFrame(this.raf);
    this.clearTimers();
    stopAll();
    this.ui.actions('');
    this.onEnd?.(this.lastRecord);
    return this.lastRecord;
  }
}

