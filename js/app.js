// App shell: navigation, piano connection, settings, practice runs, daily session and progress view.
import { noteName, midiName, makeNote } from './music.js';
import { loadSettings, saveSettings, loadRuns, loadDaily, loadWeakRhythms, exportAll, importAll, resetHistory, loadLadder, saveLadder } from './store.js';
import { LadderExercise, LADDER_CELLS, cellState, mastered } from './ladder.js';
import { MidiHub } from './midi.js';
import { VirtualKeyboard } from './keyboard.js';
import { playNote, unlockAudio, setSoundSink, setSoundShift, audioInfo } from './audio.js';
import { setStorageErrorHandler, storageStatus, onDataChange, getDataVersion } from './log.js';
import { buildAiExport } from './ai-export.js';
import { initRecorder } from './recorder-ui.js';
import { initSongs } from './songs-ui.js';
import { NotesExercise, reloadWeak, getWeak, weakNoteCount } from './notes-ex.js';
import { RhythmExercise, LatencyCalibration, SoundShiftCalibration, weakRhythmCount } from './rhythm-ex.js';
import { MelodyGame } from './game-ex.js';
import { DailySession, PART_LABEL, PART_ICON } from './session.js';
import { aggregate, summary, periodStarts, chartSvg, fmtSec, filterRuns, dailyStreak, doneToday, heat, heatSvg } from './stats.js';
import { coachTips } from './coach.js';
import { RUNNING_VERSION, CHANGELOG, watchForUpdates, justUpdatedFrom, changelogHtml } from './updates.js';

const $ = (s) => document.querySelector(s);
const S = loadSettings();
const midi = new MidiHub();
setSoundShift(() => S.rhythm.soundShift || 0);

let activeEx = null; // exercise receiving notes
let session = null; // DailySession while running
let freeRun = false; // a single exercise started with Start / Retry mistakes
let freeStop = false; // user pressed Stop (do not chain to the next review step)
let wakeLock = null;
let recorder = null; // music recorder (Record tab)
let songsUi = null; // Songs tab

// ---------- UI facade used by exercises ----------
const kb = new VirtualKeyboard($('#keyboard'), (m, ts, source) => {
  if (S.sound && !(activeEx && activeEx.type === 'rhythm')) playNote(m, 0, 1.0, 0.3);
  routeNote(m, ts, source);
});

const ui = {
  kb,
  staff: (html) => { $('#staff').innerHTML = html; },
  feedback: (html) => { $('#feedback').innerHTML = html; },
  // Buttons with data-act anywhere on the paper (staff area or actions row) call handlers[act](button).
  actions(html, handlers = {}) {
    $('#actions').innerHTML = html;
    $('#paper').onclick = (e) => {
      const b = e.target.closest('[data-act]');
      if (b) handlers[b.dataset.act]?.(b);
    };
  },
  relayout: () => setupInputs(activeEx),
  settingsChanged: () => settingsToForm(),
  score({ label, ok, bad, streak }) {
    $('#sbRound').textContent = label;
    $('#sbOk').textContent = ok;
    $('#sbBad').textContent = bad;
    $('#sbStreakWrap').hidden = streak == null;
    if (streak != null) $('#sbStreak').textContent = streak;
  },
  timer(frac, low = false) {
    const f = $('#timerFill');
    f.style.width = frac == null ? '0%' : `${frac * 100}%`;
    f.classList.toggle('low', !!low);
  },
  flash(ok) {
    const p = $('#paper');
    p.classList.remove('flash-ok', 'flash-bad');
    void p.offsetWidth;
    p.classList.add(ok ? 'flash-ok' : 'flash-bad');
  },
  mistakesChanged: () => updateMistakeBadge(),
  // Recorded on every run (see runlog.js).
  runInfo: () => ({
    playerName: (S.playerName || '').trim() || null,
    appVersion: RUNNING_VERSION,
    audio: { output: soundsOnPiano() ? 'piano' : 'phone', ...audioInfo() },
  }),
  latencyInfo: () => ({ key: latencyKey(), ms: S.rhythm[latencyKey()] || 0, soundsOnPiano: soundsOnPiano() }),
};

function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), ms);
}

// source: 'ble' | 'web-midi' | 'onscreen-key' | 'tap-pad' (ts is the input event's own performance.now() timestamp)
function routeNote(m, ts = performance.now(), source = null) {
  if (activeEx) return activeEx.handleNote(m, ts, source);
  kb.clearMarks();
  kb.mark(m, 'hint');
  if (!session) ui.feedback(`<span class="muted">You played ${midiName(m)}</span>`);
}

// ---------- launching exercises ----------
function launch(kind, opts, onEnd) {
  const env = { S, ui, onEnd: (rec) => { if (activeEx === ex) activeEx = null; onEnd?.(rec); } };
  let ex;
  if (kind === 'sight' || kind === 'ear') ex = new NotesExercise(env, { mode: kind, ...opts });
  else if (kind === 'review-notes') ex = new NotesExercise(env, { mode: 'review', ...opts });
  else if (kind === 'rhythm') ex = new RhythmExercise(env, opts);
  else if (kind === 'review-rhythm') ex = new RhythmExercise(env, { ...opts, review: true });
  else if (kind === 'ladder') ex = new LadderExercise(env, opts);
  else if (kind === 'calibrate') ex = new LatencyCalibration(env);
  else if (kind === 'calibrate-shift') ex = new SoundShiftCalibration(env);
  else if (kind === 'game') ex = new MelodyGame(env, opts);
  activeEx = ex;
  $('#rhPause').textContent = '⏸ Pause';
  $('#rhLoop').setAttribute('aria-pressed', 'false');
  setupInputs(ex);
  ui.actions(''); // no buttons left over from the previous result (e.g. "Retry this rhythm")
  ex.start();
  return ex;
}

