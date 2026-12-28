// Rhythm patterns: generation, notation rendering and timing evaluation.
// Durations are in sixteenth-note units: 1=16th, 2=8th, 3=dotted 8th, 4=quarter, 6=dotted quarter,
// 8=half, 12=dotted half, 16=whole.

// Cells always start on a beat. ev: [duration, isRest]
const CELLS = [
  { lvl: 1, w: 5, ev: [[4, 0]] },
  { lvl: 1, w: 2, ev: [[8, 0]] },
  { lvl: 1, w: 1, ev: [[16, 0]] },
  { lvl: 2, w: 2, ev: [[4, 1]] },
  { lvl: 2, w: 4, ev: [[2, 0], [2, 0]] },
  { lvl: 3, w: 2, ev: [[6, 0], [2, 0]] },
  { lvl: 3, w: 2, ev: [[2, 1], [2, 0]] },
  { lvl: 3, w: 1, ev: [[12, 0]] },
  { lvl: 3, w: 1, ev: [[8, 1]] },
  { lvl: 4, w: 3, ev: [[1, 0], [1, 0], [1, 0], [1, 0]] },
  { lvl: 4, w: 2, ev: [[2, 0], [1, 0], [1, 0]] },
  { lvl: 4, w: 2, ev: [[1, 0], [1, 0], [2, 0]] },
  { lvl: 4, w: 2, ev: [[3, 0], [1, 0]] },
].map((c) => ({ ...c, len: c.ev.reduce((a, e) => a + e[0], 0) }));

export const LEVELS = {
  1: 'Quarter, half & whole notes',
  2: '+ eighth notes & quarter rests',
  3: '+ dotted rhythms & eighth rests',
  4: '+ sixteenth notes',
};

function fits(cell, pos, measureLen) {
  if (pos + cell.len > measureLen) return false;
  if (cell.len === 16 || cell.len === 12) return pos === 0;
  if (cell.len === 8) return measureLen === 16 ? pos % 8 === 0 : pos % 4 === 0;
  return true;
}

function pick(cells) {
  let r = Math.random() * cells.reduce((a, c) => a + c.w, 0);
  for (const c of cells) if ((r -= c.w) <= 0) return c;
  return cells[cells.length - 1];
}

/** Generate a pattern: { beats, measures, cells: [{ pos, ev: [[d, rest]] }] } (pos in 16ths from start). */
export function generatePattern({ level = 1, beats = 4, measures = 1 } = {}) {
  const measureLen = beats * 4;
  const pool = CELLS.filter((c) => c.lvl <= level);
  for (let attempt = 0; attempt < 50; attempt++) {
    const cells = [];
    for (let m = 0; m < measures; m++) {
      let pos = 0;
      while (pos < measureLen) {
        const options = pool.filter((c) => fits(c, pos, measureLen));
        // Prefer new material from the current level so the level feels different.
        const c = pick(options.map((o) => ({ ...o, w: o.w * (o.lvl === level && level > 1 ? 2 : 1) })));
        cells.push({ pos: m * measureLen + pos, ev: c.ev });
        pos += c.len;
      }
    }
    const p = { beats, measures, cells };
    const n = onsets(p).length;
    if (n >= 2 && !(cells.length === 1)) return p;
  }
  return { beats, measures, cells: [{ pos: 0, ev: [[4, 0]] }, { pos: 4, ev: [[4, 0]] }, { pos: 8, ev: [[4, 0]] }, { pos: 12, ev: [[4, 0]] }] };
}

export const patternLength = (p) => p.beats * 4 * p.measures;
export const patternId = (p) => `${p.beats}/${p.measures}:` + p.cells.map((c) => c.ev.map(([d, r]) => (r ? 'r' : '') + d).join('.')).join('|');

/** Flat list of events with absolute positions. */
export function events(p) {
  const out = [];
  for (const c of p.cells) {
    let pos = c.pos;
    for (const [d, r] of c.ev) {
      out.push({ pos, d, rest: !!r, cell: c });
      pos += d;
    }
  }
  return out;
}

export const onsets = (p) => events(p).filter((e) => !e.rest);

// ---------- rendering ----------
const SLOTS = ['ko', 'lo', 'běž', 'ka'];
const LINE_Y = 70;
const STEM = 34;
const REST_GLYPH = { 16: '&#x1D13B;', 8: '&#x1D13C;', 4: '&#x1D13D;', 2: '&#x1D13E;', 1: '&#x1D13F;' };

/**
 * states: per onset index: pending | good | ok | miss ; taps: [{ pos (16ths, float) }] drawn as markers
 */
