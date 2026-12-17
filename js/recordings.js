// Music recorder data: storage (own IndexedDB database, separate from backups and practice history),
// MIDI → notes/pedal analysis, the "Send to AI" text file, and Standard MIDI File export.
import { reportStorageError } from './log.js';
import { isoLocal, timeZone } from './runlog.js';
import { midiName } from './music.js';

const DB_NAME = 'note-trainer-recordings';
let dbp = null;

function db() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('recordings', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function tx(mode, fn) {
  return db().then((d) => new Promise((resolve, reject) => {
    const t = d.transaction('recordings', mode);
    const r = fn(t.objectStore('recordings'));
    t.oncomplete = () => resolve(r && 'result' in r ? r.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('aborted'));
  }));
}

export const saveRecording = (rec) => tx('readwrite', (s) => s.put(rec)).catch((e) => { reportStorageError('The recording', e); throw e; });
export const deleteRecording = (id) => tx('readwrite', (s) => s.delete(id));
export const listRecordings = () => tx('readonly', (s) => s.getAll()).then((l) => (l || []).sort((a, b) => b.id - a.id));

// ---------------------------------------------------------------------------------------------
// Finalising raw capture: raw = [arrivalPerf, deviceMs|null, b0, b1, b2?]
// With Bluetooth the piano's own clock is used: per stretch of continuous clock, offset = the
// smallest (arrival − deviceMs), so intervals between events are exactly the piano's.
// ---------------------------------------------------------------------------------------------
export function finaliseEvents(raw, startPerf) {
  const out = [];
  let seg = [];
  const flush = () => {
    if (!seg.length) return;
    const off = Math.min(...seg.map((e) => e[0] - e[1]));
    for (const e of seg) out.push([e[1] + off - startPerf, e.slice(2), 'piano']);
    seg = [];
  };
  let prevD = null;
  for (const e of raw) {
    if (e[1] == null) { flush(); prevD = null; out.push([e[0] - startPerf, e.slice(2), 'arrival']); continue; }
    const d = e[0] - e[1];
    if (prevD != null && Math.abs(d - prevD) > 300) flush(); // clock restarted (reconnect)
    seg.push(e);
    prevD = d;
  }
  flush();
  out.sort((a, b) => a[0] - b[0]);
  const clocks = new Set(out.map((e) => e[2]));
  return {
    events: out.map(([t, bytes]) => [Math.round(t * 10) / 10, ...bytes]),
    timing: clocks.size === 0 ? null : clocks.size === 1 ? (clocks.has('piano') ? 'piano-clock' : 'arrival') : 'mixed',
  };
}

// ---------------------------------------------------------------------------------------------
// Notes and pedals from events [tMs, status, data1, data2?]
// ---------------------------------------------------------------------------------------------
const CC_NAMES = { 64: 'sustain', 66: 'sostenuto', 67: 'soft' };

export function analyseEvents(events, durationMs) {
  const open = new Map(); // key ch*128+note -> [note objects] FIFO
  const notes = [];
  const controls = [];
  let sustain = false;
  const sustainSpans = [];
  let sustainSince = null;
  for (const ev of events) {
    const [t, st, d1, d2] = ev;
    const type = st & 0xf0;
    const ch = st & 0x0f;
    if (type === 0x90 && d2 > 0) {
      const n = { startMs: t, endMs: null, midi: d1, velocity: d2, releaseVelocity: null, channel: ch + 1, sustainAtStart: sustain };
      const k = ch * 128 + d1;
      (open.get(k) || open.set(k, []).get(k)).push(n);
      notes.push(n);
    } else if (type === 0x80 || (type === 0x90 && d2 === 0)) {
      const q = open.get(ch * 128 + d1);
      const n = q && q.shift();
      if (n) { n.endMs = t; n.releaseVelocity = type === 0x80 ? d2 : null; n.sustainAtRelease = sustain; }
    } else if (type === 0xb0) {
      controls.push({ tMs: t, controller: d1, value: d2, name: CC_NAMES[d1] || null, channel: ch + 1 });
      if (d1 === 64) {
        const down = d2 >= 64;
        if (down && !sustain) sustainSince = t;
        if (!down && sustain) sustainSpans.push([sustainSince, t]);
        sustain = down;
      }
    }
  }
  if (sustain) sustainSpans.push([sustainSince, durationMs]);
  for (const n of notes) {
    if (n.endMs == null) { n.endMs = durationMs; n.unclosed = true; n.sustainAtRelease = false; }
    n.durationMs = Math.round((n.endMs - n.startMs) * 10) / 10;
    // How long it kept sounding: a key released while the sustain pedal is down rings until the pedal comes up.
    const span = sustainSpans.find(([a, b]) => n.endMs >= a && n.endMs < b);
    n.soundingEndMs = span ? span[1] : n.endMs;
  }
  notes.sort((a, b) => a.startMs - b.startMs || a.midi - b.midi);
  return { notes, controls, sustainSpans };
}

// ---------------------------------------------------------------------------------------------
// Heuristic statistics to help the analysis (clearly labelled as computed by the app)
// ---------------------------------------------------------------------------------------------
const q = (arr, p) => { if (!arr.length) return null; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))]; };
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const sd = (a) => { const m = mean(a); return a.length > 1 ? Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)) : null; };
const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