function setupInputs(ex) {
  const rhythmish = ex && (ex.type === 'rhythm' || ex.type === 'calibration');
  if (ex && !rhythmish) {
    const r = ex.keyboardRange();
    if (r) kb.build(Math.floor(r[0] / 12) * 12, Math.floor(r[1] / 12) * 12 + 11);
  }
  const noPiano = !midi.connected;
  $('#rhythmBar').hidden = !(ex && ex.type === 'rhythm');
  $('#rhPause').hidden = !!session; // daily practice has its own Pause
  $('#tapPad').hidden = !(rhythmish && (noPiano || S.alwaysKeyboard));
  const kbNeeded = ex?.needsKeyboard ?? true;
  $('#keyboardWrap').hidden = rhythmish || !kbNeeded || !(noPiano || S.alwaysKeyboard);
}

function defaultKeyboard() {
  const lo = S.clef === 'bass' ? S.bass.lo : S.clef === 'mixed' ? Math.min(S.bass.lo, S.treble.lo) : S.treble.lo;
  const hi = S.clef === 'bass' ? S.bass.hi : S.clef === 'mixed' ? Math.max(S.bass.hi, S.treble.hi) : S.treble.hi;
  kb.build((lo + 1) * 12, (hi + 1) * 12 + 11);
}

function setRunning(on) {
  // Focus mode: while an exercise runs, only the music, a thin status line and the keyboard are shown.
  document.body.classList.toggle('running', on);
  $('#focusStop').hidden = !on || !!session;
  $('#home').hidden = on;
  // The player can't be changed mid-run; the name stays visible in the status line.
  $('#playerName').disabled = on;
  const pn = (S.playerName || '').trim();
  $('#sbPlayer').hidden = !on || !pn;
  $('#sbPlayer').textContent = pn ? `👤 ${pn}` : '';
  $('#runControls').hidden = !on || !!session;
  $('#sessionBar').hidden = !session;
  updateWakeLock();
  if (!on) {
    activeEx = null;
    setupInputs(null);
    ui.timer(null);
    ui.actions('');
    ui.score({ label: 'Ready', ok: 0, bad: 0, streak: null });
    renderHome();
  }
}

function selectedExercise() {
  return document.querySelector('[name=ex]:checked').value;
}

function startFree(kind) {
  unlockAudio();
  freeRun = true;
  setRunning(true);
  const rounds = kind === 'rhythm' ? (S.rounds === 0 ? 0 : 10) : S.rounds;
  launch(kind, { rounds }, (rec) => endFree(rec));
}

function startRetryMistakes() {
  reloadWeak();
  const notes = weakNoteCount(), rhythms = weakRhythmCount();
  if (!notes && !rhythms) return toast('No mistakes to retry 🎉');
  unlockAudio();
  freeRun = true;
  setRunning(true);
  const notesPart = () => launch('review-notes', { rounds: Math.min(30, Math.max(12, notes * 4)) }, (rec) => endFree(rec));
  if (rhythms) launch('review-rhythm', { maxWeak: 5 }, (rec) => (freeRun && !freeStop && notes ? notesPart() : endFree(rec)));
  else notesPart();
}

function endFree(rec) {
  if (!freeRun) return;
  freeRun = false;
  freeStop = false;
  setRunning(false);
  showRunSummary(rec);
}

function stopFree() {
  const ex = activeEx;
  freeStop = true;
  if (ex) ex.stop(); // triggers endFree via onEnd
  else endFree(null);
}

function showRunSummary(r) {
  ui.staff('');
  if (!r || !r.rounds) return ui.feedback('Run stopped.');
  const pct = Math.round((100 * r.correct) / r.rounds);
  let detail;
  if (r.type === 'game') {
    detail = r.partial
      ? `Unfinished tune · ${r.score} pts · ${r.correct} of ${r.rounds} notes first try`
      : `Last tune: ${'★'.repeat(r.stars)}${'☆'.repeat(3 - r.stars)} · ${r.score} pts · ${r.correct} of ${r.rounds} notes first try`;
  } else if (r.rhythm) {
    const tend = r.meanErr == null ? '' : ` · timing ${Math.round(Math.abs(r.meanErr))} ms ${r.meanErr > 0 ? 'late' : 'early'}`;
    detail = `${r.correct} of ${r.rounds} patterns clean · avg score ${Math.round(r.avgScore || 0)}%${tend}`;
    if (r.ladderNote) detail += `<div>${r.ladderNote}</div>`;
  } else {
    detail = `${r.correct} of ${r.rounds} correct · avg ${fmtSec(r.avgMs)} · best streak ${r.bestStreak}`;
  }
  ui.feedback(`<div class="result"><div class="big">${pct}%</div>${detail}
    ${r.mistakes?.length ? `<div class="muted">${r.mistakes.length} mistake(s) saved for retry.</div>` : ''}</div>`);
  // offer to retry just this run's mistakes (the general "Retry mistakes" covers all saved ones)
  const n = r.retryItems?.length || r.retryPatterns?.length || 0;
  if (n) {
    const what = r.retryPatterns?.length ? (n === 1 ? 'rhythm' : 'rhythms') : (n === 1 ? 'note' : 'notes');
    ui.actions(`<button type="button" class="primary" data-act="retryRun">🔁 Retry ${n === 1 ? `this ${what}` : `these ${n} ${what}`}</button>`, { retryRun: () => startRetryRun(r) });
  }
}

// Review of one run's mistakes, mixed with ordinary prompts like the general review.
function startRetryRun(rec) {
  if (activeEx || session) return;
  unlockAudio();
  reloadWeak();
  freeRun = true;
  setRunning(true);
  if (rec.retryPatterns?.length) launch('review-rhythm', { patterns: rec.retryPatterns }, (r) => endFree(r));
  else launch('review-notes', { only: rec.retryItems, rounds: Math.min(60, 4 + rec.retryItems.length * 8) }, (r) => endFree(r));
}

