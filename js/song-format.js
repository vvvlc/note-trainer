// Song format: converts a MusicXML score (notation) + a MIDI file (reference performance) into one
// self-contained JSON song ("note-trainer-song" v1). No DOM needed, so it runs in the app and in Node
// (tools/convert-song.mjs). Times in the song are in quarter notes from the start of measure 1 ("Q").

export const SONG_FORMAT = 'note-trainer-song';
export const SONG_FORMAT_VERSION = 1;

// ---------------------------------------------------------------------------------------------
// Minimal XML parser (elements, attributes, text, entities; skips declarations, comments, CDATA kept as text)
// ---------------------------------------------------------------------------------------------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e] ?? m);

export function parseXml(text) {
  const root = { name: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>]*>|<\?[\s\S]*?\?>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(text))) {
    const top = stack[stack.length - 1];
    if (m[1] != null) top.text += m[1];
    else if (m[2]) { if (stack.length > 1) stack.pop(); }
    else if (m[3]) {
      const attrs = {};
      for (const a of m[4].matchAll(/([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) attrs[a[1]] = decode(a[3] ?? a[4]);
      const el = { name: m[3], attrs, children: [], text: '' };
      top.children.push(el);
      if (!m[5]) stack.push(el);
    } else if (m[6]) top.text += decode(m[6]);
  }
  return root;
}
const kids = (el, name) => el.children.filter((c) => c.name === name);
const kid = (el, name) => el.children.find((c) => c.name === name);
const txt = (el, name) => { const k = name ? kid(el, name) : el; return k ? k.text.trim() : null; };
const num = (el, name) => { const t = txt(el, name); return t == null || t === '' ? null : Number(t); };

const STEP_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const r6 = (x) => Math.round(x * 1e6) / 1e6;

// ---------------------------------------------------------------------------------------------
// MusicXML (score-partwise) → measures, notes, rests
// ---------------------------------------------------------------------------------------------
export function parseMusicXml(text) {
  const doc = parseXml(text);
  const score = kid(doc, 'score-partwise');
  if (!score) throw new Error('Not a MusicXML score-partwise file (timewise files are not supported)');
  const work = kid(score, 'work');
  const ident = kid(score, 'identification');
  const meta = {
    title: (work && txt(work, 'work-title')) || txt(score, 'movement-title') || null,
    composer: ident ? (kids(ident, 'creator').find((c) => c.attrs.type === 'composer')?.text.trim() || null) : null,
    arranger: ident ? (kids(ident, 'creator').find((c) => c.attrs.type === 'arranger')?.text.trim() || null) : null,
    software: ident && kid(ident, 'encoding') ? txt(kid(ident, 'encoding'), 'software') : null,
    rights: ident ? txt(ident, 'rights') : null,
  };
  const parts = kids(score, 'part');
  if (!parts.length) throw new Error('The score has no parts');
  const measures = [];
  const notes = [];
  const rests = [];
  let tempo = null;
  let staffBase = 0;
  for (const part of parts) {
    let divisions = 1, fifths = 0, mode = 'major', beats = 4, beatType = 4, staves = 1;
    const clefs = {};
    let measureStartQ = 0;
    kids(part, 'measure').forEach((meas, mi) => {
      let pos = 0, maxPos = 0, lastStart = 0;
      const startQ = measureStartQ;
      for (const el of meas.children) {
        if (el.name === 'attributes') {
          divisions = num(el, 'divisions') ?? divisions;
          const key = kid(el, 'key');
          if (key) { fifths = num(key, 'fifths') ?? fifths; mode = txt(key, 'mode') || mode; }
          const time = kid(el, 'time');
          if (time) { beats = num(time, 'beats') ?? beats; beatType = num(time, 'beat-type') ?? beatType; }
          staves = num(el, 'staves') ?? staves;
          for (const c of kids(el, 'clef')) {
            const sign = txt(c, 'sign'), line = num(c, 'line');
            clefs[Number(c.attrs.number || 1)] = sign === 'G' ? 'treble' : sign === 'F' ? 'bass' : sign === 'C' ? (line === 3 ? 'alto' : 'tenor') : 'percussion';
          }
        } else if (el.name === 'backup') pos -= num(el, 'duration') || 0;
        else if (el.name === 'forward') { pos += num(el, 'duration') || 0; maxPos = Math.max(maxPos, pos); }
        else if (el.name === 'direction' || el.name === 'sound') {
          const snd = el.name === 'sound' ? el : kid(el, 'sound');
          if (snd && snd.attrs.tempo && tempo == null) tempo = Number(snd.attrs.tempo);
        } else if (el.name === 'note') {
          const isChord = !!kid(el, 'chord');
          const isGrace = !!kid(el, 'grace');
          const dur = isGrace ? 0 : num(el, 'duration') || 0;
          const start = isChord ? lastStart : pos;
          if (!isChord) { lastStart = pos; pos += dur; maxPos = Math.max(maxPos, pos); }
          const staff = staffBase + (num(el, 'staff') || 1);
          const voice = num(el, 'voice') || 1;
          const base = { measure: mi + 1, measureNumber: meas.attrs.number ?? String(mi + 1), startQ: r6(startQ + start / divisions), beatQ: r6(start / divisions), durQ: r6(dur / divisions), staff, voice };
          const pitch = kid(el, 'pitch');
          if (kid(el, 'rest') || !pitch) { rests.push(base); continue; }
          const step = txt(pitch, 'step'), alter = num(pitch, 'alter') || 0, octave = num(pitch, 'octave');
          const ties = kids(el, 'tie').map((t) => t.attrs.type);
          const tie = ties.includes('start') && ties.includes('stop') ? 'both' : ties.includes('start') ? 'start' : ties.includes('stop') ? 'stop' : null;
          const tm = kid(el, 'time-modification');
          notes.push({
            ...base, midi: (octave + 1) * 12 + STEP_PC[step] + alter, step, alter, octave,
            type: txt(el, 'type'), dots: kids(el, 'dot').length, chord: isChord, grace: isGrace, tie,
            accidental: txt(el, 'accidental'), clef: clefs[num(el, 'staff') || 1] || null,
            tuplet: tm ? `${num(tm, 'actual-notes')}:${num(tm, 'normal-notes')}` : null,
          });
        }
      }
      const nominal = (beats * 4) / beatType;
      const lengthQ = r6(Math.max(maxPos / divisions, 0) || nominal);
      if (staffBase === 0) measures.push({ index: mi + 1, number: meas.attrs.number ?? String(mi + 1), startQ: r6(startQ), lengthQ, beats, beatType, fifths, mode, implicit: meas.attrs.implicit === 'yes' });
      measureStartQ += lengthQ;
    });
    staffBase += Math.max(1, staves);
  }
  notes.sort((a, b) => a.startQ - b.startQ || a.staff - b.staff || a.midi - b.midi);
  // Sounding notes: a tie "stop"/"both" continues an earlier note and is not struck again.
  // soundingDurQ = written length of the whole tied chain, on the struck note.
  const open = new Map();
  for (const n of notes) {
    n.sounding = !(n.tie === 'stop' || n.tie === 'both');
    const k = `${n.staff}:${n.voice}:${n.midi}`;
    if (n.sounding) n.soundingDurQ = n.durQ;
    else { const head = open.get(k); if (head) head.soundingDurQ = r6(head.soundingDurQ + n.durQ); }
    if (n.sounding && (n.tie === 'start')) open.set(k, n);
    else if (n.tie === 'both') { /* chain continues */ }
    else if (n.tie === 'stop') open.delete(k);
  }
  notes.forEach((n, i) => { n.id = i; });
  return { meta, measures, notes, rests, tempo };
}

// ---------------------------------------------------------------------------------------------
// Standard MIDI File → notes, controls, other events (absolute ticks)
// ---------------------------------------------------------------------------------------------
export function parseMidi(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const str = (i, n) => String.fromCharCode(...b.slice(i, i + n));
  if (str(0, 4) !== 'MThd') throw new Error('Not a standard MIDI file');
  const u32 = (i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  const u16 = (i) => (b[i] << 8) | b[i + 1];
  const format = u16(8), ntrks = u16(10), division = u16(12);
  if (division & 0x8000) throw new Error('SMPTE-timed MIDI files are not supported');
  const out = { format, ppq: division, notes: [], events: [], tempos: [], timeSigs: [], keySigs: [], texts: [], programs: {} };
  let p = 14 + (u32(4) - 6);
  for (let t = 0; t < ntrks && p < b.length; t++) {
    if (str(p, 4) !== 'MTrk') break;
    const end = p + 8 + u32(p + 4);
    let i = p + 8, tick = 0, rs = 0;
    const vlq = () => { let v = 0, c; do { c = b[i++]; v = (v << 7) | (c & 0x7f); } while (c & 0x80 && i < end); return v; };
    const openNotes = new Map();
    while (i < end) {
      tick += vlq();
      let st = b[i];
      if (st === 0xff) {
        const ty = b[i + 1]; i += 2; const len = vlq(); const d = b.slice(i, i + len); i += len;
        if (ty === 0x51) out.tempos.push({ tick, bpm: 60e6 / ((d[0] << 16) | (d[1] << 8) | d[2]) });
        else if (ty === 0x58) out.timeSigs.push({ tick, beats: d[0], beatType: 2 ** d[1] });
        else if (ty === 0x59) out.keySigs.push({ tick, fifths: (d[0] << 24) >> 24, minor: !!d[1] });
        else if (ty >= 1 && ty <= 7) out.texts.push({ tick, type: ty, text: new TextDecoder('latin1').decode(d) });
        else if (ty === 0x2f) break;
        continue;
      }
      if (st === 0xf0 || st === 0xf7) { i++; const len = vlq(); i += len; continue; }
      if (st & 0x80) { rs = st; i++; } else st = rs;
      const type = st & 0xf0, ch = (st & 0x0f) + 1;
      const d1 = b[i++]; const d2 = type === 0xc0 || type === 0xd0 ? null : b[i++];
      if (type === 0x90 && d2 > 0) {
        const k = ch * 128 + d1;
        const n = { tick, endTick: null, midi: d1, velocity: d2, channel: ch, track: t };
        (openNotes.get(k) || openNotes.set(k, []).get(k)).push(n);
        out.notes.push(n);
      } else if (type === 0x80 || type === 0x90) {
        const n = openNotes.get(ch * 128 + d1)?.shift();
        if (n) n.endTick = tick;
      } else {
        if (type === 0xc0 && out.programs[ch] == null) out.programs[ch] = d1;
        out.events.push({ tick, status: st, data1: d1, data2: d2, channel: ch });
      }
    }
    for (const q of openNotes.values()) for (const n of q) n.endTick ??= tick;
    p = end;
  }
  out.notes.sort((a, c) => a.tick - c.tick || a.midi - c.midi);
  out.events.sort((a, c) => a.tick - c.tick);
  return out;
}

const GM = ['Acoustic Grand Piano', 'Bright Acoustic Piano', 'Electric Grand Piano', 'Honky-tonk Piano', 'Electric Piano 1', 'Electric Piano 2', 'Harpsichord', 'Clavinet', 'Celesta', 'Glockenspiel', 'Music Box', 'Vibraphone', 'Marimba', 'Xylophone', 'Tubular Bells', 'Dulcimer', 'Drawbar Organ', 'Percussive Organ', 'Rock Organ', 'Church Organ', 'Reed Organ', 'Accordion', 'Harmonica', 'Tango Accordion', 'Acoustic Guitar (nylon)', 'Acoustic Guitar (steel)', 'Electric Guitar (jazz)', 'Electric Guitar (clean)', 'Electric Guitar (muted)', 'Overdriven Guitar', 'Distortion Guitar', 'Guitar Harmonics', 'Acoustic Bass', 'Electric Bass (finger)', 'Electric Bass (pick)', 'Fretless Bass', 'Slap Bass 1', 'Slap Bass 2', 'Synth Bass 1', 'Synth Bass 2', 'Violin', 'Viola', 'Cello', 'Contrabass', 'Tremolo Strings', 'Pizzicato Strings', 'Orchestral Harp', 'Timpani', 'String Ensemble 1', 'String Ensemble 2', 'Synth Strings 1', 'Synth Strings 2', 'Choir Aahs', 'Voice Oohs', 'Synth Voice', 'Orchestra Hit', 'Trumpet', 'Trombone', 'Tuba', 'Muted Trumpet', 'French Horn', 'Brass Section', 'Synth Brass 1', 'Synth Brass 2', 'Soprano Sax', 'Alto Sax', 'Tenor Sax', 'Baritone Sax', 'Oboe', 'English Horn', 'Bassoon', 'Clarinet', 'Piccolo', 'Flute', 'Recorder', 'Pan Flute'];
const progName = (ch, prog) => (ch === 10 ? 'Drums' : prog == null ? null : GM[prog] || `Program ${prog}`);

// ---------------------------------------------------------------------------------------------
// Align the MIDI to the score and build the song
// ---------------------------------------------------------------------------------------------
const MATCH_TOLERANCE_Q = 0.2; // a reference note may be this far (in quarters) from its written position

/** Most common (midiQ − scoreQ) among same-pitch pairs, found with a 1/64-quarter histogram. */
function findOffset(scoreNotes, midiNotes, ppq) {
  const byPitch = new Map();
  for (const m of midiNotes) (byPitch.get(m.midi) || byPitch.set(m.midi, []).get(m.midi)).push(m.tick / ppq);
  const hist = new Map();
  for (const s of scoreNotes.slice(0, 400)) {
    for (const q of byPitch.get(s.midi) || []) {
      const bin = Math.round((q - s.startQ) * 64);
      hist.set(bin, (hist.get(bin) || 0) + 1);
    }
  }
  let best = 0, bestN = -1;
  for (const [bin, n] of hist) {
    const around = n + (hist.get(bin - 1) || 0) + (hist.get(bin + 1) || 0);
    if (around > bestN) { bestN = around; best = bin; }
  }
  // refine: mean of exact differences inside the winning bin
  const diffs = [];
  for (const s of scoreNotes.slice(0, 400)) for (const q of byPitch.get(s.midi) || []) { const d = q - s.startQ; if (Math.abs(d * 64 - best) <= 1) diffs.push(d); }
  diffs.sort((a, b) => a - b);
  return diffs.length ? diffs[Math.floor(diffs.length / 2)] : best / 64;
}

/**
 * Build a song from MusicXML text and (optionally) MIDI bytes.
 * opts: { id, musicxmlName, midiName, embedMusicXml = true, embedMidi = true }
 * The result is one self-contained file: notation, reference, and the original MusicXML and MIDI.
 */
export function buildSong(musicXmlText, midiBytes = null, opts = {}) {
  const sc = parseMusicXml(musicXmlText);
  const sounding = sc.notes.filter((n) => n.sounding && !n.grace);
  const lastQ = Math.max(...sc.measures.map((m) => m.startQ + m.lengthQ));
  const song = {
    format: SONG_FORMAT,
    formatVersion: SONG_FORMAT_VERSION,
    id: opts.id || slug(sc.meta.title || opts.musicxmlName || 'song'),
    title: sc.meta.title,
    composer: sc.meta.composer,
    arranger: sc.meta.arranger,
    rights: sc.meta.rights,
    source: { musicxml: opts.musicxmlName || null, midi: opts.midiName || null, musicxmlSoftware: sc.meta.software, midiCopyright: null },
    key: { fifths: sc.measures[0]?.fifths ?? 0, mode: sc.measures[0]?.mode ?? 'major' },
    time: { beats: sc.measures[0]?.beats ?? 4, beatType: sc.measures[0]?.beatType ?? 4 },
    tempo: { bpm: sc.tempo, beatUnit: 'quarter' },
    lengthQ: r6(lastQ),
    staves: [...new Set(sc.notes.map((n) => n.staff))].sort().map((s) => ({ staff: s, hand: s === 1 ? 'right' : s === 2 ? 'left' : null })),
    measures: table(['index', 'number', 'startQ', 'lengthQ', 'beats', 'beatType', 'fifths'], sc.measures.map((m) => [m.index, m.number, m.startQ, m.lengthQ, m.beats, m.beatType, m.fifths])),
    notes: null,
    rests: table(['measure', 'startQ', 'durQ', 'staff', 'voice'], sc.rests.map((r) => [r.measure, r.startQ, r.durQ, r.staff, r.voice])),
    reference: null,
    check: null,
    musicxml: opts.embedMusicXml === false ? null : musicXmlText,
    midiBase64: midiBytes && opts.embedMidi !== false ? toBase64(midiBytes instanceof Uint8Array ? midiBytes : new Uint8Array(midiBytes)) : null,
  };
  const refIndex = new Map(); // score note id -> reference note index

  if (midiBytes) {
    const md = parseMidi(midiBytes);
    song.source.midiCopyright = md.texts.find((t) => t.type === 2)?.text || null;
    const offsetQ = findOffset(sounding, md.notes, md.ppq);
    const toQ = (tick) => r6(tick / md.ppq - offsetQ);
    // which channels are the piano hands: the ones whose notes match score notes
    const chMatch = {};
    const pool = md.notes.map((n, i) => ({ n, i, q: n.tick / md.ppq - offsetQ, used: false }));
    const poolByPitch = new Map();
    for (const x of pool) (poolByPitch.get(x.n.midi) || poolByPitch.set(x.n.midi, []).get(x.n.midi)).push(x);
    for (const s of sounding) {
      let best = null;
      for (const x of poolByPitch.get(s.midi) || []) {
        if (x.used) continue;
        const d = Math.abs(x.q - s.startQ);
        if (d <= MATCH_TOLERANCE_Q && (!best || d < Math.abs(best.q - s.startQ))) best = x;
      }
      if (best) {
        best.used = true; best.score = s;
        const c = (chMatch[best.n.channel] ||= { total: 0, staff: {} });
        c.total++; c.staff[s.staff] = (c.staff[s.staff] || 0) + 1;
      }
    }
    const pianoChannels = Object.entries(chMatch).filter(([ch, c]) => c.total >= 0.2 * md.notes.filter((n) => n.channel === Number(ch)).length).map(([ch]) => Number(ch));
    const handOf = (ch) => {
      const s = chMatch[ch]?.staff || {};
      const top = Object.entries(s).sort((a, b) => b[1] - a[1])[0];
      return top ? (Number(top[0]) === 1 ? 'right' : Number(top[0]) === 2 ? 'left' : null) : null;
    };
    // re-match strictly within the piano channels (no band notes on the same pitch)
    for (const x of pool) { x.used = false; x.score = null; }
    const pianoPool = pool.filter((x) => pianoChannels.includes(x.n.channel));
    const ppByPitch = new Map();
    for (const x of pianoPool) (ppByPitch.get(x.n.midi) || ppByPitch.set(x.n.midi, []).get(x.n.midi)).push(x);
    const unmatchedScore = [];
    for (const s of sounding) {
      let best = null;
      for (const x of ppByPitch.get(s.midi) || []) {
        if (x.used) continue;
        const d = Math.abs(x.q - s.startQ);
        if (d <= MATCH_TOLERANCE_Q && (!best || d < Math.abs(best.q - s.startQ))) best = x;
      }
      if (best) { best.used = true; best.score = s; } else unmatchedScore.push(s);
    }
    pianoPool.sort((a, b) => a.q - b.q || a.n.midi - b.n.midi);
    pianoPool.forEach((x, idx) => { if (x.score) refIndex.set(x.score.id, idx); });
    const pedalSpans = [];
    for (const ch of pianoChannels) {
      let down = null;
      for (const e of md.events.filter((e) => e.channel === ch && (e.status & 0xf0) === 0xb0 && e.data1 === 64)) {
        if (e.data2 >= 64 && down == null) down = e.tick;
        else if (e.data2 < 64 && down != null) { pedalSpans.push([toQ(down), toQ(e.tick), ch]); down = null; }
      }
    }
    const bandChannels = [...new Set(md.notes.map((n) => n.channel))].filter((c) => !pianoChannels.includes(c)).sort((a, b) => a - b);
    const firstTempo = md.tempos.find((t) => t.tick <= (pianoPool[0]?.n.tick ?? 0)) || md.tempos[0];
    song.reference = {
      source: 'midi', ppq: md.ppq, offsetQ: r6(offsetQ), offsetTicks: r6(offsetQ * md.ppq),
      tempoBpm: firstTempo ? Math.round(firstTempo.bpm * 100) / 100 : null,
      hands: Object.fromEntries(pianoChannels.map((ch) => [handOf(ch), { channel: ch }]).filter(([h]) => h)),
      notes: table(['startQ', 'durQ', 'midi', 'velocity', 'channel', 'hand', 'scoreNote'],
        pianoPool.map((x) => [toQ(x.n.tick), r6((x.n.endTick - x.n.tick) / md.ppq), x.n.midi, x.n.velocity, x.n.channel, handOf(x.n.channel), x.score ? x.score.id : null])),
      pedal: table(['startQ', 'endQ', 'channel'], pedalSpans.sort((a, b) => a[0] - b[0])),
      accompaniment: {
        channels: bandChannels.map((ch) => ({ channel: ch, program: md.programs[ch] ?? null, name: progName(ch, md.programs[ch]) })),
        notes: table(['startQ', 'durQ', 'midi', 'velocity', 'channel'], md.notes.filter((n) => bandChannels.includes(n.channel)).map((n) => [toQ(n.tick), r6((n.endTick - n.tick) / md.ppq), n.midi, n.velocity, n.channel])),
        // program changes, volume, pan, effects, bank select and pitch bend for every channel, to play the band back faithfully
        events: table(['startQ', 'status', 'data1', 'data2'], md.events.map((e) => [Math.max(toQ(e.tick), -1), e.status, e.data1, e.data2])),
      },
    };
    const unmatchedRef = pianoPool.filter((x) => !x.score);
    const offs = pianoPool.filter((x) => x.score).map((x) => (x.q - x.score.startQ) * 60000 / (song.tempo.bpm || 100));
    song.check = {
      scoreSoundingNotes: sounding.length,
      referencePianoNotes: pianoPool.length,
      matched: sounding.length - unmatchedScore.length,
      unmatchedScoreNotes: unmatchedScore.map((s) => ({ id: s.id, measure: s.measure, startQ: s.startQ, midi: s.midi, staff: s.staff })),
      unmatchedReferenceNotes: unmatchedRef.map((x) => ({ startQ: r6(x.q), midi: x.n.midi, channel: x.n.channel })),
      referenceTimingVsScoreMs: offs.length ? { median: Math.round(median(offs)), maxAbs: Math.round(Math.max(...offs.map(Math.abs))) } : null,
      handsAgree: pianoPool.filter((x) => x.score).every((x) => (x.score.staff === 1 ? 'right' : 'left') === handOf(x.n.channel)),
    };
  }

  song.notes = table(
    ['id', 'measure', 'startQ', 'beatQ', 'durQ', 'soundingDurQ', 'midi', 'step', 'alter', 'octave', 'staff', 'voice', 'chord', 'tie', 'sounding', 'type', 'dots', 'accidental', 'clef', 'ref'],
    sc.notes.map((n) => [n.id, n.measure, n.startQ, n.beatQ, n.durQ, n.sounding ? n.soundingDurQ : null, n.midi, n.step, n.alter, n.octave, n.staff, n.voice, n.chord, n.tie, n.sounding, n.type, n.dots, n.accidental, n.clef, refIndex.has(n.id) ? refIndex.get(n.id) : null]),
  );
  return song;
}

const table = (columns, rows) => ({ columns, rows });

function toBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return typeof btoa === 'function' ? btoa(bin) : Buffer.from(bytes).toString('base64');
}

/** The original MIDI file embedded in a song (null if none). */
export function songMidiBytes(song) {
  if (!song.midiBase64) return null;
  const bin = typeof atob === 'function' ? atob(song.midiBase64) : Buffer.from(song.midiBase64, 'base64').toString('latin1');
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
export const slug = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-') || 'song';

/** Read a table back as objects. */
export const rowsOf = (t) => t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c, r[i]])));