export function renderRhythm(p, { states = [], taps = [], cursor = null, syllables = null } = {}) {
  const left = 74;
  const measureLen = p.beats * 4;
  const total = patternLength(p);
  // Engraving-style spacing: every event gets a minimum width plus a share proportional to its duration.
  const evAll = events(p);
  let x = left;
  for (const e of evAll) {
    if (e.pos > 0 && e.pos % measureLen === 0) x += 22; // room for the bar line
    e.x = x;
    e.w = 20 + e.d * 8.5;
    x += e.w;
  }
  const xOf = (pos) => {
    if (pos >= total) return x;
    if (pos <= 0) return left + pos * 10;
    const e = evAll.find((ev) => pos >= ev.pos && pos < ev.pos + ev.d) || evAll[evAll.length - 1];
    return e.x + ((pos - e.pos) / e.d) * e.w;
  };
  const barX = (m) => (m * measureLen >= total ? x + 4 : evAll.find((e) => e.pos === m * measureLen).x - 14);
  const width = x + 18;
  const parts = [];
  parts.push(`<line x1="8" x2="${width - 4}" y1="${LINE_Y}" y2="${LINE_Y}" class="st-line"/>`);
  parts.push(`<text x="28" y="${LINE_Y - 4}" class="ts">${p.beats}</text><text x="28" y="${LINE_Y + 22}" class="ts">4</text>`);
  for (let m = 1; m <= p.measures; m++) {
    const bx = barX(m);
    parts.push(`<line x1="${bx}" x2="${bx}" y1="${LINE_Y - 20}" y2="${LINE_Y + 20}" class="st-line"/>`);
    if (m === p.measures) parts.push(`<line x1="${bx + 4}" x2="${bx + 4}" y1="${LINE_Y - 20}" y2="${LINE_Y + 20}" class="st-line" stroke-width="3"/>`);
  }
  // beat ticks to help reading
  for (let b = 0; b < total / 4; b++) {
    const bx = xOf(b * 4);
    parts.push(`<text x="${bx}" y="${LINE_Y + (syllables ? 58 : 44)}" class="beat-num">${(b % p.beats) + 1}</text>`);
  }
  if (cursor != null) {
    const cx = xOf(Math.min(cursor, total));
    parts.push(`<line x1="${cx}" x2="${cx}" y1="${LINE_Y - 46}" y2="${LINE_Y + 30}" class="cursor"/>`);
  }

  let oi = 0;
  const evs = evAll;
  const stemX = (e) => e.x + 7;
  // beams per cell
  for (const c of p.cells) {
    const notes = evs.filter((e) => e.cell === c && !e.rest);
    const beamed = c.ev.length > 1 && c.ev.every(([d, r]) => !r && d <= 3);
    c._beamed = beamed;
    if (beamed) {
      const x1 = stemX(notes[0]), x2 = stemX(notes[notes.length - 1]);
      const y = LINE_Y - STEM;
      parts.push(`<rect x="${x1 - 0.8}" y="${y}" width="${x2 - x1 + 1.6}" height="5" class="beam"/>`);
      notes.forEach((e, i) => {
        if (e.d !== 1) return;
        const prev = notes[i - 1], next = notes[i + 1];
        const x = stemX(e);
        if (next && next.d === 1) parts.push(`<rect x="${x - 0.8}" y="${y + 8}" width="${stemX(next) - x + 1.6}" height="5" class="beam"/>`);
        else if (!(prev && prev.d === 1)) {
          const dir = prev ? -1 : 1;
          parts.push(`<rect x="${dir < 0 ? x - 9 : x - 0.8}" y="${y + 8}" width="9.8" height="5" class="beam"/>`);
        }
      });
    }
  }
  for (const e of evs) {
    const x = e.x;
    if (e.rest) {
      const dy = e.d === 16 ? 9 : e.d === 8 ? 1 : 12;
      parts.push(`<text x="${x}" y="${LINE_Y + dy}" class="rest">${REST_GLYPH[e.d] || REST_GLYPH[4]}</text>`);
      continue;
    }
    const st = states[oi++] || 'pending';
    const hollow = e.d >= 8;
    parts.push(`<ellipse cx="${x}" cy="${LINE_Y}" rx="7.6" ry="5.4" transform="rotate(-20 ${x} ${LINE_Y})" class="rh-head rh-${st}${hollow ? ' hollow' : ''}"/>`);
    if (hollow) parts.push(`<ellipse cx="${x}" cy="${LINE_Y}" rx="3.6" ry="2.2" transform="rotate(-50 ${x} ${LINE_Y})" class="st-hole"/>`);
    if (e.d < 16) parts.push(`<line x1="${x + 7}" x2="${x + 7}" y1="${LINE_Y - 1}" y2="${LINE_Y - STEM}" class="stem rh-${st}"/>`);
    if ([3, 6, 12].includes(e.d)) parts.push(`<circle cx="${x + 13}" cy="${LINE_Y - 3}" r="2.2" class="rh-dot"/>`);
    if (e.d <= 3 && !e.cell._beamed) {
      const flags = e.d === 1 ? 2 : 1;
      for (let f = 0; f < flags; f++) {
        const y = LINE_Y - STEM + f * 8;
        parts.push(`<path d="M${x + 7} ${y} c 1 6 9 8 9 16 c 0 3 -1 5 -2 7 c 2 -7 -2 -11 -7 -13 z" class="flag"/>`);
      }
    }
  }
  // counting syllables: the four 16th slots of a beat spell "ko-lo-běž-ka" (grey = say it silently, don't tap);
  // eighths are "tá-ta", a quarter "tá". Mode 'full' = a syllable per slot, 'word' = one word per 16th beat.
  if (syllables === 'full' || syllables === 'word') {
    const sounding = evs.filter((e) => !e.rest);
    const label = (pos, text, x, span) => {
      const i = sounding.findIndex((e) => e.pos === pos);
      const now = cursor != null && cursor >= pos && cursor < pos + span;
      const cls = i < 0 ? 'silent' : states[i] || 'say';
      parts.push(`<text x="${x}" y="${LINE_Y + 40}" class="syl syl-${cls}${now ? ' now' : ''}">${text}</text>`);
    };
    for (const c of p.cells) {
      if (c.ev.some(([d]) => d === 1 || d === 3)) { // a beat with 16ths
        if (syllables === 'full') SLOTS.forEach((t, k) => label(c.pos + k, t, xOf(c.pos + k), 1));
        else { // one whole word under the beat
          let at = 0;
          const word = c.ev.map(([d]) => { const k = at; at += d; return (k === 2 && c.ev[0][0] === 2 ? '–' : '') + SLOTS[k]; }).join('');
          label(c.pos, c.ev.length === 2 ? 'ko–ka' : word, (xOf(c.pos) + xOf(c.pos + 3)) / 2, 4);
        }
      } else if (c.ev.length === 1) label(c.pos, 'tá', xOf(c.pos), 4); // quarter (grey when it is a rest)
      else { label(c.pos, 'tá', xOf(c.pos), 2); label(c.pos + 2, 'ta', xOf(c.pos + 2), 2); } // two eighths
    }
  }
  for (const t of taps) {
    const tx = xOf(t.pos);
    const ty = LINE_Y + 18;
    parts.push(`<path d="M${tx} ${ty} l -4 7 h 8 z" class="tap tap-${t.cls}"/>`);
  }
  return `<svg class="rhythm" viewBox="0 ${LINE_Y - 60} ${width} ${syllables ? 140 : 130}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Rhythm pattern">${parts.join('')}</svg>`;
}