// ---------- daily session ----------
function startDaily() {
  if (session) return;
  const D = S.daily;
  if (!(D.sight + D.ear + D.rhythm + D.review)) return toast('Set some minutes for the daily practice in Settings');
  unlockAudio();
  reloadWeak();
  session = new DailySession({
    S, ui, launch,
    showSessionBar(st) {
      $('#sbPart').textContent = `${st.icon} ${st.label} · ${st.step}`;
      $('#sbLeft').textContent = st.left;
      $('#sbProg').style.width = `${Math.min(100, st.progress * 100)}%`;
      $('#pauseBtn').textContent = st.paused ? 'Resume' : 'Pause';
    },
    sessionDone(rec) {
      session = null;
      setRunning(false);
      showDailySummary(rec);
    },
  });
  setRunning(true);
  session.start();
}

function showDailySummary(rec) {
  const streak = dailyStreak(loadDaily());
  const rows = rec.parts.map((p) => {
    const pct = p.rounds ? Math.round((100 * p.correct) / p.rounds) + '%' : '–';
    return `<tr><td>${PART_ICON[p.type]} ${PART_LABEL[p.type]}</td><td>${Math.round(p.ms / 60000)} min</td><td>${p.correct}/${p.rounds}</td><td>${pct}</td></tr>`;
  }).join('');
  ui.staff(`<div class="intro"><div class="intro-icon">${rec.completed ? '🏆' : '👋'}</div>
    <div class="intro-title">${rec.completed ? 'Daily practice complete!' : 'Session ended early'}</div>
    ${rec.completed ? `<div class="muted">Streak: ${streak} day${streak === 1 ? '' : 's'}</div>` : ''}</div>`);
  ui.feedback(rows ? `<table class="summary"><tbody>${rows}</tbody></table>` : '');
}

// ---------- sliders: change only on a deliberate sideways drag ----------
// On a phone, scrolling the page with a finger on a slider (or a stray tap on its track) used to change the
// value, e.g. a daily part silently set to 0. Vertical moves now scroll the page (touch-action: pan-y), and
// a touch that did not drag sideways puts the value back.
{
  let touch = null;
  document.addEventListener('pointerdown', (e) => {
    const el = e.target;
    if (e.pointerType !== 'touch' || !(el instanceof HTMLInputElement) || el.type !== 'range') return;
    touch = { el, value: el.value, x: e.clientX, y: e.clientY, dx: 0 };
  }, true);
  document.addEventListener('pointermove', (e) => {
    if (touch && e.pointerType === 'touch') touch.dx = Math.max(touch.dx, Math.abs(e.clientX - touch.x));
  }, true);
  const settle = (e) => {
    if (!touch || e.pointerType !== 'touch') return;
    const t = touch;
    touch = null;
    if (t.dx < 12 && t.el.value !== t.value) {
      t.el.value = t.value;
      t.el.dispatchEvent(new Event('input', { bubbles: true }));
      t.el.dispatchEvent(new Event('change', { bubbles: true }));
    }
  };
  document.addEventListener('pointerup', settle, true);
  document.addEventListener('pointercancel', settle, true);
}

// ---------- home ----------
function renderHome() {
  const D = S.daily;
  const total = D.sight + D.ear + D.rhythm + D.review;
  // minutes per part; a part set to 0 is shown as off, so a skipped part is easy to spot
  const keys = ['sight', 'ear', 'rhythm', 'review'];
  const on = keys.filter((k) => D[k] > 0).map((k) => `${PART_ICON[k]} ${D[k]}`);
  const off = keys.filter((k) => !(D[k] > 0)).map((k) => `${PART_ICON[k]} off`);
  $('#dailySub').textContent = [`${total} min`, ...on, ...off].join(' · ');
  const daily = loadDaily();
  const streak = dailyStreak(daily);
  $('#dailyStatus').innerHTML = doneToday(daily)
    ? `<b>✓ Done today</b><small>🔥 ${streak}-day streak</small>`
    : `<b>Start ▶</b><small>${streak ? `🔥 ${streak}-day streak` : 'Build a streak'}</small>`;
  renderLadder();
  updateMistakeBadge();
}

function renderLadder() {
  const all = loadLadder();
  $('#ladderPanel').hidden = selectedExercise() !== 'ladder';
  $('#ladderCell').innerHTML = LADDER_CELLS.map((c) => {
    const st = cellState(all, c.id);
    return `<option value="${c.id}">${mastered(st) ? '★ ' : ''}${c.say} · ${st.bpm} BPM</option>`;
  }).join('');
  $('#ladderCell').value = all.cell || LADDER_CELLS[0].id;
}
document.querySelectorAll('[name=ex]').forEach((r) => r.addEventListener('change', renderLadder));
$('#ladderCell').addEventListener('change', (e) => saveLadder({ ...loadLadder(), cell: e.target.value }));

function updateMistakeBadge() {
  $('#mistakeCount').textContent = weakNoteCount() + weakRhythmCount();
}

// ---------- connection ----------
// All app sounds play on the piano itself when it is connected (and the setting is on):
// notes as piano notes; metronome clicks and the rhythm demo either as high piano notes or as GM drums (channel 10).
const soundsOnPiano = () => S.pianoSound && midi.canOutput;
const CLICK_NOTES = {
  piano: { accent: 96, beat: 91, tick: 72, ch: 0 }, // C7 / G6 clicks, C5 for the rhythm demo
  drums: { accent: 34, beat: 33, tick: 76, ch: 9 }, // GM2 metronome bell / click, hi wood block
};
setSoundSink(
  (ev) => {
    if (!soundsOnPiano()) return false;
    const base = S.pianoVelocity;
    if (ev.kind === 'note') {
      midi.sendNote(ev.midi, base * Math.min(1.3, ev.vol / 0.32), ev.at, ev.durMs);
    } else {
      const map = CLICK_NOTES[S.rhythm.clickSound] || CLICK_NOTES.piano;
      const note = ev.kind === 'tick' ? map.tick : ev.accent ? map.accent : map.beat;
      const vel = base * Math.min(1.3, ev.vol / 0.5) * (ev.kind === 'click' ? (ev.accent ? 1.1 : 0.85) : 1);
      midi.sendNote(note, vel, ev.at, ev.durMs, map.ch);
    }
    return true;
  },
  () => midi.allNotesOff(),
);

