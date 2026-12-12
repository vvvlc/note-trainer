import { notePool, step, noteName, noteKey, midiName, midiToNote, makeNote, CLEF_LABEL } from './music.js';
import { loadSettings, saveSettings, loadRuns, addRun, loadWeak, saveWeak, exportAll, importAll, resetHistory } from './store.js';
import { MidiHub } from './midi.js';
import { renderStaff } from './staff.js';
import { VirtualKeyboard, playTone } from './keyboard.js';
import { aggregate, summary, periodStarts, chartSvg, fmtSec } from './stats.js';

const $ = (s) => document.querySelector(s);
const S = loadSettings();
let weak = loadWeak();
const midi = new MidiHub();
const kb = new VirtualKeyboard($('#keyboard'), (m) => {
  if (S.sound) playTone(m);
  handleNote(m);
});

let run = null; // active run
let prompt = null; // active prompt
let raf = 0;
let nextTimer = 0;
let wakeLock = null;

// ---------- helpers ----------
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), ms);
}

function activeClefs() {
  return S.clef === 'mixed' ? ['treble', 'bass'] : [S.clef];
}

function weightOf(clef, n) {
  return 1 + (S.focusMistakes ? (weak[noteKey(clef, n)]?.w || 0) * 3 : 0);
}

function weightedPick(items, wfn) {
  const ws = items.map(wfn);
  let r = Math.random() * ws.reduce((a, b) => a + b, 0);
  for (let i = 0; i < items.length; i++) if ((r -= ws[i]) <= 0) return items[i];
  return items[items.length - 1];
}

// Weighted shuffle (Efraimidis–Spirakis).
function weightedShuffle(items, wfn) {
  return items.map((it) => ({ it, k: Math.pow(Math.random(), 1 / wfn(it)) })).sort((a, b) => b.k - a.k).map((x) => x.it);
}

function poolsForRun() {
  const pools = {};
  if (run?.mistakesOnly) {
    for (const v of Object.values(weak)) {
      if (v.w <= 0) continue;
      (pools[v.clef] ||= []).push(makeNote(v.note.letter, v.note.octave, v.note.acc));
    }
  } else {
    for (const c of activeClefs()) pools[c] = notePool(S[c].lo, S[c].hi, S.accidentals);
  }
  return pools;
}

function weakCount() {
  return Object.values(weak).filter((v) => v.w > 0).length;
}

// ---------- prompt generation ----------
function buildPrompt() {
  const pools = run.pools;
  const clefs = Object.keys(pools);
  let clef, anchor;

  // 1) due retry from this run
  const dueIdx = run.retry.findIndex((r) => r.due <= run.rounds && pools[r.clef]);
  if (dueIdx >= 0) {
    const r = run.retry.splice(dueIdx, 1)[0];
    clef = r.clef;
    anchor = makeNote(r.note.letter, r.note.octave, r.note.acc);
  } else {
    clef = clefs[Math.floor(Math.random() * clefs.length)];
    const avoid = prompt && prompt.clef === clef ? new Set(prompt.notes.map((n) => n.midi)) : new Set();
    const cands = pools[clef].filter((n) => !avoid.has(n.midi));
    anchor = weightedPick(cands.length ? cands : pools[clef], (n) => weightOf(clef, n));
  }

  const k = S.notesCount;
  let notes = [anchor];
  if (k > 1 && S.multiMode === 'chord') {
    for (const c of weightedShuffle(pools[clef], (n) => weightOf(clef, n))) {
      if (notes.length >= k) break;
      if (notes.some((x) => x.midi === c.midi || step(x) === step(c))) continue;
      const mids = notes.map((x) => x.midi).concat(c.midi);
      if (Math.max(...mids) - Math.min(...mids) > 12) continue; // keep it one-hand playable
      notes.push(c);
    }
    notes.sort((a, b) => a.midi - b.midi);
  } else if (k > 1) {
    while (notes.length < k) {
      const prev = notes[notes.length - 1];
      const cands = pools[clef].filter((n) => n.midi !== prev.midi);
      notes.push(weightedPick(cands.length ? cands : pools[clef], (n) => weightOf(clef, n)));
    }
    // anchor (possibly a retry) at a random position
    const j = Math.floor(Math.random() * notes.length);
    [notes[0], notes[j]] = [notes[j], notes[0]];
  }

  return { clef, notes, hit: notes.map(() => false), idx: 0, start: performance.now(), done: false, ghosts: [], failed: [] };
}

