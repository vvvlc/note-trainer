// Songs tab (phase 2): import songs, show the score of selected measures, choose hands and tempo, and listen.
import { putSong, listSongs, deleteSong } from './log.js';
import { importSongFiles, summarize } from './song-import.js';
import { rowsOf, serializeSong } from './song-format.js';
import { playNote, audio, stopAll, click, perfToAudio } from './audio.js';
import { RolandTempo } from './roland.js';
import { VirtualKeyboard } from './keyboard.js';
import { loadSongProgress, saveSongProgress } from './store.js';
import { midiName } from './music.js';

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

  // the song page uses a full-height layout (body.songopen) while the Songs tab shows a song
  let visible = false;
  const setLayout = () => document.body.classList.toggle('songopen', visible && !!song);

  function renderList() {
    $('#songsList').hidden = !!song;
    $('#songView').hidden = !song;
    setLayout();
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
    const def = { from: firstWithNotes, to: Math.min(firstWithNotes + 3, s.measures.rows.length), hands: 'both', tempoPct: 100, band: false, loop: false, countIn: false, follow: false, accomp: false };
    try { return { ...def, ...JSON.parse(localStorage.getItem(uiKey(s.id)) || '{}'), picking: false }; } catch { return { ...def, picking: false }; }
  }
  function saveUi() {
    try { localStorage.setItem(uiKey(song.id), JSON.stringify({ from: ui.from, to: ui.to, hands: ui.hands, tempoPct: ui.tempoPct, band: ui.band, loop: !!ui.loop, countIn: !!ui.countIn, follow: !!ui.follow, accomp: !!ui.accomp })); } catch { /* per-device convenience only */ }
  }

  function openSong(s) {
    if (!s) return;
    stopListen();
    wrongMarks = [];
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
    updateKeyboard();
  }

  // the song tempo × the tempo slider, or the piano's own tempo when following it
  function bpm() {
    if (ui.follow && roland.tempo) return roland.tempo;
    return Math.round((song.tempo?.bpm || song.reference?.tempoBpm || 100) * ui.tempoPct / 100);
  }

  // ---------- follow the piano's tempo (Roland SysEx) ----------
  const roland = new RolandTempo(midi);
  function showFollow() {
    const st = { off: '', searching: '· looking for the piano…', ok: `· piano ♩ ${roland.tempo}`, none: '· the piano did not answer', unsupported: '· needs the piano connected over Bluetooth' }[roland.state] || '';
    $('#songFollowState').textContent = ui?.follow ? st : '';
    if (song) { $('#songTempo').disabled = !!(ui.follow && roland.tempo); renderSelection(); }
  }
  function applyFollow() { if (ui?.follow && song) roland.start(); else roland.stop(); showFollow(); }
  roland.addEventListener('change', showFollow);
  roland.addEventListener('tempo', () => {
    showFollow();
    if (!ui?.follow) return;
    // playing: carry on from the current position at the new tempo
    if (playing) startListen(true, currentListenQ());
  });

  function renderSong() {
    const s = song;
    showLoop();
    $('#songCountIn').checked = !!ui.countIn;
    $('#songAccomp').checked = !!ui.accomp;
    $('#songFollow').checked = !!ui.follow;
    applyFollow();
    $('#songTitle').textContent = s.title || 'Untitled';
    $('#songMeta').textContent = `· ${s.composer || ''}${s.composer ? ' · ' : ''}${KEYS[s.key?.fifths] || ''} ${s.key?.mode || ''} · ${s.time.beats}/${s.time.beatType} · ♩ ${s.tempo?.bpm ?? '?'} · ${s._measures.length} measures`;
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
    // compact for the play bar: "m. 9–12"
    $('#songPlayRange').textContent = ui.picking ? '' : a === b ? `m. ${num(a)}` : `m. ${num(a)}–${num(b)}`;
    $('#songPlayTempo').textContent = `♩ ${bpm()}`;
    if (!ui.picking) updateKeyboard();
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
    else { ui.to = i; if (ui.to < ui.from) [ui.from, ui.to] = [ui.to, ui.from]; ui.picking = false; wrongMarks = []; renderScore(); }
    saveUi();
    renderSelection();
  });
  $('#songView').addEventListener('change', (e) => {
    if (!song) return;
    if (e.target.name === 'songHands') { ui.hands = e.target.value; updateKeyboard(); }
    if (e.target.id === 'songBand') ui.band = e.target.checked;
    if (e.target.id === 'songCountIn') ui.countIn = e.target.checked;
    if (e.target.id === 'songAccomp') ui.accomp = e.target.checked;
    if (e.target.id === 'songFollow') { ui.follow = e.target.checked; applyFollow(); }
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
  /** Draw the selected measures; shrink the drawing so one line of music (all staves) fits the score area. */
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
          cursorsOptions: [{ type: 0, color: '#1f8a4c', alpha: 0.55, follow: false }],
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
      const fitHeight = $('#songPaper').clientHeight - 14;
      const sysH = systemHeight();
      if (fitHeight > 40 && sysH > fitHeight) {
        osmd.zoom = Math.max(0.4, osmd.zoom * fitHeight / sysH * 0.97);
        osmd.render();
      }
      lastSize = [box.clientWidth, $('#songPaper').clientHeight];
      applyWrongMarks();
      osmd.cursor?.hide();
      if (!box.contains(measureHi)) box.appendChild(measureHi);
      measureHi.hidden = true;
      $('#songScoreStatus').textContent = '';
    } catch (err) {
      $('#songScoreStatus').textContent = `The score could not be drawn: ${err.message || err}`;
    }
  }
  let resizeTimer = 0;
  let lastSize = [0, 0];
  new ResizeObserver(() => {
    const w = $('#songScore').clientWidth, h = $('#songPaper').clientHeight;
    if (!song || !w || (Math.abs(w - lastSize[0]) < 20 && Math.abs(h - lastSize[1]) < 20)) return;
    lastSize = [w, h];
    clearTimeout(resizeTimer);
    // also while playing (screen rotated): redraw for the new size, then put the cursor back on the music
    resizeTimer = setTimeout(async () => { await renderScore(); playing?.resync?.(); stepping?.resync?.(); }, 250);
  }).observe($('#songPaper'));

  // ⚙ options (hands, tempo, band, file): folded away by default to leave room for the score
  const setOpts = (open) => {
    $('#songOptions').hidden = !open;
    $('#songOpts').setAttribute('aria-expanded', String(open));
    try { localStorage.setItem('nt.songopts', open ? '1' : '0'); } catch { /* per-device convenience */ }
  };
  try { setOpts(localStorage.getItem('nt.songopts') === '1'); } catch { setOpts(false); }
  $('#songOpts').addEventListener('click', () => setOpts($('#songOptions').hidden));

  // ---------- step practice: notes played wrong are marked red on the score ----------
  // [{ measure, q, midis }] for the current round; cleared when a round starts (restart, loop, new start) or the
  // selection changes; put back after every redraw (rotation, end of the run).
  let wrongMarks = [];
  function applyWrongMarks() {
    for (const e of document.querySelectorAll('#songScore .wrong-note')) e.classList.remove('wrong-note');
    if (!osmd?.GraphicSheet || !wrongMarks.length) return;
    const ML = osmd.GraphicSheet.MeasureList;
    for (const w of wrongMarks) {
      for (const gm of ML[w.measure - 1] || []) {
        for (const gse of gm?.staffEntries || []) {
          if (Math.abs(gse.sourceStaffEntry.AbsoluteTimestamp.RealValue * 4 - w.q) > 1e-6) continue;
          for (const gve of gse.graphicalVoiceEntries) {
            for (const n of gve.notes) {
              const sn = n.sourceNote;
              if (sn.isRest() || !w.midis.includes(sn.halfTone + 12)) continue; // OSMD halfTone: C0 = 0, MIDI C0 = 12
              n.getSVGGElement?.()?.classList.add('wrong-note');
            }
          }
        }
      }
    }
  }
  function markWrong(step) {
    if (!wrongMarks.some((w) => w.q === step.q)) wrongMarks.push({ measure: step.measure, q: step.q, midis: [...step.midis] });
    applyWrongMarks();
  }
  function clearWrongMarks() { wrongMarks = []; applyWrongMarks(); }

  // height in px of one line of music (all staves), from the drawn score
  function systemHeight() {
    const svg = $('#songScore svg');
    if (!svg) return 0;
    const staves = Math.max(1, song.parts?.[0]?.staves || osmd.Sheet?.Instruments?.[0]?.Staves?.length || 2);
    const lines = svg.querySelectorAll('g.osmd-staffline').length / staves;
    return lines ? svg.getBoundingClientRect().height / lines : 0;
  }

  // ---------- measure highlight on the score ----------
  const measureHi = document.createElement('div');
  measureHi.className = 'measure-hi';
  measureHi.hidden = true;
  /** Box of measure i (1-based) on the drawn score, in px inside #songScore; null if not drawn.
   *  OSMD draws each staff of a measure as <g id="osmd-m{index}-{staff}"> with the staff lines in .vf-stave. */
  function measureBox(i) {
    const box = $('#songScore'), svg = box.querySelector('svg');
    const staves = svg ? [...svg.querySelectorAll(`g[id^="osmd-m${i - 1}-"] > .vf-stave`)] : [];
    if (!staves.length) return null;
    const rs = staves.map((g) => g.getBoundingClientRect()), b = box.getBoundingClientRect();
    const pad = 12;
    const top = Math.min(...rs.map((r) => r.top)) - pad, bottom = Math.max(...rs.map((r) => r.bottom)) + pad;
    const left = Math.min(...rs.map((r) => r.left)), right = Math.max(...rs.map((r) => r.right));
    return { left: left - b.left + box.scrollLeft, top: top - b.top, width: right - left, height: bottom - top };
  }
  function highlightMeasure(i) {
    const r = i > 0 && measureBox(i);
    measureHi.hidden = !r;
    if (!r) return;
    Object.assign(measureHi.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    // keep the playing line in view
    const pane = $('#songPaper');
    const y = r.top + $('#songScore').getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop;
    if (y < pane.scrollTop || y + r.height > pane.scrollTop + pane.clientHeight) pane.scrollTo({ top: Math.max(0, y - 6), behavior: 'smooth' });
  }

  // ---------- on-screen piano at the bottom (no piano connected) ----------
  const kb = new VirtualKeyboard($('#songKeyboard'), (m) => {
    if (deps.soundsOnPiano()) { midi.sendRaw([0x90, m, 80]); midi.sendRaw([0x80, m, 0], performance.now() + 500); } else playNote(m, 0, 1.0, 0.3);
    stepNote(m, 'onscreen-key');
  });
  const kbVisible = () => !midi.connected || deps.S.alwaysKeyboard;
  function updateKeyboard() {
    const wrap = $('#songKbWrap');
    wrap.hidden = !song || !kbVisible();
    if (wrap.hidden) return;
    const [q0, q1] = rangeQ();
    const ns = pianoNotes(q0, q1);
    const lo = ns.length ? Math.min(...ns.map((n) => n.midi)) : 48, hi = ns.length ? Math.max(...ns.map((n) => n.midi)) : 72;
    kb.build(Math.floor(lo / 12) * 12, Math.floor(hi / 12) * 12 + 11);
  }
  midi.addEventListener('status', () => updateKeyboard());
  let litKeys = new Set();
  function lightKeys(set) {
    for (const m of litKeys) if (!set.has(m)) kb.keys.get(m)?.classList.remove('play');
    for (const m of set) if (!litKeys.has(m)) kb.keys.get(m)?.classList.add('play');
    litKeys = set;
    if (set.size) revealKeys(set);
  }
  // scroll the on-screen piano so these keys are in view
  function revealKeys(set) {
    if ($('#songKbWrap').hidden) return;
    const el = kb.el, keys = [...set].map((m) => kb.keys.get(m)).filter(Boolean);
    if (!keys.length) return;
    const l = Math.min(...keys.map((k) => k.offsetLeft)), r = Math.max(...keys.map((k) => k.offsetLeft + k.offsetWidth));
    if (l < el.scrollLeft || r > el.scrollLeft + el.clientWidth) el.scrollTo({ left: Math.max(0, (l + r) / 2 - el.clientWidth / 2), behavior: 'smooth' });
  }

  // ---------- listen ----------
  function rangeQ() {
    const a = Math.min(ui.from, ui.to), b = Math.max(ui.from, ui.to);
    const ma = song._measures[a - 1], mb = song._measures[b - 1];
    return [ma.startQ, mb.startQ + mb.lengthQ];
  }

  /** side: 'mine' = the chosen hand(s); 'other' = the other hand (the app plays it, when chosen in ⚙). */
  function pianoNotes(q0, q1, side = 'mine') {
    const want = side === 'other' ? (h) => h !== ui.hands : (h) => ui.hands === 'both' || h === ui.hands;
    if (song._ref) return song._ref.filter((n) => n.startQ >= q0 - 1e-6 && n.startQ < q1 - 1e-6 && want(n.hand)).map((n) => ({ q: n.startQ, d: n.durQ, midi: n.midi, vel: n.velocity }));
    return song._notes.filter((n) => n.sounding && n.startQ >= q0 - 1e-6 && n.startQ < q1 - 1e-6 && want(n.staff === 1 ? 'right' : 'left'))
      .map((n) => ({ q: n.startQ, d: n.soundingDurQ, midi: n.midi, vel: 72 }));
  }

  // ⚙ "The app plays the other hand": with Left or Right chosen, the app plays the other hand
  const accompanyOn = () => !!ui?.accomp && ui.hands !== 'both';
  /** Step practice: play the other hand's notes from qa up to qb at the current tempo, starting now. */
  function playAccomp(qa, qb) {
    if (!accompanyOn()) return;
    const msPerQ = 60000 / bpm(), now = performance.now() + 15, onPiano = deps.soundsOnPiano();
    for (const n of pianoNotes(qa, qb, 'other')) {
      const at = now + (n.q - qa) * msPerQ, dur = Math.min(2500, Math.max(80, n.d * msPerQ));
      // sendNote remembers the note, so the piano echoing it back is not taken as the player's note
      if (onPiano) midi.sendNote(n.midi, n.vel, at, dur);
      else { const c = audio(); playNote(n.midi, c ? perfToAudio(at) : 0, dur / 1000, 0.06 + 0.3 * (n.vel / 127)); }
    }
  }

  let startToken = 0;
  /** again: restart or loop inside the play layout (the score is already drawn for it). */
  async function startListen(again = false, fromQ = null) {
    const inPlace = again && document.body.classList.contains('songplay');
    if (fromQ == null) listenPausedQ = null;
    stopListen(inPlace);
    // play layout first (only the music and the keyboard), then draw so one line of music fits the screen
    const token = ++startToken;
    document.body.classList.add('songplay');
    $('#songListen').textContent = '■ Stop';
    if (!inPlace) {
      $('#songPaper').scrollTop = 0;
      await new Promise(requestAnimationFrame);
      await renderScore();
      if (token !== startToken || !document.body.classList.contains('songplay')) return;
    }
    $('#songPlayTempo').textContent = `♩ ${bpm()}`;
    const [qStart, q1] = rangeQ();
    const q0 = fromQ == null ? qStart : Math.max(qStart, Math.min(fromQ, q1));
    const msPerQ = 60000 / bpm();
    let t0 = performance.now() + 400;
    const timers0 = [];
    if (fromQ == null && ui.countIn) t0 = countIn(t0, msPerQ, timers0);
    const at = (q) => t0 + (q - q0) * msPerQ;
    const onPiano = deps.soundsOnPiano();
    const timers = timers0;
    const notes = pianoNotes(q0, q1, accompanyOn() ? 'other' : 'mine'); // with "app plays the other hand": only that hand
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
    // at the end: stop, or (🔁 loop) play the passage again
    timers.push(setTimeout(() => (ui.loop ? startListen(true) : stopListen()), at(q1) - performance.now() + 600));
    playing = { timers, onPiano, band: ui.band, raf: 0, q0, t0, msPerQ, qStart };

    // follow the music: measure on the strip and the score, cursor on the current note, keys on the keyboard
    const a = Math.min(ui.from, ui.to), b = Math.max(ui.from, ui.to);
    // cursor steps of the drawn measures: walk once, then step forward as the music reaches each one
    let cur = osmd?.cursor; // OSMD may replace its cursor when it redraws: looked up again on resync
    const steps = [];
    if (cur) {
      cur.reset();
      while (!cur.Iterator.EndReached && cur.Iterator.CurrentMeasureIndex < b && steps.length < 5000) { steps.push(cur.Iterator.currentTimeStamp.RealValue * 4); cur.next(); }
      cur.reset();
    }
    let step = -1, shownMeasure = 0;
    // after a redraw (screen rotated): start the cursor and highlight again; the next frame catches up
    playing.resync = () => { cur = osmd?.cursor; cur?.reset(); cur?.hide(); step = -1; shownMeasure = 0; };
    const tick = (now) => {
      if (!playing) return;
      const q = q0 + (now - t0) / msPerQ;
      if (q < q0) { playing.raf = requestAnimationFrame(tick); return; } // count-in
      let mi = 0;
      for (let i = a; i <= b; i++) if (song._measures[i - 1].startQ <= q + 1e-6) mi = i;
      if (mi !== shownMeasure) { shownMeasure = mi; markPlaying(mi); highlightMeasure(mi); }
      if (cur && steps.length && q >= steps[0] - 1e-6) {
        if (step < 0) { step = 0; cur.show(); }
        while (step + 1 < steps.length && steps[step + 1] <= q + 1e-6) { cur.next(); step++; }
      }
      lightKeys(new Set(notes.filter((n) => n.q <= q && q < n.q + Math.max(n.d, 0.25)).map((n) => n.midi)));
      playing.raf = requestAnimationFrame(tick);
    };
    playing.raf = requestAnimationFrame(tick);
  }

  // position of Listen now, in quarters
  function currentListenQ() {
    if (!playing) return null;
    return Math.max(playing.q0, playing.q0 + (performance.now() - playing.t0) / playing.msPerQ);
  }

  /** One measure of metronome (the first measure's metre) from time t (ms); returns when the music starts. */
  function countIn(t, msPerQ, timers) {
    const m = song._measures[Math.min(ui.from, ui.to) - 1];
    const beats = m.beats || 4, beatQ = 4 / (m.beatType || 4);
    audio(); // the audio clock must exist before converting times for the clicks
    $('#songPlayTempo').textContent = `count ${'○'.repeat(beats)}`;
    for (let k = 0; k < beats; k++) {
      const at = t + k * beatQ * msPerQ;
      click(perfToAudio(at), k === 0, 0.5);
      timers.push(setTimeout(() => { $('#songPlayTempo').textContent = `count ${'●'.repeat(k + 1)}${'○'.repeat(beats - k - 1)}`; }, Math.max(0, at - performance.now())));
    }
    timers.push(setTimeout(() => { if (!stepping) $('#songPlayTempo').textContent = `♩ ${bpm()}`; }, Math.max(0, t + beats * beatQ * msPerQ - performance.now())));
    return t + beats * beatQ * msPerQ;
  }

  // ⏸ during Listen: stop the sound, keep the score and position; ▶ continues from there
  let listenPausedQ = null;
  function pauseListen() {
    if (!playing) return;
    const q = currentListenQ();
    stopListen(true);
    listenPausedQ = q;
    showPause();
    $('#songPlayTempo').textContent = `⏸ ♩ ${bpm()}`;
  }
  function resumeListen() {
    const q = listenPausedQ;
    listenPausedQ = null;
    showPause();
    startListen(true, q);
  }

  function markPlaying(i) {
    document.querySelectorAll('#songMeasures .mbox').forEach((el) => el.classList.toggle('playing', Number(el.dataset.m) === i));
  }

  /** keepLayout: stop the sound and timers but stay in the play layout (restart / loop). */
  function stopListen(keepLayout = false) {
    if (stepping) {
      stepping.ciTimers?.forEach(clearTimeout);
      if (accompanyOn()) { stopAll(); midi.allNotesOff(); } // the other hand stops too
      stepping = null;
      if (keepLayout) return;
      leavePlayLayout();
      if (loopLast) showResult(loopLast.run, loopLast.list); // looping: the last completed round
      loopLast = null;
      return;
    }
    if (keepLayout && !playing) return;
    if (!keepLayout) listenPausedQ = null;
    if (!playing) {
      if (document.body.classList.contains('songplay')) { startToken++; leavePlayLayout(); } // stopped while preparing
      return;
    }
    playing.timers.forEach(clearTimeout);
    cancelAnimationFrame(playing.raf);

    stopAll();
    if (playing.onPiano) {
      midi.sendRaw([0xb0, 64, 0]);
      midi.sendRaw([0xb0, 123, 0]);
      if (playing.band) for (const c of song?.reference?.accompaniment?.channels || []) midi.sendRaw([0xb0 | (c.channel - 1), 123, 0]);
    }
    playing = null;
    markPlaying(-1);
    if (!keepLayout) leavePlayLayout();
  }
  function leavePlayLayout() {
    document.body.classList.remove('songpaused');
    $('#songListen').textContent = '▶ Listen';
    listenPausedQ = null;
    document.body.classList.remove('songplay', 'songstep');
    showPause();
    kb.clearMarks();
    markPlaying(-1);
    osmd?.cursor?.hide();
    measureHi.hidden = true;
    lightKeys(new Set());
    if (song) renderScore(); // back to the normal size
  }

  // ---------- step mode: the cursor waits for each note or chord of the chosen hands ----------
  const SLOW_MS = 3000; // a step that takes longer than this counts as a hesitation
  let stepping = null;
  let loopRound = 0; // 🔁 loop: round number of step practice
  let loopLast = null; // last completed round while looping, shown when stopping
  const stepStatus = (st) => `${st.paused ? '⏸ ' : ''}${ui.loop && loopRound > 1 ? `🔁${loopRound} · ` : ''}${st.i + 1}/${st.steps.length} · ✗${st.wrong}`;
  // ⏸ pause: the score and cursor stay, notes played are ignored and the hesitation clock stops
  function setPaused(on) {
    const st = stepping;
    if (!st || !!st.paused === on) return;
    const now = performance.now();
    if (on) st.pausedAt = now;
    else {
      const d = now - st.pausedAt;
      st.readyAt += d; st.started += d; // paused time is not thinking time
    }
    st.paused = on;
    showPause();
    $('#songPlayTempo').textContent = stepStatus(st);
  }
  function showPause() {
    const on = document.body.classList.contains('songstep') ? !!stepping?.paused : listenPausedQ != null;
    const b = $('#songPlayPause');
    b.setAttribute('aria-pressed', String(on));
    b.textContent = on ? '▶' : '⏸';
    b.setAttribute('aria-label', on ? 'Resume' : 'Pause');
    b.title = on ? 'Resume: count what you play again' : 'Pause: keep the score, ignore what you play until you resume';
    document.body.classList.toggle('songpaused', on);
  }

  /** Steps of the selected measures: the struck score notes (tie continuations excluded) grouped by onset. */
  function buildSteps(q0, q1) {
    const want = (h) => ui.hands === 'both' || h === ui.hands;
    const by = new Map();
    for (const n of song._notes) {
      if (!n.sounding || n.midi == null || n.startQ < q0 - 1e-6 || n.startQ >= q1 - 1e-6 || !want(n.staff === 1 ? 'right' : 'left')) continue;
      const k = Math.round(n.startQ * 192);
      if (!by.has(k)) by.set(k, { q: n.startQ, measure: n.measure, midis: new Set() });
      by.get(k).midis.add(n.midi);
    }
    return [...by.values()].sort((x, y) => x.q - y.q);
  }

  /** again: restart or next loop round inside the play layout (the score is already drawn). */
  async function startStep(again = false) {
    const inPlace = again && document.body.classList.contains('songplay');
    if (!inPlace) { loopRound = 0; loopLast = null; }
    stopListen(inPlace);
    clearWrongMarks(); // a new round starts clean
    const token = ++startToken;
    document.body.classList.add('songplay', 'songstep');
    $('#songResult').hidden = true;
    if (!inPlace) {
      $('#songPaper').scrollTop = 0;
      await new Promise(requestAnimationFrame);
      await renderScore();
      if (token !== startToken || !document.body.classList.contains('songplay')) return;
    } else {
      $('#songPaper').scrollTo({ top: 0, behavior: 'smooth' });
      osmd?.cursor?.reset();
    }
    loopRound++;
    const [q0, q1] = rangeQ();
    const steps = buildSteps(q0, q1);
    if (!steps.length) { leavePlayLayout(); deps.toast('No notes for this hand in these measures', 4000); return; }
    const a = Math.min(ui.from, ui.to), b = Math.max(ui.from, ui.to);
    // cursor positions (quarters) of the drawn measures, walked once
    const cq = [];
    const c0 = osmd?.cursor;
    if (c0) {
      c0.reset();
      while (!c0.Iterator.EndReached && c0.Iterator.CurrentMeasureIndex < b && cq.length < 5000) { cq.push(c0.Iterator.currentTimeStamp.RealValue * 4); c0.next(); }
      c0.reset(); c0.hide();
    }
    stepping = {
      steps, i: 0, got: new Set(), wrong: 0, slow: 0, wrongHere: 0, started: performance.now(), readyAt: 0, doneAt: 0,
      per: new Map(), a, b, hands: ui.hands, cq, cstep: -1, wrongNotes: [],
    };
    stepping.resync = () => { if (!stepping) return; stepping.cstep = -1; showStep(false); };
    stepping.q1 = q1;
    showPause();
    showStep(true);
    // the other hand's notes before your first note
    const leadIn = () => playAccomp(q0, steps[0].q);
    if (!ui.countIn) leadIn();
    if (ui.countIn) {
      // one measure of metronome first; notes played meanwhile are ignored
      const st = stepping;
      st.counting = true;
      st.ciTimers = [];
      const end = countIn(performance.now() + 300, 60000 / bpm(), st.ciTimers);
      st.ciTimers.push(setTimeout(() => {
        if (stepping !== st) return;
        st.counting = false;
        st.readyAt = performance.now(); st.started = st.readyAt;
        $('#songPlayTempo').textContent = stepStatus(st);
        leadIn();
      }, Math.max(0, end - performance.now())));
    }
  }

  function syncCursor(q) {
    const st = stepping, cur = osmd?.cursor;
    if (!cur || !st.cq.length) return;
    if (st.cstep < 0) { cur.reset(); cur.show(); st.cstep = 0; }
    while (st.cstep + 1 < st.cq.length && st.cq[st.cstep + 1] <= q + 1e-6) { cur.next(); st.cstep++; }
  }

  function perMeasure(m) {
    const p = stepping.per.get(m) || { wrong: 0, slow: 0, steps: 0 };
    stepping.per.set(m, p);
    return p;
  }

  function showStep(fresh) {
    const st = stepping, step = st.steps[st.i];
    syncCursor(step.q);
    markPlaying(step.measure);
    highlightMeasure(step.measure);
    kb.clearMarks();
    for (const m of st.got) kb.mark(m, 'good');
    if (st.wrongHere) showHint(); else { lightKeys(new Set()); revealKeys(step.midis); }
    $('#songPlayTempo').textContent = stepStatus(st);
    if (fresh) st.readyAt = performance.now();
  }

  // after a wrong note: light the keys to play (and scroll them into view)
  function showHint() {
    const step = stepping.steps[stepping.i];
    for (const m of step.midis) if (!stepping.got.has(m)) kb.mark(m, 'hint');
    lightKeys(new Set([...step.midis].filter((m) => !stepping.got.has(m))));
  }

  function stepNote(m) {
    const st = stepping;
    if (!st || st.paused || st.counting || st.i >= st.steps.length || !st.readyAt) return;
    const now = performance.now();
    const step = st.steps[st.i];
    if (step.midis.has(m)) {
      if (st.got.has(m)) return;
      st.got.add(m);
      kb.mark(m, 'good');
      if (st.got.size < step.midis.size) return;
      // step complete
      const p = perMeasure(step.measure);
      p.steps++;
      if (now - st.readyAt > SLOW_MS) { st.slow++; p.slow++; }
      st.prev = step.midis; st.doneAt = now;
      playAccomp(step.q, st.steps[st.i + 1]?.q ?? st.q1); // the other hand, up to your next note
      st.i++; st.got = new Set(); st.wrongHere = 0;
      if (st.i >= st.steps.length) { finishStep(); return; }
      showStep(true);
      return;
    }
    // a late note of the chord just finished (rolled chord) is not a mistake
    if (st.prev?.has(m) && now - st.doneAt < 300) return;
    st.wrong++; st.wrongHere++;
    perMeasure(step.measure).wrong++;
    st.wrongNotes.push({ measure: step.measure, played: m, expected: [...step.midis] });
    markWrong(step);
    kb.mark(m, 'bad');
    setTimeout(() => kb.keys.get(m)?.classList.remove('bad'), 500);
    const paper = $('#songPaper');
    paper.classList.remove('flash-bad'); void paper.offsetWidth; paper.classList.add('flash-bad');
    showHint();
    $('#songPlayTempo').textContent = stepStatus(st);
  }

  function finishStep() {
    const st = stepping;
    stepping = null;
    const num = (i) => song._measures[i - 1]?.number ?? String(i);
    const per = {};
    for (const [m, p] of st.per) if (p.wrong || p.slow) per[num(m)] = { wrong: p.wrong, slow: p.slow };
    const run = {
      t: Date.now(), mode: 'step', from: num(st.a), to: num(st.b), hands: st.hands, steps: st.steps.length,
      wrong: st.wrong, slow: st.slow, ms: Math.round(performance.now() - st.started), measures: per,
    };
    const prog = loadSongProgress();
    const list = (prog[song.id] ||= []);
    list.push(run);
    if (list.length > 500) list.splice(0, list.length - 500);
    saveSongProgress(prog);
    if (ui.loop) {
      // 🔁 loop: short result, then the passage again
      loopLast = { run, list };
      deps.toast(run.wrong || run.slow ? `Round ${loopRound}: ✗ ${run.wrong} wrong · ${run.slow} hesitations` : `Round ${loopRound}: ✓ clean!`, 2500);
      setTimeout(() => { if (!stepping && document.body.classList.contains('songstep')) startStep(true); }, 900);
      return;
    }
    leavePlayLayout();
    showResult(run, list);
  }

  const HANDS = { right: 'right hand', left: 'left hand', both: 'both hands' };
  function showResult(run, list) {
    const same = list.filter((r) => r.mode === 'step' && r.from === run.from && r.to === run.to && r.hands === run.hands);
    const trouble = Object.entries(run.measures).sort((x, y) => (y[1].wrong * 2 + y[1].slow) - (x[1].wrong * 2 + x[1].slow));
    const clean = !run.wrong && !run.slow;
    const prev = same.length > 1 ? same[same.length - 2] : null;
    const trend = prev ? ` · last time ✗ ${prev.wrong}, slow ${prev.slow}` : '';
    $('#songResult').innerHTML = `<div class="song-result-head"><b>${clean ? '✓ Clean run!' : 'Step practice done'}</b>
      <button type="button" class="small ghost" data-res="close" aria-label="Close">✕</button></div>
      <div class="small-text">Measures ${esc(run.from)}–${esc(run.to)}, ${HANDS[run.hands]} · ${run.steps} notes/chords in ${Math.round(run.ms / 1000)} s ·
        <b class="${run.wrong ? 'bad' : 'ok'}">✗ ${run.wrong} wrong</b> · <b class="${run.slow ? 'bad' : 'ok'}">${run.slow} hesitations</b>${trend} · run ${same.length}</div>
      ${trouble.length ? `<div class="small-text">Work on: ${trouble.slice(0, 6).map(([m, p]) => `m. ${esc(m)} (${[p.wrong ? `✗${p.wrong}` : '', p.slow ? `slow ${p.slow}` : ''].filter(Boolean).join(', ')})`).join(' · ')}</div>` : ''}
      <div class="btn-row"><button type="button" class="small primary" data-res="again">↻ Again</button></div>`;
    $('#songResult').hidden = false;
    // mark the measures that need work on the picker
    const bad = new Set(trouble.map(([m]) => m));
    document.querySelectorAll('#songMeasures .mbox').forEach((el) => el.classList.toggle('trouble', bad.has(el.textContent)));
  }
  $('#songResult').addEventListener('click', (e) => {
    const b = e.target.closest('[data-res]');
    if (!b) return;
    if (b.dataset.res === 'again') startStep();
    $('#songResult').hidden = true;
  });

  midi.addEventListener('note', (e) => { if (e.detail.source !== 'onscreen-key') stepNote(e.detail.midi); });
  $('#songStep').addEventListener('click', () => (stepping ? stopListen() : startStep()));

  $('#songListen').addEventListener('click', () => (playing ? stopListen() : startListen()));
  $('#songPlayStop').addEventListener('click', () => stopListen());
  $('#songPlayPause').addEventListener('click', () => {
    if (document.body.classList.contains('songstep')) setPaused(!stepping?.paused);
    else if (listenPausedQ != null) resumeListen();
    else pauseListen();
  });
  // ↻ Restart: the same passage again from the first note (step practice, without saving the run; or Listen)
  $('#songPlayRestart').addEventListener('click', () => {
    if (document.body.classList.contains('songstep')) { loopRound = Math.max(0, loopRound - 1); startStep(true); } else if (document.body.classList.contains('songplay')) startListen(true);
  });
  // 🔁 loop: repeat the passage (Listen) or start step practice again after each round; remembered per song
  const showLoop = () => $('#songPlayLoop').setAttribute('aria-pressed', String(!!ui?.loop));
  $('#songPlayLoop').addEventListener('click', () => {
    if (!song) return;
    ui.loop = !ui.loop;
    saveUi();
    showLoop();
    deps.toast(ui.loop ? '🔁 Loop on: the passage repeats until you stop' : 'Loop off', 2000);
  });

  return {
    show() { visible = true; setLayout(); refresh(); if (song) { renderScore(); updateKeyboard(); } },
    hide() { stopListen(); visible = false; setLayout(); },
  };
}