export const CHORD_WINDOW_MS = 40;

export function computeStats(notes, controls, sustainSpans, durationMs) {
  if (!notes.length) return { notes: 0 };
  // onset groups: notes starting within CHORD_WINDOW_MS of the group's first note
  const groups = [];
  for (const n of notes) {
    const g = groups[groups.length - 1];
    if (g && n.startMs - g.startMs <= CHORD_WINDOW_MS) g.notes.push(n);
    else groups.push({ startMs: n.startMs, notes: [n] });
  }
  const iois = groups.slice(1).map((g, i) => g.startMs - groups[i].startMs);
  const third = Math.floor(iois.length / 3);
  const vel = notes.map((n) => n.velocity);
  const low = notes.filter((n) => n.midi < 60), high = notes.filter((n) => n.midi >= 60);
  const chords = groups.filter((g) => g.notes.length > 1);
  const spreads = chords.map((g) => Math.max(...g.notes.map((n) => n.startMs)) - g.startMs);
  // legato: consecutive single notes in the same register; overlap > 0 = legato, gap = detached
  const singles = groups.filter((g) => g.notes.length === 1).map((g) => g.notes[0]);
  const joins = [];
  for (let i = 1; i < singles.length; i++) {
    const a = singles[i - 1], b = singles[i];
    if (Math.abs(a.midi - b.midi) <= 12 && b.startMs - a.startMs < 1500) joins.push(a.endMs - b.startMs);
  }
  const sustainDown = sustainSpans.reduce((s, [a, b]) => s + (b - a), 0);
  const silences = [];
  let lastEnd = notes[0].startMs;
  for (const n of notes) {
    if (n.startMs - lastEnd > 2000) silences.push({ fromMs: r1(lastEnd), durationMs: r1(n.startMs - lastEnd) });
    lastEnd = Math.max(lastEnd, n.soundingEndMs);
  }
  const longestPauses = groups.slice(1).map((g, i) => ({ atMs: r1(g.startMs), afterMs: r1(g.startMs - groups[i].startMs) }))
    .sort((a, b) => b.afterMs - a.afterMs).slice(0, 5);
  const medIoi = q(iois, 0.5);
  return {
    notes: notes.length,
    onsetGroups: groups.length,
    chords: chords.length,
    firstNoteMs: r1(notes[0].startMs),
    lastReleaseMs: r1(Math.max(...notes.map((n) => n.endMs))),
    notesPerSecond: r1(notes.length / Math.max(1, (Math.max(...notes.map((n) => n.endMs)) - notes[0].startMs) / 1000)),
    pitchRange: { lowest: midiName(Math.min(...notes.map((n) => n.midi))), highest: midiName(Math.max(...notes.map((n) => n.midi))) },
    velocity: { mean: r1(mean(vel)), sd: r1(sd(vel)), min: Math.min(...vel), max: Math.max(...vel), p10: q(vel, 0.1), p90: q(vel, 0.9) },
    velocityByRegister: {
      belowMiddleC: low.length ? { notes: low.length, mean: r1(mean(low.map((n) => n.velocity))) } : null,
      middleCAndAbove: high.length ? { notes: high.length, mean: r1(mean(high.map((n) => n.velocity))) } : null,
    },
    interOnsetMs: { median: r1(medIoi), p10: r1(q(iois, 0.1)), p90: r1(q(iois, 0.9)), cv: iois.length > 2 ? r1(sd(iois) / mean(iois)) : null },
    tempoIfMedianIsOneBeat: medIoi ? Math.round(60000 / medIoi) : null,
    tempoDrift: third >= 3 ? { firstThirdMedianIoiMs: r1(q(iois.slice(0, third), 0.5)), lastThirdMedianIoiMs: r1(q(iois.slice(-third), 0.5)) } : null,
    chordSpreadMs: spreads.length ? { median: r1(q(spreads, 0.5)), max: r1(Math.max(...spreads)) } : null,
    articulation: joins.length ? { pairs: joins.length, legatoShare: r1(joins.filter((x) => x > 0).length / joins.length), medianOverlapMs: r1(q(joins, 0.5)) } : null,
    noteDurationMs: { median: r1(q(notes.map((n) => n.durationMs), 0.5)) },
    sustainPedal: { presses: sustainSpans.length, downShare: r1(sustainDown / Math.max(1, durationMs)), medianPressMs: r1(q(sustainSpans.map(([a, b]) => b - a), 0.5)) },
    softPedalUsed: controls.some((c) => c.controller === 67 && c.value >= 64),
    silencesOver2s: silences,
    longestPauses,
  };
}