// ---------- run lifecycle ----------
function startRun(mistakesOnly = false) {
  if (mistakesOnly && weakCount() === 0) return toast('No mistakes to practice yet 🎉');
  run = {
    start: Date.now(), rounds: 0, correct: 0, notesTotal: 0, notesCorrect: 0, times: [], mistakes: [],
    retry: [], streak: 0, bestStreak: 0, mistakesOnly,
  };
  run.pools = poolsForRun();
  prompt = null;
  setupKeyboardRange();
  requestWakeLock();
  $('#startBtn').textContent = 'Stop';
  $('#mistakesBtn').disabled = true;
  nextPrompt();
}

function endRun() {
  cancelAnimationFrame(raf);
  clearTimeout(nextTimer);
  if (!run) return;
  const r = run;
  run = null;
  prompt = null;
  releaseWakeLock();
  $('#startBtn').textContent = 'Start';
  $('#mistakesBtn').disabled = false;
  $('#timerFill').style.width = '0%';
  updateMistakeBadge();
  if (r.rounds === 0) {
    $('#feedback').innerHTML = 'Run cancelled.';
    $('#staff').innerHTML = '';
    return;
  }
  const avgMs = r.times.length ? Math.round(r.times.reduce((a, b) => a + b, 0) / r.times.length) : null;
  addRun({
    id: r.start, start: r.start, end: Date.now(), rounds: r.rounds, correct: r.correct,
    notesTotal: r.notesTotal, notesCorrect: r.notesCorrect, avgMs, bestStreak: r.bestStreak,
    mistakesOnly: r.mistakesOnly, mistakes: r.mistakes,
    settings: { clef: S.clef, notesCount: S.notesCount, multiMode: S.multiMode, timeLimit: S.timeLimit, accidentals: S.accidentals },
  });
  const pct = Math.round((100 * r.correct) / r.rounds);
  $('#staff').innerHTML = '';
  $('#feedback').innerHTML = `<div class="result"><div class="big">${pct}%</div>
    ${r.correct} of ${r.rounds} correct · avg ${fmtSec(avgMs)} · best streak ${r.bestStreak}
    ${r.mistakes.length ? `<div class="muted">${r.mistakes.length} mistake(s) saved for repeat practice.</div>` : ''}</div>`;
}

function nextPrompt() {
  if (!run) return;
  if (S.rounds > 0 && run.rounds >= S.rounds) return endRun();
  prompt = buildPrompt();
  kb.clearMarks();
  drawPrompt();
  $('#feedback').innerHTML = `<span class="muted">${CLEF_LABEL[prompt.clef]} clef · ${
    prompt.notes.length > 1 ? (S.multiMode === 'chord' ? 'play together' : 'play in order') : 'play the note'}</span>`;
  updateScore();
  cancelAnimationFrame(raf);
  if (S.timeLimit > 0) tick();
  else $('#timerFill').style.width = '0%';
}

function tick() {
  if (!prompt || prompt.done) return;
  const limit = S.timeLimit * 1000;
  const left = Math.max(0, limit - (performance.now() - prompt.start));
  const fill = $('#timerFill');
  fill.style.width = `${(100 * left) / limit}%`;
  fill.classList.toggle('low', left < limit * 0.25);
  if (left <= 0) return finishPrompt(false, 'timeout');
  raf = requestAnimationFrame(tick);
}

function drawPrompt(reveal = false) {
  const p = prompt;
  const states = p.notes.map((_, i) => {
    if (p.failed.includes(i)) return 'miss';
    if (p.hit[i]) return 'hit';
    if (S.multiMode === 'sequence' && p.notes.length > 1 && i === p.idx && !p.done) return 'current';
    return 'pending';
  });
  $('#staff').innerHTML = renderStaff(p.clef, p.notes, {
    mode: S.multiMode, states, ghosts: p.ghosts, showNames: S.showNames || reveal,
  });
}

function matches(target, m) {
  return S.strictOctave ? target.midi === m : target.midi % 12 === m % 12;
}

function handleNote(m) {
  if (!run || !prompt || prompt.done) {
    kb.clearMarks();
    kb.mark(m, 'hint');
    if (!run) $('#feedback').innerHTML = `<span class="muted">You played ${midiName(m)}</span>`;
    return;
  }
  const p = prompt;
  if (S.multiMode === 'sequence' && p.notes.length > 1) {
    if (matches(p.notes[p.idx], m)) {
      p.hit[p.idx] = true;
      p.idx++;
      kb.mark(m, 'good');
      if (p.idx >= p.notes.length) return finishPrompt(true);
      return drawPrompt();
    }
    return wrong(m, p.idx);
  }
  // chord / single
  const i = p.notes.findIndex((n, j) => !p.hit[j] && matches(n, m));
  if (i >= 0) {
    p.hit[i] = true;
    kb.mark(m, 'good');
    if (p.hit.every(Boolean)) return finishPrompt(true);
    return drawPrompt();
  }
  if (p.notes.some((n) => matches(n, m))) return; // re-pressed an already-hit note
  // attribute the mistake to the closest un-hit target
  let best = -1;
  p.notes.forEach((n, j) => {
    if (!p.hit[j] && (best < 0 || Math.abs(n.midi - m) < Math.abs(p.notes[best].midi - m))) best = j;
  });
  wrong(m, best);
}

