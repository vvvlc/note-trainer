// SVG staff rendering.
import { CLEF_BOTTOM, step, noteName } from './music.js';

const GAP = 12; // distance between staff lines
const HALF = GAP / 2;
const TOP_PAD = 70;
const BOTTOM_LINE_Y = TOP_PAD + 4 * GAP;

const yFor = (clef, s) => BOTTOM_LINE_Y - (s - CLEF_BOTTOM[clef]) * HALF;

/**
 * @param {string} clef treble|bass
 * @param {object[]} notes target notes
 * @param {object} opts { mode: chord|sequence, states: ['pending'|'hit'|'miss'|'current'], ghosts: [note], showNames }
 */
export function renderStaff(clef, notes, opts = {}) {
  const mode = opts.mode || 'chord';
  const states = opts.states || notes.map(() => 'pending');
  const ghosts = opts.ghosts || [];
  const cols = mode === 'sequence' ? Math.max(notes.length, 1) : 1;
  const colW = 58;
  const startX = 96;
  const width = startX + cols * colW + 30;
  const height = BOTTOM_LINE_Y + (opts.showNames ? 50 : 34);
  const parts = [];

  for (let i = 0; i < 5; i++) {
    const y = TOP_PAD + i * GAP;
    parts.push(`<line x1="6" x2="${width - 6}" y1="${y}" y2="${y}" class="st-line"/>`);
  }
  parts.push(`<line x1="6" x2="6" y1="${TOP_PAD}" y2="${BOTTOM_LINE_Y}" class="st-line"/>`);
  parts.push(`<line x1="${width - 6}" x2="${width - 6}" y1="${TOP_PAD}" y2="${BOTTOM_LINE_Y}" class="st-line"/>`);

  if (clef === 'treble') {
    parts.push(`<text x="12" y="${TOP_PAD + 3 * GAP}" class="st-clef" font-size="${GAP * 4}">&#x1D11E;</text>`);
  } else {
    parts.push(`<text x="12" y="${TOP_PAD + 3.5 * GAP}" class="st-clef" font-size="${GAP * 4}">&#x1D122;</text>`);
  }

  const drawn = [];
  if (mode === 'sequence') {
    notes.forEach((n, i) => drawn.push({ n, x: startX + i * colW + colW / 2, cls: states[i] }));
  } else {
    const x = startX + colW / 2;
    const order = notes.map((n, i) => ({ n, i })).sort((a, b) => step(a.n) - step(b.n));
    let prevStep = -99, prevShift = false;
    let accCol = 0, lastAccStep = -99;
    for (const { n, i } of order) {
      const s = step(n);
      const shift = s - prevStep === 1 && !prevShift;
      let accX = null;
      if (n.acc) {
        accCol = s - lastAccStep < 6 ? accCol + 1 : 0;
        lastAccStep = s;
        accX = x - 20 - accCol * 13;
      }
      drawn.push({ n, x: x + (shift ? 15 : 0), cls: states[i], accX });
      prevStep = s;
      prevShift = shift;
    }
  }

  for (const g of ghosts) drawn.push({ n: g, x: startX + colW / 2 + 22, cls: 'ghost' });

  for (const d of drawn) parts.push(drawNote(clef, d));

  if (opts.showNames) {
    const labels = mode === 'sequence'
      ? notes.map((n, i) => ({ x: startX + i * colW + colW / 2, t: noteName(n) }))
      : [{ x: startX + colW / 2, t: notes.map(noteName).join(' ') }];
    for (const l of labels) parts.push(`<text x="${l.x}" y="${Math.max(height, BOTTOM_LINE_Y + 50) - 6}" class="st-name">${l.t}</text>`);
  }

  // Fit view to content (ledger lines can go far above/below).
  let minY = TOP_PAD - 34, maxY = height;
  for (const d of drawn) {
    const y = yFor(clef, step(d.n));
    minY = Math.min(minY, y - 16);
    maxY = Math.max(maxY, y + 16);
  }
  return `<svg viewBox="0 ${minY} ${width} ${maxY - minY}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${notes.map(noteName).join(', ')}">${parts.join('')}</svg>`;
}

function drawNote(clef, { n, x, cls, accX }) {
  const s = step(n);
  const y = yFor(clef, s);
  const bottom = CLEF_BOTTOM[clef];
  const top = bottom + 8;
  const out = [];
  for (let ls = bottom - 2; ls >= s; ls -= 2) {
    const ly = yFor(clef, ls);
    out.push(`<line x1="${x - 13}" x2="${x + 13}" y1="${ly}" y2="${ly}" class="st-line"/>`);
  }
  for (let ls = top + 2; ls <= s; ls += 2) {
    const ly = yFor(clef, ls);
    out.push(`<line x1="${x - 13}" x2="${x + 13}" y1="${ly}" y2="${ly}" class="st-line"/>`);
  }
  if (n.acc) {
    const ax = accX ?? x - 20;
    out.push(`<text x="${ax}" y="${y + (n.acc === 1 ? 6 : 4)}" class="st-acc st-${cls}" font-size="${n.acc === 1 ? 22 : 24}">${n.acc === 1 ? '♯' : '♭'}</text>`);
  }
  out.push(`<ellipse cx="${x}" cy="${y}" rx="8" ry="5.6" transform="rotate(-20 ${x} ${y})" class="st-head st-${cls}"/>`);
  out.push(`<ellipse cx="${x}" cy="${y}" rx="3.6" ry="2.2" transform="rotate(-50 ${x} ${y})" class="st-hole"/>`);
  return `<g>${out.join('')}</g>`;
}