// Input latency differs between phone sounds and piano sounds (Bluetooth adds delay both ways),
// so each sound path has its own calibration.
const latencyKey = () => (soundsOnPiano() ? 'latencyPiano' : 'latency');
ui.latency = () => S.rhythm[latencyKey()] || 0;

midi.addEventListener('status', (e) => {
  const { connected, names } = e.detail;
  const pill = $('#connStatus');
  pill.classList.toggle('on', connected);
  pill.querySelector('span').textContent = connected ? names.join(', ') : 'No piano';
  setupInputs(activeEx);
  refreshSettingsUi();
});
midi.addEventListener('note', (e) => routeNote(e.detail.midi, e.detail.ts, e.detail.source));

$('#btBtn').addEventListener('click', async () => {
  try {
    await midi.connectBluetooth();
    toast('Piano connected via Bluetooth 🎹');
  } catch (err) {
    if (err.name !== 'NotFoundError') toast(err.message || String(err), 5000);
  }
});
$('#midiBtn').addEventListener('click', async () => {
  try {
    const ok = await midi.connectWebMidi();
    toast(ok ? 'MIDI input ready 🎹' : 'MIDI enabled, but no input device found. Use Bluetooth instead.', 4500);
  } catch (err) {
    toast(err.message || String(err), 5000);
  }
});

// Tap pad for rhythm without a piano.
$('#tapPad').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  $('#tapPad').classList.add('down');
  setTimeout(() => $('#tapPad').classList.remove('down'), 90);
  routeNote(60, e.timeStamp, 'tap-pad');
});