function wrong(m, targetIdx) {
  const p = prompt;
  kb.mark(m, 'bad');
  p.ghosts = [midiToNote(m)];
  recordMistake(p.clef, p.notes[targetIdx], m);
  p.failed = [targetIdx];
  finishPrompt(false, 'wrong', m);
}

function recordMistake(clef, n, played) {
  run.mistakes.push({ clef, target: noteName(n), targetMidi: n.midi, played: played == null ? null : midiName(played), playedMidi: played ?? null, t: Date.now() });
  const key = noteKey(clef, n);
  const e = (weak[key] ||= { w: 0, clef, note: { letter: n.letter, octave: n.octave, acc: n.acc }, misses: 0 });
  e.w = Math.min(e.w + 2, 10);
  e.misses = (e.misses || 0) + 1;
  if (S.retryMistakes && !run.retry.some((r) => r.clef === clef && r.note.letter === n.letter && r.note.octave === n.octave && r.note.acc === n.acc)) {
    run.retry.push({ clef, note: { letter: n.letter, octave: n.octave, acc: n.acc }, due: run.rounds + 3 });
  }
  updateMistakeBadge();
}

function finishPrompt(success, reason, played) {
  const p = prompt;
  if (p.done) return;
  p.done = true;
  cancelAnimationFrame(raf);
  const ms = performance.now() - p.start;
  run.rounds++;
  run.notesTotal += p.notes.length;
  run.notesCorrect += p.hit.filter(Boolean).length;

  if (success) {
    run.correct++;
    run.times.push(ms);
    run.streak++;
    run.bestStreak = Math.max(run.bestStreak, run.streak);
    for (const n of p.notes) {
      const e = weak[noteKey(p.clef, n)];
      if (e) e.w = Math.max(0, e.w - 1);
    }
  } else {
    run.streak = 0;
    if (reason === 'timeout') {
      p.notes.forEach((n, i) => { if (!p.hit[i]) { p.failed.push(i); recordMistake(p.clef, n, null); } });
    }
    for (const n of p.notes) kb.mark(n.midi, 'hint');
  }
  saveWeak(weak);
  drawPrompt(!success);
  updateScore();

  const fb = $('#feedback');
  const paper = $('#paper');
  paper.classList.remove('flash-ok', 'flash-bad');
  void paper.offsetWidth;
  paper.classList.add(success ? 'flash-ok' : 'flash-bad');
  if (success) fb.innerHTML = `<span class="ok">✓ ${fmtSec(ms)}</span>`;
  else if (reason === 'timeout') fb.innerHTML = `<span class="bad">⏱ Time's up — ${p.notes.map(noteName).join(' ')}</span>`;
  else fb.innerHTML = `<span class="bad">✗ You played ${midiName(played)} — it was ${p.notes.map(noteName).join(' ')}</span>`;

  nextTimer = setTimeout(nextPrompt, success ? 450 : 1700);
}

function updateScore() {
  if (!run) return;
  $('#sbRound').textContent = S.rounds > 0 ? `Prompt ${Math.min(run.rounds + 1, S.rounds)} / ${S.rounds}` : `Prompt ${run.rounds + 1}`;
  $('#sbOk').textContent = run.correct;
  $('#sbBad').textContent = run.rounds - run.correct;
  $('#sbStreak').textContent = run.streak;
}

function updateMistakeBadge() {
  $('#mistakeCount').textContent = weakCount();
}

// ---------- keyboard visibility ----------
function setupKeyboardRange() {
  let lo = Infinity, hi = -Infinity;
  const pools = run ? run.pools : poolsForRun();
  for (const notes of Object.values(pools)) for (const n of notes) { lo = Math.min(lo, n.midi); hi = Math.max(hi, n.midi); }
  if (!isFinite(lo)) { lo = 48; hi = 83; }
  lo = Math.floor(lo / 12) * 12; // start at C
  hi = Math.floor(hi / 12) * 12 + 11; // end at B
  kb.build(lo, hi);
}