// ---------- evaluation ----------
/**
 * expected: onset times (ms), played: tap times (ms, already latency-corrected), beatMs.
 * Returns per-onset results + summary.
 */
export function evaluate(expected, played, beatMs) {
  const good = Math.max(45, beatMs * 0.1);
  const ok = Math.max(90, beatMs * 0.2);
  const used = new Set();
  const res = expected.map((t) => {
    let best = -1;
    played.forEach((p, j) => {
      if (used.has(j)) return;
      if (best < 0 || Math.abs(p - t) < Math.abs(played[best] - t)) best = j;
    });
    if (best >= 0 && Math.abs(played[best] - t) <= ok) {
      used.add(best);
      const err = played[best] - t;
      return { err, grade: Math.abs(err) <= good ? 'good' : 'ok', tap: best };
    }
    return { err: null, grade: 'miss', tap: null };
  });
  const extras = played.filter((_, j) => !used.has(j));
  const extraIdx = played.map((_, j) => j).filter((j) => !used.has(j));
  const errs = res.filter((r) => r.err != null).map((r) => r.err);
  const nGood = res.filter((r) => r.grade === 'good').length;
  const nOk = res.filter((r) => r.grade === 'ok').length;
  const nMiss = res.length - nGood - nOk;
  const score = Math.max(0, Math.round((100 * (nGood + 0.6 * nOk - 0.5 * extras.length)) / res.length));
  return {
    res, extras, extraIdx, goodWindow: good, okWindow: ok, good: nGood, ok: nOk, miss: nMiss, extra: extras.length, score,
    pass: nMiss === 0 && extras.length === 0,
    meanErr: errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : null,
    meanAbsErr: errs.length ? errs.reduce((a, b) => a + Math.abs(b), 0) / errs.length : null,
  };
}