// ---------- keep the screen on ----------
async function updateWakeLock() {
  const want = (S.keepAwake || session || freeRun || recorder?.isRecording) && document.visibilityState === 'visible';
  try {
    if (want && !wakeLock && navigator.wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!want && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch { /* not allowed right now (e.g. battery saver) */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && session && !session.paused) session.pause();
  updateWakeLock();
});
// Some browsers only grant the lock after a user gesture.
document.addEventListener('pointerdown', () => { if (!wakeLock) updateWakeLock(); }, { passive: true });

// ---------- practice controls ----------
$('#startBtn').addEventListener('click', () => startFree(selectedExercise()));
$('#mistakesBtn').addEventListener('click', startRetryMistakes);
$('#stopBtn').addEventListener('click', stopFree);
$('#focusStop').addEventListener('click', stopFree);
$('#dailyBtn').addEventListener('click', startDaily);
$('#pauseBtn').addEventListener('click', () => (session?.paused ? session.resume() : session?.pause()));
$('#quitBtn').addEventListener('click', () => {
  if (session && confirm('End today\'s practice now? It will not count as complete.')) session.quit();
});

// ---------- rhythm: pause / retry / loop ----------
const rhythmEx = () => (activeEx?.type === 'rhythm' ? activeEx : null);
const showPause = () => { $('#rhPause').textContent = rhythmEx()?.paused ? '▶ Resume' : '⏸ Pause'; };
$('#rhPause').addEventListener('click', () => {
  const ex = rhythmEx();
  if (!ex) return;
  if (ex.paused) ex.resume(); else ex.pause();
  showPause();
});
$('#rhRetry').addEventListener('click', () => { rhythmEx()?.retry(); showPause(); });
$('#rhLoop').addEventListener('click', () => {
  const ex = rhythmEx();
  if (ex) $('#rhLoop').setAttribute('aria-pressed', String(ex.toggleLoop()));
});

// ---------- settings ----------
const form = $('#settingsForm');
const getPath = (o, p) => p.split('.').reduce((a, k) => a?.[k], o);
function setPath(o, p, v) {
  const ks = p.split('.');
  const last = ks.pop();
  ks.reduce((a, k) => a[k], o)[last] = v;
}

function fillOctaveSelects() {
  for (const sel of form.querySelectorAll('select.oct')) {
    sel.innerHTML = [1, 2, 3, 4, 5, 6, 7].map((o) => `<option value="${o}">${o} (C${o}–B${o})</option>`).join('');
  }
}

function settingsToForm() {
  for (const el of form.elements) {
    if (!el.name) continue;
    const v = getPath(S, el.name);
    if (v === undefined) continue;
    if (el.type === 'checkbox') el.checked = !!v;
    else if (el.type === 'radio') el.checked = String(v) === el.value;
    else el.value = v;
  }
  refreshSettingsUi();
}

function refreshSettingsUi() {
  for (const o of form.querySelectorAll('output[data-for]')) {
    const v = getPath(S, o.dataset.for);
    const f = o.dataset.fmt;
    o.textContent = f === 'sec' ? (v > 0 ? `${v} s` : 'no limit') : f === 'min' ? `${v} min` : f === 'bpm' ? `${v} BPM` : f === 'ms' ? `${v || 0} ms` : v;
  }
  const D = S.daily;
  $('#dailyTotal').textContent = `${D.sight + D.ear + D.rhythm + D.review} min`;
  for (const row of form.querySelectorAll('.range-row[data-clef]')) row.hidden = S.clef !== 'mixed' && row.dataset.clef !== S.clef;
  form.querySelectorAll('[name=multiMode]').forEach((r) => (r.disabled = S.notesCount < 2));
  form.querySelectorAll('[name="ear.multiMode"]').forEach((r) => (r.disabled = S.ear.notesCount < 2));
  $('#latencyOut').textContent = `phone ${S.rhythm.latency || 0} ms · piano ${S.rhythm.latencyPiano || 0} ms`;
}

form.addEventListener('input', (e) => {
  const el = e.target;
  if (!el.name) return;
  let v = el.type === 'checkbox' ? el.checked : el.value;
  if (typeof v === 'string' && v !== '' && !isNaN(v)) v = Number(v);
  if (!settingsPending()) settingsBefore = JSON.parse(JSON.stringify(S)); // first change of an editing round
  setPath(S, el.name, v);
  // keep octave ranges ordered
  for (const g of ['treble', 'bass', 'ear']) {
    if (S[g].lo > S[g].hi) {
      if (el.name === `${g}.lo`) S[g].hi = S[g].lo; else S[g].lo = S[g].hi;
      form[`${g}.lo`].value = S[g].lo;
      form[`${g}.hi`].value = S[g].hi;
    }
  }
  markSettingsPending();
  settingsEffects();
});

// Changes in the Settings form are previewed but only kept after Apply (bar at the bottom of Settings, or the
// question when leaving Settings). Discard puts back the settings from before the first change.
let settingsBefore = null;
function settingsEffects() {
  refreshSettingsUi();
  updateWakeLock();
  if (!activeEx) { setupInputs(null); defaultKeyboard(); }
  renderHome();
}
// pending while the settings differ from before the first change (a change undone by hand is not pending)
function markSettingsPending() {
  $('#settingsPending').hidden = JSON.stringify(S) === JSON.stringify(settingsBefore);
}
const settingsPending = () => settingsBefore !== null && !$('#settingsPending').hidden;
function applySettings() {
  if (!settingsPending()) return;
  saveSettings(S);
  settingsBefore = null;
  $('#settingsPending').hidden = true;
  toast('Settings applied', 1800);
}
function discardSettings() {
  if (!settingsPending()) return;
  for (const k of Object.keys(settingsBefore)) S[k] = settingsBefore[k];
  settingsBefore = null;
  $('#settingsPending').hidden = true;
  settingsToForm();
  settingsEffects();
  toast('Changes discarded', 1800);
}
$('#settingsApply').addEventListener('click', applySettings);
$('#settingsDiscard').addEventListener('click', discardSettings);

/** Ask what to do with unapplied changes; resolves 'apply' | 'discard' | 'stay'. */
function askApplySettings() {
  return new Promise((resolve) => {
    const dlg = $('#settingsDlg');
    dlg.hidden = false;
    dlg.onclick = (e) => {
      const b = e.target.closest('[data-dlg]');
      if (!b && e.target !== dlg) return;
      dlg.hidden = true;
      dlg.onclick = null;
      resolve(b ? b.dataset.dlg : 'stay');
    };
    $('#settingsDlg [data-dlg=apply]').focus();
  });
}

$('#calibrateBtn').addEventListener('click', () => {
  if (activeEx || session) return toast('Stop the current exercise first');
  applySettings();
  showView('practice');
  unlockAudio();
  freeRun = true;
  setRunning(true);
  launch('calibrate', {}, (res) => {
    freeRun = false;
    setRunning(false);
    if (res && res.latency != null) {
      const key = latencyKey();
      S.rhythm[key] = Math.max(-150, Math.min(400, res.latency));
      saveSettings(S);
      refreshSettingsUi();
      ui.staff('');
      ui.feedback(`<div class="result"><div class="big">${S.rhythm[key]} ms</div>Latency for ${key === 'latencyPiano' ? 'sounds from the piano' : 'sounds from the phone'} saved (${res.n} taps matched).</div>`);
    } else if (res) {
      ui.feedback('Not enough taps matched the clicks — try again.');
    }
  });
});
function runShiftCalibration() {
  if (activeEx || session) return toast('Stop the current exercise first');
  if (soundsOnPiano()) return toast('This sets the phone sounds. Turn off "Play the app\'s notes on the piano" (or disconnect the piano) first', 5000);
  applySettings();
  showView('practice');
  unlockAudio();
  freeRun = true;
  setRunning(true);
  launch('calibrate-shift', {}, (res) => {
    freeRun = false;
    setRunning(false);
    ui.actions('');
    if (!res) { ui.staff(''); ui.feedback(''); return; }
    const buttons = '<button type="button" class="primary" data-act="again">↻ Run again</button><button type="button" class="ghost" data-act="back">⚙️ Back to Settings</button>';
    const handlers = { again: runShiftCalibration, back: () => showView('settings') };
    const early = res.early ? `<p class="hint">${res.early} tap${res.early > 1 ? 's' : ''} before the “TAP” prompt ${res.early > 1 ? 'were' : 'was'} ignored.</p>` : '';
    if (!res.ok) {
      ui.staff(`<div class="result"><div class="big">Not changed</div><p>Your setting stays at <b>${res.current} ms</b>. Why:</p><ul class="cal-problems">${res.problems.map((t) => `<li>${t}</li>`).join('')}</ul>${early}</div>`);
      ui.feedback(`<span class="muted">Taps: ${res.tapsVis} on flashes, ${res.tapsSnd} on clicks</span>`);
      ui.actions(buttons.replace('Run again', 'Try again'), handlers);
      return;
    }
    S.rhythm.soundShift = res.shift;
    saveSettings(S);
    settingsToForm();
    const late = (n) => `${Math.abs(n)} ms ${n >= 0 ? 'late' : 'early'}`;
    const heard = res.residual >= 0 ? `${res.residual} ms after` : `${-res.residual} ms before`;
    const note = res.clamped === 'low' ? '<p class="hint">0 is the lowest setting, the click may still be heard early.</p>'
      : res.clamped === 'high' ? '<p class="hint">400 ms is the highest setting; the real delay may be larger.</p>' : '';
    const verdict = res.shift === res.current ? 'Already lined up, no change needed.' : `The click was heard ${heard} the flash, so it now plays ${Math.abs(res.shift - res.current)} ms ${res.shift > res.current ? 'earlier' : 'later'}.`;
    ui.staff(`<div class="result"><div class="cal-label">Play phone sounds earlier</div><div class="big">${res.current} → ${res.shift} ms</div><p>${verdict}</p>
      <p class="hint">Flashes: you tapped ${late(res.visMs)} (${res.nVis} taps). Clicks: ${late(res.sndMs)} (${res.nSnd} taps). Saved.</p>${note}${early}</div>`);
    ui.feedback('');
    ui.actions(buttons, handlers);
    toast(`Play phone sounds earlier: ${res.current} → ${res.shift} ms`, 4000);
  });
}
$('#shiftCalBtn').addEventListener('click', runShiftCalibration);
$('#latencyResetBtn').addEventListener('click', () => {
  S.rhythm[latencyKey()] = 0;
  saveSettings(S);
  refreshSettingsUi();
});

function downloadFile(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

$('#exportBtn').addEventListener('click', async () => {
  const data = await exportAll();
  downloadFile(new Blob([JSON.stringify(data)], { type: 'application/json' }), `note-trainer-backup-${new Date().toISOString().slice(0, 10)}.json`);
});
$('#importFile').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    await importAll(JSON.parse(await f.text()));
    toast('Backup imported — reloading…');
    setTimeout(() => location.reload(), 800);
  } catch (err) {
    toast(`Import failed: ${err.message}`, 5000);
  }
  e.target.value = '';
});
$('#resetBtn').addEventListener('click', async () => {
  if (!confirm('Delete all history, mistakes and daily sessions? This cannot be undone.')) return;
  await resetHistory();
  reloadWeak();
  renderHome();
  renderStats();
  toast('History cleared');
});