/** Serialize with one table row per line (readable, diff-friendly in git). */
export function serializeSong(song) {
  const lines = ['{'];
  const keys = Object.keys(song);
  const tbl = (v) => v && Array.isArray(v.columns) && Array.isArray(v.rows);
  const emitTable = (name, v, indent, comma) => {
    lines.push(`${indent}${JSON.stringify(name)}: {`, `${indent}  "columns": ${JSON.stringify(v.columns)},`, `${indent}  "rows": [`);
    v.rows.forEach((r, j) => lines.push(`${indent}    ${JSON.stringify(r)}${j < v.rows.length - 1 ? ',' : ''}`));
    lines.push(`${indent}  ]`, `${indent}}${comma}`);
  };
  keys.forEach((k, i) => {
    const v = song[k];
    const comma = i < keys.length - 1 ? ',' : '';
    if (tbl(v)) emitTable(k, v, '  ', comma);
    else if (k === 'reference' && v) {
      lines.push('  "reference": {');
      const rk = Object.keys(v);
      rk.forEach((kk, j) => {
        const c2 = j < rk.length - 1 ? ',' : '';
        const vv = v[kk];
        if (tbl(vv)) emitTable(kk, vv, '    ', c2);
        else if (kk === 'accompaniment') {
          lines.push('    "accompaniment": {', `      "channels": ${JSON.stringify(vv.channels)},`);
          emitTable('notes', vv.notes, '      ', ',');
          emitTable('events', vv.events, '      ', '');
          lines.push(`    }${c2}`);
        } else lines.push(`    ${JSON.stringify(kk)}: ${JSON.stringify(vv)}${c2}`);
      });
      lines.push(`  }${comma}`);
    } else lines.push(`  ${JSON.stringify(k)}: ${JSON.stringify(v, null, 2).replace(/\n/g, '\n  ')}${comma}`);
  });
  lines.push('}');
  return lines.join('\n') + '\n';
}