// ---------------------------------------------------------------------------------------------
// "Send to AI" file
// ---------------------------------------------------------------------------------------------
const README = {
  what: 'A performance recorded from a digital piano (Roland HP704 or another MIDI keyboard) by the Note Trainer app: every key press and release with its velocity, and the pedals. There is no audio; the piano\'s sound settings (tone, touch curve) affect how velocity maps to loudness.',
  tables: 'notes = one row per key press (start, release, duration, velocity, whether the sustain pedal was down); controls = pedal and other controller changes; events = every raw MIDI message in order. Tables are {"columns": [...], "rows": [[...]]}; "dictionary" explains each column. Missing values are null.',
  midiBasics: 'MIDI note numbers: 60 = middle C (C4), +1 per semitone; 21 = A0 (lowest piano key), 108 = C8. Velocity 1–127 = how fast/hard the key was struck (higher = louder). Controller 64 = sustain (damper) pedal, 67 = soft pedal, 66 = sostenuto; value ≥ 64 means down on most pianos (the HP704 sends continuous values for half-pedalling).',
  timing: 'All times are ms from the start of the recording. With Bluetooth MIDI, times come from the piano\'s own clock (timing "piano-clock"), so intervals between notes are as played, without Bluetooth delivery jitter; with "arrival" timing they are when the phone received each message (Bluetooth adds roughly 10–30 ms of jitter).',
  stats: 'stats are heuristics computed by the app to help: onset groups = notes starting within 40 ms of each other (chords); inter-onset intervals are between those groups; tempoIfMedianIsOneBeat assumes the most common interval is one beat (it may be a half or double); "belowMiddleC" vs "middleCAndAbove" is only a rough proxy for left vs right hand; articulation compares consecutive single notes within an octave (positive overlap = legato, negative = detached).',
  limitations: [
    'No audio, so tone quality and the piano\'s own sound are not captured.',
    'Which hand played a note is not known.',
    'If the phone screen turned off or the app went to the background, Bluetooth messages may have been delayed or lost (see backgroundMs).',
    'The piece and the intended score are not included; the player\'s description is in "player".',
  ],
};