// ---------- storage status & problems ----------
setStorageErrorHandler((msg, err) => {
  console.warn(msg, err);
  $('#storageText').textContent = `⚠️ ${msg}`;
  $('#storageBanner').hidden = false;
});
$('#storageDismiss').addEventListener('click', () => { $('#storageBanner').hidden = true; });

const fmtSize = (b) => (b == null ? '?' : b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(b < 10240 ? 1 : 0)} KB` : `${(b / 1048576).toFixed(1)} MB`);
let persistRequested = false;
async function renderStorageStatus(request = false) {
  const st = await storageStatus(request);
  if (request) persistRequested = true;
  const parts = [];
  if (st.persisted === true) parts.push('<span class="ok">Persistent storage: granted ✓</span> (Chrome will not clear it to free space)');
  else if (st.persisted === false) parts.push(`<span class="warn">Persistent storage: not granted</span>${persistRequested ? ' (requested; Chrome decides, installing the app to the home screen helps)' : ''}. Chrome may clear data if the phone runs very low on space; keep backups.`);
  else parts.push('<span class="warn">Persistent storage: unknown</span> (not supported by this browser)');
  if (st.usage != null) parts.push(`Using ${fmtSize(st.usage)}${st.quota ? ` of ${fmtSize(st.quota)} available` : ''}.`);
  $('#storageStatus').innerHTML = parts.join(' ');
  return st;
}

// ---------- export for AI analysis ----------
// The file is prepared in advance so the tap can open the share sheet immediately (sharing needs the tap).
let aiPrepared = null;
let aiBuildToken = null;
let aiRebuildTimer = 0;
const aiRange = () => $('#aiRange').value;
const settingsVisible = () => !$('#view-settings').hidden;

async function prepareAiExport() {
  const token = {};
  aiBuildToken = token;
  const range = aiRange();
  const version = getDataVersion();
  $('#aiExportBtn').disabled = true;
  $('#aiStatus').textContent = 'Preparing…';
  try {
    const { text, filename, counts } = await buildAiExport(range === 'all' ? null : Number(range));
    if (aiBuildToken !== token) return aiPrepared;
    const file = new File([text], filename, { type: 'text/plain' });
    aiPrepared = { version, range, file, counts };
    $('#aiStatus').textContent = `Ready: ${filename} · ${fmtSize(file.size)} · ${counts.runs} runs · ${counts.attempts} answers · ${counts.rounds} rhythm rounds`;
    $('#aiExportBtn').disabled = false;
  } catch (err) {
    $('#aiStatus').textContent = `Could not prepare the export: ${err.message || err}`;
  }
  return aiPrepared;
}

const aiIsStale = () => !aiPrepared || aiPrepared.version !== getDataVersion() || aiPrepared.range !== aiRange();
$('#aiRange').addEventListener('change', prepareAiExport);
// New practice recorded after the file was built: rebuild (right away if Settings is open, else when it opens).
onDataChange(() => {
  if (!settingsVisible()) return;
  clearTimeout(aiRebuildTimer);
  aiRebuildTimer = setTimeout(prepareAiExport, 400);
});

$('#aiExportBtn').addEventListener('click', async () => {
  let p = aiPrepared;
  if (aiIsStale()) p = await prepareAiExport(); // rare; if this delay costs the share permission we fall back to a download
  if (!p) return;
  await shareOrDownload(p.file, 'Note Trainer practice data');
});

/**
 * Open the system share sheet with one file (must be called straight from a tap, before any slow await).
 * Cancelling is not an error; if sharing is unavailable or fails, the file is downloaded and we say so.
 */
async function shareOrDownload(file, title) {
  if (navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return 'shared';
    } catch (err) {
      if (err.name === 'AbortError') return 'cancelled';
      downloadFile(file, file.name);
      toast(`Sharing didn't work (${err.name}). The file was downloaded instead: ${file.name}. Find it in Downloads.`, 7000);
      return 'downloaded';
    }
  }
  downloadFile(file, file.name);
  toast(`Sharing isn't available here. The file was downloaded: ${file.name}. Find it in Downloads.`, 7000);
  return 'downloaded';
}

