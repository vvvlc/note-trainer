// Songs tab (phase 2): import songs, show the score of selected measures, choose hands and tempo, and listen.
import { putSong, listSongs, deleteSong } from './log.js';
import { importSongFiles, summarize } from './song-import.js';
import { rowsOf, serializeSong } from './song-format.js';
import { playNote, audio, stopAll } from './audio.js';

const $ = (s) => document.querySelector(s);
const OSMD_SRC = 'vendor/opensheetmusicdisplay-2.3.1.min.js';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const KEYS = { '-7': 'C♭', '-6': 'G♭', '-5': 'D♭', '-4': 'A♭', '-3': 'E♭', '-2': 'B♭', '-1': 'F', 0: 'C', 1: 'G', 2: 'D', 3: 'A', 4: 'E', 5: 'B', 6: 'F♯', 7: 'C♯' };

let osmdLoading = null;
function loadOsmd() {
  if (self.opensheetmusicdisplay) return Promise.resolve();
  osmdLoading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = OSMD_SRC;
    s.onload = resolve;
    s.onerror = () => { osmdLoading = null; reject(new Error('The score renderer could not be loaded')); };
    document.head.appendChild(s);
  });
  return osmdLoading;
}

/** deps: { midi, S, toast, soundsOnPiano, downloadFile } */
export function initSongs(deps) {
  const { midi } = deps;
  let songs = [];
  let song = null; // open song (with parsed tables)
  let ui = null; // { from, to, picking, hands, tempoPct, band }
  let osmd = null;
  let osmdSongId = null;
  let renderToken = 0;
  let playing = null;

  // ---------- list ----------
  async function refresh() {
    songs = (await listSongs()).sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    if (song && !songs.some((s) => s.id === song.id)) closeSong();
    renderList();
  }

  function renderList() {
    $('#songsList').hidden = !!song;
    $('#songView').hidden = !song;
    const el = $('#songItems');
    if (!songs.length) {
      el.innerHTML = '<p class="muted">No songs yet. Tap <b>Import song</b> and choose a song <b>.json</b> file, or a MusicXML score (<b>.musicxml</b>/<b>.mxl</b>) together with its <b>.mid</b>.</p>';
      return;
    }
    el.innerHTML = songs.map((s) => `<button type="button" class="song-row" data-song="${esc(s.id)}">
      <span class="song-name">${esc(s.title || 'Untitled')}</span>
      <span class="muted small-text">${esc(s.composer || '')}${s.composer ? ' · ' : ''}${KEYS[s.key?.fifths] || ''} ${s.key?.mode || ''} · ${s.time?.beats}/${s.time?.beatType} · ♩ ${s.tempo?.bpm ?? '?'} · ${s.measures.rows.length} measures</span>
    </button>`).join('');
  }

  $('#songItems').addEventListener('click', (e) => {
    const b = e.target.closest('[data-song]');
    if (b) openSong(songs.find((s) => s.id === b.dataset.song));
  });

  $('#songImport').addEventListener('change', async (e) => {
    const files = e.target.files;
    if (!files?.length) return;
    try {
      const { song: s, summary } = await importSongFiles(files);
      const existed = songs.some((x) => x.id === s.id);
      await putSong(s);
      deps.toast(`${existed ? 'Updated' : 'Imported'}: ${summary}`, 6000);
      await refresh();
      openSong(songs.find((x) => x.id === s.id));
    } catch (err) {
      deps.toast(`Import failed: ${err.message || err}`, 7000);
    }
    e.target.value = '';
  });

  // ---------- song page ----------
  const uiKey = (id) => `nt.songui.${id}`;
  function loadUi(s) {
    const firstWithNotes = rowsOf(s.notes)[0]?.measure || 1;
    const def = { from: firstWithNotes, to: Math.min(firstWithNotes + 3, s.measures.rows.length), hands: 'both', tempoPct: 100, band: false };
    try { return { ...def, ...JSON.parse(localStorage.getItem(uiKey(s.id)) || '{}'), picking: false }; } catch { return { ...def, picking: false }; }
  }
  function saveUi() {
    try { localStorage.setItem(uiKey(song.id), JSON.stringify({ from: ui.from, to: ui.to, hands: ui.hands, tempoPct: ui.tempoPct, band: ui.band })); } catch { /* per-device convenience only */ }
  }

  function openSong(s) {
    if (!s) return;
    stopListen();
    song = { ...s, _measures: rowsOf(s.measures), _notes: rowsOf(s.notes), _ref: s.reference ? rowsOf(s.reference.notes) : null };
    ui = loadUi(s);
    renderList();
    renderSong();
    renderScore();
  }

  function closeSong() {
    stopListen();
    song = null;
    renderList();
  }

  function bpm() { return Math.round((song.tempo?.bpm || song.reference?.tempoBpm || 100) * ui.tempoPct / 100); }

  function renderSong() {
    const s = song;
    $('#songTitle').textContent = s.title || 'Untitled';
    $('#songMeta').textContent = `${s.composer || ''}${s.composer ? ' · ' : ''}${KEYS[s.key?.fifths] || ''} ${s.key?.mode || ''} · ${s.time.beats}/${s.time.beatType} · ♩ ${s.tempo?.bpm ?? '?'} · ${s._measures.length} measures`;
    $('#songCheck').textContent = summarize(s);
    $('#songSource').textContent = [s.source?.midiCopyright, s.source?.musicxmlSoftware].filter(Boolean).join(' · ');
    // measure strip
    $('#songMeasures').innerHTML = s._measures.map((m) => `<button type="button" data-m="${m.index}" class="mbox">${esc(m.number)}</button>`).join('');
    document.querySelectorAll('[name=songHands]').forEach((r) => { r.checked = r.value === ui.hands; });
    $('#songTempo').value = ui.tempoPct;
    $('#songBand').checked = ui.band;
    $('#songBandRow').hidden = !s.reference?.accompaniment?.channels?.length;
    $('#songBandNames').textContent = (s.reference?.accompaniment?.channels || []).map((c) => c.name).filter(Boolean).join(', ');
    renderSelection();
    requestAnimationFrame(scrollStripToSelection);
  }

  function renderSelection() {
    const a = Math.min(ui.from, ui.to), b = Math.max(ui.from, ui.to);
    document.querySelectorAll('#songMeasures .mbox').forEach((el) => {
      const i = Number(el.dataset.m);
      el.classList.toggle('sel', i >= a && i <= b);
      el.classList.toggle('edge', i === a || i === b);
    });
    const num = (i) => song._measures[i - 1]?.number;
    $('#songRange').textContent = ui.picking ? `From measure ${num(ui.from)}: tap the last measure` : a === b ? `Measure ${num(a)}` : `Measures ${num(a)}–${num(b)}`;
    $('#songTempoOut').textContent = `${ui.tempoPct}% · ♩ ${bpm()}`;
  }

  // keep the selected measures in view in the one-row strip
  function scrollStripToSelection() {
    const el = document.querySelector(`#songMeasures .mbox[data-m="${Math.min(ui.from, ui.to)}"]`);
    const strip = $('#songMeasures');
    if (el) strip.scrollLeft = Math.max(0, el.offsetLeft - strip.offsetLeft - 40);
  }

  $('#songMeasures').addEventListener('click', (e) => {
    const b = e.target.closest('[data-m]');
    if (!b || !song) return;
    const i = Number(b.dataset.m);
    if (!ui.picking) { ui.from = i; ui.to = i; ui.picking = true; }
    else { ui.to = i; if (ui.to < ui.from) [ui.from, ui.to] = [ui.to, ui.from]; ui.picking = false; renderScore(); }
    saveUi();
    renderSelection();
  });
  $('#songView').addEventListener('change', (e) => {
    if (!song) return;
    if (e.target.name === 'songHands') ui.hands = e.target.value;
    if (e.target.id === 'songBand') ui.band = e.target.checked;
    saveUi();
  });
  $('#songTempo').addEventListener('input', (e) => { ui.tempoPct = Number(e.target.value); saveUi(); renderSelection(); });
  $('#songBack').addEventListener('click', closeSong);
  $('#songDownload').addEventListener('click', () => {
    const { _measures, _notes, _ref, ...clean } = song;
    deps.downloadFile(new Blob([serializeSong(clean)], { type: 'application/json' }), `${song.id}.json`);
  });
  $('#songDelete').addEventListener('click', async () => {
    if (!confirm(`Delete "${song.title}" from this phone? Your practice history for it stays.`)) return;
    await deleteSong(song.id);
    closeSong();
    refresh();
  });

  // ---------- score (OpenSheetMusicDisplay) ----------
  async function renderScore() {
    if (!song) return;
    const token = ++renderToken;
    const box = $('#songScore');
    const a = Math.min(ui.from, ui.to), b = Math.max(ui.from, ui.to);
    $('#songScoreStatus').textContent = 'Drawing the score…';
    try {
      await loadOsmd();
      if (token !== renderToken) return;
      const width = box.clientWidth || 360;
      const perLine = width < 600 ? 2 : 4;
      if (!osmd || osmdSongId !== song.id) {
        box.innerHTML = '';
        osmd = new self.opensheetmusicdisplay.OpenSheetMusicDisplay(box, {
          autoResize: false, backend: 'svg', drawTitle: false, drawSubtitle: false, drawComposer: false, drawLyricist: false,
          drawCredits: false, drawPartNames: false, drawPartAbbreviations: false, drawMeasureNumbers: true, drawingParameters: 'compacttight',
        });
        await osmd.load(song.musicxml);
        osmdSongId = song.id;
        if (token !== renderToken) return;
      }
      const toNum = (i) => Number(song._measures[i - 1]?.number) || i;
      osmd.setOptions({ drawFromMeasureNumber: toNum(a), drawUpToMeasureNumber: toNum(b) });
      osmd.EngravingRules.RenderXMeasuresPerLineAkaSystem = perLine;
      osmd.zoom = width < 600 ? Math.max(0.6, Math.min(0.85, width / 480)) : Math.max(0.9, Math.min(1.35, width / 820));
      osmd.render();
      $('#songScoreStatus').textContent = '';
    } catch (err) {
      $('#songScoreStatus').textContent = `The score could not be drawn: ${err.message || err}`;
    }
  }
  let resizeTimer = 0;
  let lastWidth = 0;
  new ResizeObserver(() => {
    const w = $('#songScore').clientWidth;
    if (!song || Math.abs(w - lastWidth) < 20) return;
    lastWidth = w;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderScore, 250);
  }).observe($('#songScore'));

  // ---------- listen ----------
  function rangeQ() {
    const a = Math.min(ui.from, ui.to), b = Math.max(ui.from, ui.to);
    const ma = song._measures[a - 1], mb = song._measures[b - 1];
    return [ma.startQ, mb.startQ + mb.lengthQ];
  }

  function pianoNotes(q0, q1) {
    const want = (h) => ui.hands === 'both' || h === ui.hands;
    if (song._ref) return song._ref.filter((n) => n.startQ >= q0 - 1e-6 && n.startQ < q1 - 1e-6 && want(n.hand)).map((n) => ({ q: n.startQ, d: n.durQ, midi: n.midi, vel: n.velocity }));
    return song._notes.filter((n) => n.sounding && n.startQ >= q0 - 1e-6 && n.startQ < q1 - 1e-6 && want(n.staff === 1 ? 'right' : 'left'))
      .map((n) => ({ q: n.startQ, d: n.soundingDurQ, midi: n.midi, vel: 72 }));
  }

  function startListen() {
    stopListen();
    const [q0, q1] = rangeQ();
    const msPerQ = 60000 / bpm();
    const t0 = performance.now() + 400;
    const at = (q) => t0 + (q - q0) * msPerQ;
    const onPiano = deps.soundsOnPiano();
    const timers = [];
    const notes = pianoNotes(q0, q1);
    if (onPiano) {
      for (const n of notes) {
        midi.sendRaw([0x90, n.midi, n.vel], at(n.q));
        midi.sendRaw([0x80, n.midi, 0], at(n.q) + Math.max(60, n.d * msPerQ) - 5);
      }
      // sustain pedal from the reference, on the piano channel
      for (const [ps, pe] of song.reference?.pedal?.rows || []) {
        if (pe <= q0 || ps >= q1) continue;
        midi.sendRaw([0xb0, 64, 127], at(Math.max(ps, q0)));
        midi.sendRaw([0xb0, 64, 0], at(Math.min(pe, q1)));
      }
      if (ui.band && song.reference?.accompaniment) {
        const acc = song.reference.accompaniment;
        const bandCh = new Set(acc.channels.map((c) => c.channel));
        // controller/program state at the start of the selection, then everything inside it
        const state = new Map();
        for (const [q, st, d1, d2] of acc.events.rows) {
          const ch = (st & 0x0f) + 1;
          if (!bandCh.has(ch)) continue;
          if (q <= q0) state.set(`${st}:${(st & 0xf0) === 0xb0 ? d1 : ''}`, [st, d1, d2]);
          else if (q < q1) midi.sendRaw(d2 == null ? [st, d1] : [st, d1, d2], at(q));
        }
        for (const ev of state.values()) midi.sendRaw(ev[2] == null ? [ev[0], ev[1]] : ev, t0 - 200);
        for (const [q, d, m, v, ch] of acc.notes.rows) {
          if (q < q0 - 1e-6 || q >= q1 - 1e-6) continue;
          midi.sendRaw([0x90 | (ch - 1), m, v], at(q));
          midi.sendRaw([0x80 | (ch - 1), m, 0], at(q) + Math.max(40, d * msPerQ) - 5);
        }
      }
    } else {
      const c = audio();
      const base = c ? c.currentTime + 0.4 : 0;
      for (const n of notes) playNote(n.midi, base + (n.q - q0) * msPerQ / 1000, Math.max(0.12, n.d * msPerQ / 1000), 0.06 + 0.3 * (n.vel / 127));
      if (ui.band) deps.toast('The band plays only on the connected piano', 4000);
    }
    // follow the playing measure on the strip
    const a = Math.min(ui.from, ui.to), b = Math.max(ui.from, ui.to);
    for (let i = a; i <= b; i++) {
      const m = song._measures[i - 1];
      timers.push(setTimeout(() => markPlaying(i), at(m.startQ) - performance.now()));
    }
    timers.push(setTimeout(stopListen, at(q1) - performance.now() + 600));
    playing = { timers, onPiano, band: ui.band };
    $('#songListen').textContent = '■ Stop';
  }

  function markPlaying(i) {
    document.querySelectorAll('#songMeasures .mbox').forEach((el) => el.classList.toggle('playing', Number(el.dataset.m) === i));
  }

  function stopListen() {
    if (!playing) return;
    playing.timers.forEach(clearTimeout);
    stopAll();
    if (playing.onPiano) {
      midi.sendRaw([0xb0, 64, 0]);
      midi.sendRaw([0xb0, 123, 0]);
      if (playing.band) for (const c of song?.reference?.accompaniment?.channels || []) midi.sendRaw([0xb0 | (c.channel - 1), 123, 0]);
    }
    playing = null;
    markPlaying(-1);
    $('#songListen').textContent = '▶ Listen';
  }

  $('#songListen').addEventListener('click', () => (playing ? stopListen() : startListen()));

  return {
    show() { refresh(); if (song) renderScore(); },
    hide() { stopListen(); },
  };
}