const NOTE_COLS = [
  ['index', 'Note number in time order (0-based).', 'integer'],
  ['startMs', 'Key pressed, ms from recording start.', 'ms'],
  ['endMs', 'Key released (or end of recording if never released).', 'ms'],
  ['durationMs', 'endMs − startMs (how long the key was held).', 'ms'],
  ['soundingEndMs', 'When the note stopped sounding: the release, or later if the sustain pedal was down at release.', 'ms'],
  ['midi', 'MIDI note number (60 = middle C).', '21–108'],
  ['name', 'Note name with octave (sharps for black keys).', 'e.g. C4, F♯5'],
  ['velocity', 'Key strike velocity (loudness).', '1–127'],
  ['releaseVelocity', 'Release velocity if the piano sends it.', '0–127 | null'],
  ['sustainAtStart', 'Sustain pedal down when the key was pressed.', 'boolean'],
  ['sustainAtRelease', 'Sustain pedal down when the key was released.', 'boolean'],
  ['unclosed', 'No release was received before the recording ended.', 'boolean'],
  ['channel', 'MIDI channel.', '1–16'],
];
const CONTROL_COLS = [
  ['tMs', 'Time, ms from recording start.', 'ms'],
  ['controller', 'MIDI controller number.', '0–127'],
  ['name', 'sustain (64), sostenuto (66), soft (67), otherwise null.', 'text | null'],
  ['value', 'Controller value (≥ 64 = down for pedals).', '0–127'],
  ['channel', 'MIDI channel.', '1–16'],
];
const EVENT_COLS = [
  ['tMs', 'Time, ms from recording start.', 'ms'],
  ['type', 'noteOn, noteOff, control, program, pitchBend, aftertouch, polyAftertouch.', 'text'],
  ['channel', 'MIDI channel.', '1–16'],
  ['data1', 'Note number / controller / program.', '0–127'],
  ['data2', 'Velocity / value (null for 1-byte messages).', '0–127 | null'],
];
const TYPE = { 0x80: 'noteOff', 0x90: 'noteOn', 0xa0: 'polyAftertouch', 0xb0: 'control', 0xc0: 'program', 0xd0: 'aftertouch', 0xe0: 'pitchBend' };
const tbl = (cols, rows) => ({ columns: cols.map((c) => c[0]), rows });
const dict = (cols) => Object.fromEntries(cols.map(([k, m, v]) => [k, { meaning: m, values: v }]));
const fmtDur = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export function recordingFileName(rec) {
  const d = new Date(rec.startedAt);
  const p = (n) => String(n).padStart(2, '0');
  return `note-trainer-recording-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

export function buildRecordingText(rec, appVersion) {
  const { notes, controls, sustainSpans } = analyseEvents(rec.events, rec.durationMs);
  const stats = computeStats(notes, controls, sustainSpans, rec.durationMs);
  const doc = {
    format: 'note-trainer-recording',
    formatVersion: 1,
    request: {
      toTheAssistant: 'Please analyse this piano performance and help the player improve. The player is an adult learner practising on a digital piano.',
      pleaseInclude: [
        'What was played: identify the piece or passage if you can (the player\'s description is in "player.title"), key, metre and approximate tempo.',
        'Strengths: what went well.',
        'Problems, each with the time (mm:ss from the start) where it happens: uneven or rushed/dragging timing and tempo drift, hesitations and stops, probable wrong or corrected notes, uneven dynamics or balance between hands, articulation (legato vs detached), pedalling (too long, blurred harmonies, late changes), chords not played together.',
        'Suggestions how to improve play: concrete practice steps for the next sessions (what to practise, how, at what tempo, for how long), ordered by impact.',
        'If the player gave a focus in "player.focus", address it first.',
        'Say clearly when a conclusion is uncertain because there is no score or audio.',
      ],
    },
    player: { name: rec.playerName || null, title: rec.title || null, focus: rec.focus || null },
    recording: {
      recordedAt: isoLocal(rec.startedAt), timeZone: timeZone(), durationMs: Math.round(rec.durationMs), duration: fmtDur(rec.durationMs),
      device: rec.deviceName || null, source: rec.source || null, timing: rec.timing || null,
      backgroundMs: rec.backgroundMs ?? null, interrupted: !!rec.interrupted, appVersion: rec.appVersion || appVersion || null,
    },
    readme: README,
    dictionary: { notes: dict(NOTE_COLS), controls: dict(CONTROL_COLS), events: dict(EVENT_COLS) },
    stats,
    notes: tbl(NOTE_COLS, notes.map((n, i) => [i, r1(n.startMs), r1(n.endMs), n.durationMs, r1(n.soundingEndMs), n.midi, midiName(n.midi), n.velocity,
      n.releaseVelocity, n.sustainAtStart, !!n.sustainAtRelease, !!n.unclosed, n.channel])),
    controls: tbl(CONTROL_COLS, controls.map((c) => [r1(c.tMs), c.controller, c.name, c.value, c.channel])),
    events: tbl(EVENT_COLS, rec.events.map(([t, st, d1, d2]) => [t, TYPE[st & 0xf0] === 'noteOn' && d2 === 0 ? 'noteOff' : TYPE[st & 0xf0], (st & 0x0f) + 1, d1, d2 ?? null])),
  };
  return serialize(doc);
}

function serialize(doc) {
  const parts = ['{'];
  const keys = Object.keys(doc);
  keys.forEach((k, i) => {
    const v = doc[k];
    const comma = i < keys.length - 1 ? ',' : '';
    if (v && Array.isArray(v.columns) && Array.isArray(v.rows)) {
      parts.push(`  ${JSON.stringify(k)}: {`, `    "columns": ${JSON.stringify(v.columns)},`, '    "rows": [');
      v.rows.forEach((r, j) => parts.push(`      ${JSON.stringify(r)}${j < v.rows.length - 1 ? ',' : ''}`));
      parts.push('    ]', `  }${comma}`);
    } else parts.push(`  ${JSON.stringify(k)}: ${JSON.stringify(v, null, 2).replace(/\n/g, '\n  ')}${comma}`);
  });
  parts.push('}');
  return parts.join('\n');
}

// ---------------------------------------------------------------------------------------------
// Standard MIDI File (format 0, 480 ticks per quarter, 120 BPM → 0.96 ticks per ms)
// ---------------------------------------------------------------------------------------------
export function buildMidiFile(rec) {
  const PPQ = 480, US_PER_Q = 500000;
  const ticksPerMs = (PPQ * 1000) / US_PER_Q;
  const track = [];
  const vlq = (n) => { const b = [n & 0x7f]; while ((n >>= 7)) b.unshift((n & 0x7f) | 0x80); return b; };
  const name = new TextEncoder().encode(rec.title || 'Note Trainer recording');
  track.push(0, 0xff, 0x03, ...vlq(name.length), ...name);
  track.push(0, 0xff, 0x51, 0x03, (US_PER_Q >> 16) & 0xff, (US_PER_Q >> 8) & 0xff, US_PER_Q & 0xff);
  let last = 0;
  for (const [t, st, d1, d2] of rec.events) {
    const tick = Math.max(last, Math.round(t * ticksPerMs));
    track.push(...vlq(tick - last), st, d1, ...(d2 == null ? [] : [d2]));
    last = tick;
  }
  track.push(0, 0xff, 0x2f, 0x00);
  const len = track.length;
  return new Uint8Array([
    0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, (PPQ >> 8) & 0xff, PPQ & 0xff,
    0x4d, 0x54, 0x72, 0x6b, (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff,
    ...track,
  ]);
}