// ---------- progress ----------
function renderStats() {
  const allRuns = loadRuns();
  const daily = loadDaily();
  const weak = getWeak();
  const skill = document.querySelector('[name=skill]:checked').value;
  const runs = filterRuns(allRuns, skill);

  // coach
  const tips = coachTips({ S, runs: allRuns, daily, weak, weakRhythms: loadWeakRhythms() });
  $('#coachList').innerHTML = tips.map((t, i) => `<div class="tip"><span class="tip-icon">${t.icon}</span><div>${t.text}${
    t.action ? `<div><button type="button" class="small" data-tip="${i}">${t.action.label}</button></div>` : ''}</div></div>`).join('');
  $('#coachList').onclick = (e) => {
    const b = e.target.closest('[data-tip]');
    if (!b) return;
    tips[Number(b.dataset.tip)].action.patch(S);
    saveSettings(S);
    settingsToForm();
    renderHome();
    toast('Settings updated ✓');
    b.disabled = true;
  };

  // calendar
  const streak = dailyStreak(daily);
  $('#streakText').textContent = `🔥 ${streak}-day streak · ✓ = daily done`;
  $('#heat').innerHTML = heatSvg(heat(allRuns, daily, 28));

  // tiles
  const ps = periodStarts();
  const tiles = [['Today', summary(runs, ps.today)], ['This week', summary(runs, ps.week)], ['This month', summary(runs, ps.month)]];
  $('#tiles').innerHTML = tiles.map(([label, s]) => `<div class="tile"><div class="tile-label">${label}</div>
    <div class="tile-val">${s.acc == null ? '–' : s.acc + '%'}</div>
    <div class="tile-sub">${s.prompts} prompts · ${s.minutes} min</div></div>`).join('');

  // chart
  const period = document.querySelector('[name=period]:checked').value;
  const bs = aggregate(runs, period);
  $('#chart').innerHTML = chartSvg(bs);
  const rows = bs.filter((b) => b.runs).reverse();
  $('#periodTable').innerHTML = rows.length
    ? `<table><thead><tr><th>${period === 'day' ? 'Day' : period === 'week' ? 'Week of' : 'Month'}</th><th>Runs</th><th>Prompts</th><th>Accuracy</th><th>Minutes</th></tr></thead><tbody>${
      rows.map((b) => `<tr><td>${b.label}</td><td>${b.runs}</td><td>${b.prompts}</td><td>${b.acc}%</td><td>${Math.round(b.ms / 60000)}</td></tr>`).join('')}</tbody></table>`
    : '<p class="muted">No practice in this period yet.</p>';

  // weak notes
  const weakList = Object.values(weak).filter((v) => v.w > 0)
    .filter((v) => skill === 'all' || (skill === 'ear' ? v.clef === 'ear' : skill === 'sight' ? v.clef !== 'ear' : false))
    .sort((a, b) => b.w - a.w).slice(0, 16);
  const rhythmWeak = loadWeakRhythms().filter((r) => r.w > 0);
  $('#weakList').innerHTML = (weakList.length
    ? `<div class="chips">${weakList.map((v) => `<span class="chip" title="missed ${v.misses || 0}×">${v.clef === 'ear' ? '🎧' : v.clef === 'treble' ? '𝄞' : '𝄢'} ${noteName(makeNote(v.note.letter, v.note.octave, v.note.acc))}<b>${v.w}</b></span>`).join('')}</div>`
    : skill === 'rhythm' ? '' : '<p class="muted">No weak notes right now.</p>')
    + ((skill === 'all' || skill === 'rhythm') && rhythmWeak.length ? `<p class="muted">🥁 ${rhythmWeak.length} rhythm pattern(s) waiting for a retry.</p>` : '');

  // confusions
  const since = Date.now() - 30 * 864e5;
  const conf = new Map();
  for (const r of runs) {
    if (r.start < since) continue;
    for (const m of r.mistakes || []) {
      if (m.kind === 'rhythm') continue;
      const k = `${m.kind === 'ear' ? '🎧 ' : ''}${m.target} → ${m.played ?? 'timeout'}`;
      conf.set(k, (conf.get(k) || 0) + 1);
    }
  }
  const confs = [...conf.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  $('#confList').innerHTML = confs.length
    ? `<table><thead><tr><th>Expected → played (30 days)</th><th>Times</th></tr></thead><tbody>${confs.map(([k, n]) => `<tr><td>${k}</td><td>${n}</td></tr>`).join('')}</tbody></table>`
    : '<p class="muted">No note mistakes recorded in the last 30 days.</p>';

  // recent runs
  const icon = { sight: '🎼', ear: '🎧', rhythm: '🥁', review: '🔁', game: '🎵' };
  const recent = runs.slice(-12).reverse();
  $('#runList').innerHTML = recent.length
    ? `<table><thead><tr><th>When</th><th>Exercise</th><th>Score</th><th>Detail</th></tr></thead><tbody>${recent.map((r) => {
      const d = new Date(r.start);
      const when = `${d.getDate()}.${d.getMonth() + 1}. ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      const detail = r.type === 'game' ? (r.partial ? `unfinished · ${r.score} pts` : `${'★'.repeat(r.stars || 0)} ${r.score} pts`)
        : r.rhythm
        ? (r.meanErr == null ? '' : `${Math.round(Math.abs(r.meanErr))} ms ${r.meanErr > 0 ? 'late' : 'early'}`)
        : fmtSec(r.avgMs);
      return `<tr><td>${when}${r.sessionId ? ' 📅' : ''}</td><td>${icon[r.type] || ''} ${r.type}</td><td>${r.correct}/${r.rounds}</td><td>${detail}</td></tr>`;
    }).join('')}</tbody></table>`
    : '<p class="muted">No runs yet — go practice!</p>';
}
$('#periodSeg').addEventListener('change', renderStats);
$('#skillSeg').addEventListener('change', renderStats);

// ---------- navigation ----------
let currentView = 'practice';
function showView(name) {
  if (currentView === 'settings' && name !== 'settings' && settingsPending()) {
    askApplySettings().then((choice) => {
      if (choice === 'stay') return;
      if (choice === 'apply') applySettings(); else discardSettings();
      showView(name);
    });
    return;
  }
  currentView = name;
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('active', x.dataset.view === name));
  document.querySelectorAll('.view').forEach((v) => (v.hidden = v.id !== `view-${name}`));
  if (name === 'stats') renderStats();
  if (name === 'record') recorder.show();
  if (name === 'songs') songsUi.show(); else songsUi?.hide();
  if (name === 'settings') {
    renderStorageStatus();
    if (aiIsStale()) prepareAiExport();
  }
  if (name !== 'practice') {
    if (session && !session.paused) session.pause();
    if (freeRun) stopFree();
  }
}
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));

// ---------- version & updates ----------
function showBanner(html, { label, onClick, onDismiss }) {
  $('#updateText').innerHTML = html;
  $('#updateReload').textContent = label;
  $('#updateReload').onclick = onClick;
  $('#updateDismiss').onclick = () => { $('#updateBanner').hidden = true; onDismiss?.(); };
  $('#updateBanner').hidden = false;
}

function openAbout() {
  showView('settings');
  requestAnimationFrame(() => $('#about').scrollIntoView({ behavior: 'smooth', block: 'start' }));
}

// deployed: undefined = not checked yet, null = server unreachable, else { version, changelog }
function renderAbout(deployed) {
  $('#aboutVersion').textContent = RUNNING_VERSION;
  let st = 'checking for updates…';
  if (deployed === null) st = 'could not reach the server (offline?)';
  else if (deployed) st = deployed.version === RUNNING_VERSION ? '✓ up to date' : `v${deployed.version} is available`;
  $('#updateStatus').textContent = st;
  // Include newer entries from the server so you can read what an update brings before reloading.
  const newer = deployed ? deployed.changelog.filter((e) => !CHANGELOG.some((c) => c.version === e.version)) : [];
  $('#changelog').innerHTML = changelogHtml([...newer, ...CHANGELOG]);
}

// Install the new service worker (if any) and wait until it controls the page, then reload; at most 6 s.
async function reloadToNewVersion() {
  showBanner('🔄 Loading the new version…', { label: '…', onClick: () => {} });
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) {
      await reg.update().catch(() => {});
      const sw = reg.installing || reg.waiting;
      if (sw) {
        await Promise.race([
          new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })),
          new Promise((r) => setTimeout(r, 6000)),
        ]);
      }
    }
  } catch { /* reload anyway */ }
  location.reload();
}

let dismissedUpdate = null;
function onNewerVersion(d) {
  if (dismissedUpdate === d.version) return;
  const first = d.changelog.find((e) => e.version === d.version)?.items?.[0];
  const esc = (s) => String(s).replace(/[&<>]/g, '');
  showBanner(`🔄 <b>v${esc(d.version)}</b> is available (running v${RUNNING_VERSION})${first ? `<small>${esc(first)}</small>` : ''}`, {
    label: 'Reload',
    onClick: () => {
      if ((session || freeRun) && !confirm('Reload now? The current exercise will stop.')) return;
      if (session) session.quit();
      reloadToNewVersion();
    },
    onDismiss: () => { dismissedUpdate = d.version; },
  });
}

$('#versionBadge').textContent = `v${RUNNING_VERSION}`;
$('#versionBadge').addEventListener('click', openAbout);
renderAbout(undefined);
const checkNow = watchForUpdates(onNewerVersion, renderAbout);
$('#checkUpdateBtn').addEventListener('click', () => { $('#updateStatus').textContent = 'checking…'; checkNow(); });
const updatedFrom = justUpdatedFrom();
if (updatedFrom) {
  showBanner(`✨ Updated to <b>v${RUNNING_VERSION}</b> (from v${updatedFrom})`, {
    label: 'What’s new',
    onClick: () => { $('#updateBanner').hidden = true; openAbout(); },
  });
}

// ---------- init ----------
fillOctaveSelects();
settingsToForm();
defaultKeyboard();
setRunning(false);
if (!midi.webMidiSupported) $('#midiBtn').hidden = true;
if (!midi.bluetoothSupported) $('#btBtn').title = 'Web Bluetooth needs Chrome on Android and an HTTPS address';
midi.autoInit();
updateWakeLock();
renderStorageStatus(true); // ask the browser to keep our data (persistent storage)
songsUi = initSongs({ midi, S, toast, downloadFile, soundsOnPiano: () => soundsOnPiano() });
recorder = initRecorder({
  midi, S, toast, shareOrDownload, downloadFile, appVersion: RUNNING_VERSION,
  isBusy: () => (activeEx || session ? 'Stop the current exercise first, then record.' : null),
  soundsOnPiano: () => soundsOnPiano(),
  onRecordingChange: () => {
    updateWakeLock();
    $('#recordTab').classList.toggle('recording-now', recorder.isRecording);
  },
});
$('#playerName').value = S.playerName || '';
$('#playerName').addEventListener('change', () => {
  S.playerName = $('#playerName').value.trim();
  $('#playerName').value = S.playerName;
  saveSettings(S);
});

// Debug/test hook (harmless): lets automated tests drive the app.
window.noteTrainer = { get activeEx() { return activeEx; }, get session() { return session; }, routeNote, S, midi };

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
}
