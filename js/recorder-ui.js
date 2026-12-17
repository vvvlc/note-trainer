// Record tab: capture everything the piano sends, keep recordings, play them back, and send one to AI.
import { saveRecording, deleteRecording, listRecordings, finaliseEvents, analyseEvents, buildRecordingText, buildMidiFile, recordingFileName } from './recordings.js';
import { playNote, audio, stopAll } from './audio.js';
import { midiName } from './music.js';

const $ = (s) => document.querySelector(s);
const AUTOSAVE_MS = 10000;
const ROLL_SECONDS = 12;
const fmt = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * deps: { midi, S, saveSettings, toast, shareOrDownload(file), downloadFile(blob, name), appVersion,
 *         isBusy() -> reason|null, onRecordingChange(), soundsOnPiano() }
 */
export function initRecorder(deps) {
  const { midi } = deps;
  let rec = null; // active capture
  let recordings = [];
  let files = new Map(); // id -> { file, size } prepared "Send to AI" files
  let playing = null; // { id, timers, endTimer }
  let raf = 0;

  // ---------- capture ----------
  midi.addEventListener('message', (e) => {
    if (!rec) return;
    const d = e.detail;
    rec.raw.push([d.arrival, d.deviceMs ?? null, ...d.data]);
    rec.source ||= d.source;
    const st = d.data[0] & 0xf0;
    if (st === 0x90 && d.data[2] > 0) { rec.noteCount++; rec.live.push({ t: d.ts, midi: d.data[1], vel: d.data[2], end: null }); }
    else if (st === 0x80 || (st === 0x90 && d.data[2] === 0)) {
      const n = rec.live.find((x) => x.midi === d.data[1] && x.end == null);
      if (n) n.end = d.ts;
    } else if (st === 0xb0 && d.data[1] === 64) rec.pedal = d.data[2] >= 64;
  });

  document.addEventListener('visibilitychange', () => {
    if (!rec) return;
    const now = performance.now();
    if (document.visibilityState === 'hidden') rec.hiddenSince = now;
    else if (rec.hiddenSince != null) { rec.backgroundMs += now - rec.hiddenSince; rec.hiddenSince = null; }
  });

  function snapshot(final) {
    const end = final ? performance.now() : performance.now();
    const durationMs = end - rec.perf0;
    const { events, timing } = finaliseEvents(rec.raw, rec.perf0);
    return {
      id: rec.id, startedAt: rec.id, endedAt: Date.now(), durationMs, status: final ? 'done' : 'recording',
      title: $('#recTitle').value.trim() || null, focus: $('#recFocus').value.trim() || null,
      playerName: (deps.S.playerName || '').trim() || null, appVersion: deps.appVersion,
      deviceName: midi.inputs.join(', ') || null, source: rec.source || null, timing,
      backgroundMs: Math.round(rec.backgroundMs + (rec.hiddenSince != null ? end - rec.hiddenSince : 0)),
      events, raw: final ? undefined : rec.raw, perf0: final ? undefined : rec.perf0,
    };
  }

  async function start() {
    const busy = deps.isBusy();
    if (busy) return deps.toast(busy);
    if (!midi.connected) return deps.toast('Connect the piano first (Bluetooth or MIDI at the top).');
    stopPlayback();
    rec = { id: Date.now(), perf0: performance.now(), raw: [], live: [], noteCount: 0, pedal: false, backgroundMs: 0, hiddenSince: null, source: null };
    rec.autosave = setInterval(() => saveRecording(snapshot(false)).catch(() => {}), AUTOSAVE_MS);
    deps.onRecordingChange();
    renderControls();
    drawLoop();
  }

  async function stop() {
    if (!rec) return;
    clearInterval(rec.autosave);
    cancelAnimationFrame(raf);
    const r = snapshot(true);
    delete r.raw; delete r.perf0;
    rec = null;
    deps.onRecordingChange();
    renderControls();
    if (!r.events.length) {
      deleteRecording(r.id).catch(() => {});
      deps.toast('Nothing was recorded: no notes came from the piano.');
      return;
    }
    try { await saveRecording(r); deps.toast(`Recording saved (${fmt(r.durationMs)})`); } catch { /* banner already shown */ }
    await refresh();
  }

  // A recording that was still running when the app closed is finished from its autosave.
  async function recoverInterrupted() {
    for (const r of recordings.filter((x) => x.status === 'recording' && x.id !== rec?.id)) {
      const fixed = { ...r, status: 'done', interrupted: true };
      const last = r.events.length ? r.events[r.events.length - 1][0] : 0;
      fixed.durationMs = Math.max(last, 0);
      delete fixed.raw; delete fixed.perf0;
      await saveRecording(fixed).catch(() => {});
    }
  }

  // ---------- live piano roll ----------
  function drawLoop() {
    const cv = $('#recRoll');
    const draw = () => {
      if (!rec) return;
      const now = performance.now();
      $('#recTime').textContent = fmt(now - rec.perf0);
      $('#recCount').textContent = `${rec.noteCount} notes${rec.pedal ? ' · pedal' : ''}`;
      const w = (cv.width = cv.clientWidth * devicePixelRatio);
      const h = (cv.height = cv.clientHeight * devicePixelRatio);
      const g = cv.getContext('2d');
      const css = getComputedStyle(document.documentElement);
      g.fillStyle = css.getPropertyValue('--paper') || '#fffdf8';
      g.fillRect(0, 0, w, h);
      const from = now - ROLL_SECONDS * 1000;
      const lo = 21, hi = 108;
      const y = (m) => h - ((m - lo + 1) / (hi - lo + 2)) * h;
      g.strokeStyle = 'rgba(0,0,0,.12)';
      g.beginPath(); g.moveTo(0, y(60)); g.lineTo(w, y(60)); g.stroke(); // middle C
      if (rec.pedal) { g.fillStyle = 'rgba(49,87,213,.12)'; g.fillRect(0, h - 6 * devicePixelRatio, w, 6 * devicePixelRatio); }
      for (const n of rec.live) {
        const end = n.end ?? now;
        if (end < from) continue;
        const x1 = ((n.t - from) / (ROLL_SECONDS * 1000)) * w;
        const x2 = ((end - from) / (ROLL_SECONDS * 1000)) * w;
        g.fillStyle = `rgba(49,87,213,${0.35 + 0.65 * (n.vel / 127)})`;
        g.fillRect(x1, y(n.midi) - 2 * devicePixelRatio, Math.max(2, x2 - x1), 4 * devicePixelRatio);
      }
      if (rec.live.length > 4000) rec.live = rec.live.filter((n) => (n.end ?? now) > from);
      raf = requestAnimationFrame(draw);
    };
    draw();
  }

  // ---------- playback (on the piano with exact velocities and pedal, otherwise the phone) ----------
  function stopPlayback() {
    if (!playing) return;
    playing.timers.forEach(clearTimeout);
    stopAll();
    if (playing.onPiano) {
      midi.sendRaw([0xb0, 64, 0]);
      midi.sendRaw([0xb0, 123, 0]); // all notes off
    }
    playing = null;
    renderList();
  }

  function play(r) {
    stopPlayback();
    const onPiano = deps.soundsOnPiano();
    const t0 = performance.now() + 300;
    const timers = [];
    if (onPiano) {
      for (const [t, ...bytes] of r.events) midi.sendRaw(bytes.filter((b) => b != null), t0 + t);
    } else {
      const c = audio();
      const { notes } = analyseEvents(r.events, r.durationMs);
      const base = c ? c.currentTime + 0.3 : 0;
      for (const n of notes) playNote(n.midi, base + n.startMs / 1000, Math.max(0.15, (n.soundingEndMs - n.startMs) / 1000), 0.08 + 0.32 * (n.velocity / 127));
    }
    playing = { id: r.id, timers, onPiano };
    timers.push(setTimeout(() => { playing = null; renderList(); }, r.durationMs + 1500));
    renderList();
  }

  // ---------- list ----------
  async function refresh() {
    try { recordings = await listRecordings(); } catch { recordings = []; }
    await recoverInterrupted();
    if (recordings.some((r) => r.status === 'recording' && r.id !== rec?.id)) recordings = await listRecordings();
    recordings = recordings.filter((r) => r.id !== rec?.id); // the one being recorded is not listed yet
    // Prepare every "Send to AI" file now, so the share sheet can open straight from the tap.
    files = new Map(recordings.map((r) => {
      const text = buildRecordingText(r, deps.appVersion);
      const file = new File([text], `${recordingFileName(r)}.txt`, { type: 'text/plain' });
      return [r.id, { file, size: file.size }];
    }));
    renderList();
  }

  function renderList() {
    const el = $('#recList');
    if (!recordings.length) { el.innerHTML = '<p class="muted">No recordings yet. Connect the piano, press ● Record and play.</p>'; return; }
    el.innerHTML = recordings.map((r) => {
      const notes = r.events.filter((e) => (e[1] & 0xf0) === 0x90 && e[3] > 0).length;
      const d = new Date(r.startedAt);
      const when = `${d.getDate()}.${d.getMonth() + 1}. ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      const f = files.get(r.id);
      const isPlaying = playing && playing.id === r.id;
      return `<div class="rec-item" data-id="${r.id}">
        <div class="rec-head"><b>${esc(r.title || 'Untitled recording')}</b><span class="muted">${when} · ${fmt(r.durationMs)} · ${notes} notes${r.interrupted ? ' · interrupted' : ''}</span></div>
        ${r.focus ? `<div class="muted small-text">Focus: ${esc(r.focus)}</div>` : ''}
        <div class="btn-row">
          <button type="button" class="small" data-rec="${isPlaying ? 'stop' : 'play'}">${isPlaying ? '■ Stop' : '▶ Play'}</button>
          <button type="button" class="small primary" data-rec="ai">🤖 Send to AI${f ? ` · ${fmtSize(f.size)}` : ''}</button>
          <button type="button" class="small" data-rec="mid">⬇ MIDI file</button>
          <button type="button" class="small ghost danger" data-rec="del" aria-label="Delete">🗑</button>
        </div>
      </div>`;
    }).join('');
  }

  const fmtSize = (b) => (b < 1024 ? `${b} B` : b < 1048576 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1)} MB`);

  $('#recList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rec]');
    if (!b) return;
    const id = Number(b.closest('.rec-item').dataset.id);
    const r = recordings.find((x) => x.id === id);
    if (!r) return;
    const act = b.dataset.rec;
    if (act === 'play') return play(r);
    if (act === 'stop') return stopPlayback();
    if (act === 'ai') {
      // Synchronous up to navigator.share, so the tap still counts as the user's gesture.
      const f = files.get(id) || { file: new File([buildRecordingText(r, deps.appVersion)], `${recordingFileName(r)}.txt`, { type: 'text/plain' }) };
      return deps.shareOrDownload(f.file, 'Piano recording for AI analysis');
    }
    if (act === 'mid') return deps.downloadFile(new Blob([buildMidiFile(r)], { type: 'audio/midi' }), `${recordingFileName(r)}.mid`);
    if (act === 'del') {
      if (!confirm(`Delete "${r.title || 'Untitled recording'}"? This cannot be undone.`)) return;
      if (playing?.id === id) stopPlayback();
      deleteRecording(id).then(refresh);
    }
  });

  // ---------- controls ----------
  function renderControls() {
    const on = !!rec;
    $('#recBtn').textContent = on ? '■ Stop' : '● Record';
    $('#recBtn').classList.toggle('recording', on);
    $('#recTitle').disabled = on;
    $('#recFocus').disabled = on;
    $('#recRoll').hidden = !on;
    if (!on) { $('#recTime').textContent = ''; $('#recCount').textContent = ''; }
    renderConnection();
  }

  function renderConnection() {
    const c = midi.connected;
    $('#recConn').innerHTML = c
      ? `🎹 <b>${esc(midi.inputs.join(', '))}</b> connected${rec ? ' · <span class="rec-dot">● recording</span>' : ''}`
      : '🎹 Piano not connected. Tap <b>Bluetooth</b> at the top to connect it.';
    $('#recBtn').disabled = !c && !rec;
  }

  midi.addEventListener('status', renderConnection);
  $('#recBtn').addEventListener('click', () => (rec ? stop() : start()));

  return {
    get isRecording() { return !!rec; },
    show() { renderConnection(); refresh(); },
    refresh,
    stop,
  };
}