function updateKeyboardVisibility() {
  $('#keyboardWrap').hidden = midi.connected && !S.alwaysKeyboard;
}

// ---------- connection ----------
midi.addEventListener('status', (e) => {
  const { connected, names } = e.detail;
  const pill = $('#connStatus');
  pill.classList.toggle('on', connected);
  pill.querySelector('span').textContent = connected ? names.join(', ') : 'No piano';
  updateKeyboardVisibility();
});
midi.addEventListener('note', (e) => handleNote(e.detail.midi));

$('#btBtn').addEventListener('click', async () => {
  try {
    await midi.connectBluetooth();
    toast('Piano connected via Bluetooth 🎹');
  } catch (err) {
    if (err.name !== 'NotFoundError') toast(err.message || String(err), 5000); // NotFoundError = user cancelled chooser
  }
});
$('#midiBtn').addEventListener('click', async () => {
  try {
    const ok = await midi.connectWebMidi();
    toast(ok ? 'MIDI input ready 🎹' : 'MIDI enabled, but no input device found. Pair the piano first or use Bluetooth.', 4500);
  } catch (err) {
    toast(err.message || String(err), 5000);
  }
});

// ---------- wake lock ----------
async function requestWakeLock() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* ignore */ }
}
function releaseWakeLock() {
  wakeLock?.release?.();
  wakeLock = null;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && run) requestWakeLock();
});

// ---------- practice controls ----------
$('#startBtn').addEventListener('click', () => (run ? endRun() : startRun(false)));
$('#mistakesBtn').addEventListener('click', () => startRun(true));

// ---------- settings ----------
const form = $('#settingsForm');
function fillOctaveSelects() {
  for (const sel of form.querySelectorAll('select[name$=".lo"], select[name$=".hi"]')) {
    sel.innerHTML = [1, 2, 3, 4, 5, 6, 7].map((o) => `<option value="${o}">${o} (C${o}–B${o})</option>`).join('');
  }
}
function settingsToForm() {
  form.timeLimit.value = S.timeLimit;
  form.rounds.value = S.rounds;
  form.querySelector(`[name=clef][value=${S.clef}]`).checked = true;
  form['treble.lo'].value = S.treble.lo;
  form['treble.hi'].value = S.treble.hi;
  form['bass.lo'].value = S.bass.lo;
  form['bass.hi'].value = S.bass.hi;
  form.notesCount.value = S.notesCount;
  form.querySelector(`[name=multiMode][value=${S.multiMode}]`).checked = true;
  for (const k of ['accidentals', 'strictOctave', 'focusMistakes', 'retryMistakes', 'showNames', 'alwaysKeyboard', 'sound']) form[k].checked = S[k];
  refreshSettingsUi();
}
function refreshSettingsUi() {
  $('#timeLimitOut').textContent = S.timeLimit > 0 ? `${S.timeLimit} s` : 'no limit';
  $('#notesCountOut').textContent = S.notesCount;
  for (const row of form.querySelectorAll('.range-row')) row.hidden = S.clef !== 'mixed' && row.dataset.clef !== S.clef;
  form.querySelectorAll('[name=multiMode]').forEach((r) => (r.disabled = S.notesCount < 2));
}
form.addEventListener('input', (e) => {
  const el = e.target;
  const name = el.name;
  if (!name) return;
  if (name.includes('.')) {
    const [c, k] = name.split('.');
    S[c][k] = Number(el.value);
    if (S[c].lo > S[c].hi) { // keep lo <= hi
      if (k === 'lo') S[c].hi = S[c].lo; else S[c].lo = S[c].hi;
      form[`${c}.lo`].value = S[c].lo;
      form[`${c}.hi`].value = S[c].hi;
    }
  } else if (el.type === 'checkbox') S[name] = el.checked;
  else if (['timeLimit', 'rounds', 'notesCount'].includes(name)) S[name] = Number(el.value);
  else S[name] = el.value;
  saveSettings(S);
  refreshSettingsUi();
  updateKeyboardVisibility();
  if (!run) setupKeyboardRange();
});

$('#exportBtn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(exportAll(), null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `note-trainer-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('#importFile').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    importAll(JSON.parse(await f.text()));
    toast('Backup imported — reloading…');
    setTimeout(() => location.reload(), 800);
  } catch (err) {
    toast(`Import failed: ${err.message}`, 5000);
  }
  e.target.value = '';
});
$('#resetBtn').addEventListener('click', () => {
  if (!confirm('Delete all run history and mistake data? This cannot be undone.')) return;
  resetHistory();
  weak = {};
  updateMistakeBadge();
  renderStats();
  toast('History cleared');
});

// ---------- stats ----------
function renderStats() {
  const runs = loadRuns();
  const ps = periodStarts();
  const tiles = [['Today', summary(runs, ps.today)], ['This week', summary(runs, ps.week)], ['This month', summary(runs, ps.month)]];
  $('#tiles').innerHTML = tiles.map(([label, s]) => `<div class="tile"><div class="tile-label">${label}</div>
    <div class="tile-val">${s.acc == null ? '–' : s.acc + '%'}</div>
    <div class="tile-sub">${s.prompts} notes · ${s.runs} run${s.runs === 1 ? "" : "s"} · ${s.minutes} min</div></div>`).join('');

  const period = document.querySelector('[name=period]:checked').value;
  const bs = aggregate(runs, period);
  $('#chart').innerHTML = chartSvg(bs);
  const rows = bs.filter((b) => b.runs).reverse();
  $('#periodTable').innerHTML = rows.length
    ? `<table><thead><tr><th>${period === 'day' ? 'Day' : period === 'week' ? 'Week of' : 'Month'}</th><th>Runs</th><th>Notes</th><th>Accuracy</th><th>Avg time</th></tr></thead><tbody>${
      rows.map((b) => `<tr><td>${b.label}</td><td>${b.runs}</td><td>${b.prompts}</td><td>${b.acc}%</td><td>${fmtSec(b.avg)}</td></tr>`).join('')}</tbody></table>`
    : '<p class="muted">No runs in this period yet.</p>';

  const weakList = Object.values(weak).filter((v) => v.w > 0).sort((a, b) => b.w - a.w).slice(0, 12);
  $('#weakList').innerHTML = weakList.length
    ? `<div class="chips">${weakList.map((v) => `<span class="chip" title="missed ${v.misses || 0}×">${v.clef === 'treble' ? '𝄞' : '𝄢'} ${noteName(makeNote(v.note.letter, v.note.octave, v.note.acc))}<b>${v.w}</b></span>`).join('')}</div>`
    : '<p class="muted">No weak notes right now.</p>';

  const since = Date.now() - 30 * 864e5;
  const conf = new Map();
  for (const r of runs) {
    if (r.start < since) continue;
    for (const m of r.mistakes || []) {
      const k = `${m.target} → ${m.played ?? 'timeout'}`;
      conf.set(k, (conf.get(k) || 0) + 1);
    }
  }
  const confs = [...conf.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  $('#confList').innerHTML = confs.length
    ? `<table><thead><tr><th>Shown → played (30 days)</th><th>Times</th></tr></thead><tbody>${confs.map(([k, n]) => `<tr><td>${k}</td><td>${n}</td></tr>`).join('')}</tbody></table>`
    : '<p class="muted">No mistakes recorded in the last 30 days.</p>';

  const recent = runs.slice(-10).reverse();
  $('#runList').innerHTML = recent.length
    ? `<table><thead><tr><th>When</th><th>Setup</th><th>Score</th><th>Avg</th></tr></thead><tbody>${recent.map((r) => {
      const d = new Date(r.start);
      const st = r.settings || {};
      const setup = `${r.mistakesOnly ? 'mistakes · ' : ''}${st.clef || ''} · ${st.notesCount || 1}${(st.notesCount || 1) > 1 ? (st.multiMode === 'chord' ? ' chord' : ' seq') : ''} · ${st.timeLimit ? st.timeLimit + 's' : '∞'}`;
      return `<tr><td>${d.getDate()}.${d.getMonth() + 1}. ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}</td><td>${setup}</td><td>${r.correct}/${r.rounds}</td><td>${fmtSec(r.avgMs)}</td></tr>`;
    }).join('')}</tbody></table>`
    : '<p class="muted">No runs yet — go practice!</p>';
}
$('#periodSeg').addEventListener('change', renderStats);

// ---------- navigation ----------
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('active', x === b));
  document.querySelectorAll('.view').forEach((v) => (v.hidden = v.id !== `view-${b.dataset.view}`));
  if (b.dataset.view === 'stats') renderStats();
  if (b.dataset.view !== 'practice' && run) endRun();
}));

// ---------- init ----------
fillOctaveSelects();
settingsToForm();
setupKeyboardRange();
updateKeyboardVisibility();
updateMistakeBadge();
if (!midi.webMidiSupported) $('#midiBtn').hidden = true;
if (!midi.bluetoothSupported) $('#btBtn').title = 'Web Bluetooth needs Chrome on Android and an HTTPS address';
midi.autoInit();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
