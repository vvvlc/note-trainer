// Progress aggregation and rendering (day / week / month).

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const monthKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
function weekStart(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); // Monday
  return x;
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function buckets(period, now = new Date()) {
  const list = [];
  if (period === 'day') {
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      list.push({ key: dayKey(d), label: `${d.getDate()}.${d.getMonth() + 1}.` });
    }
  } else if (period === 'week') {
    const ws = weekStart(now);
    for (let i = 11; i >= 0; i--) {
      const d = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() - 7 * i);
      list.push({ key: dayKey(d), label: `${d.getDate()}.${d.getMonth() + 1}.` });
    }
  } else {
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      list.push({ key: monthKey(d), label: MONTHS[d.getMonth()] });
    }
  }
  return list;
}

function keyOf(period, ts) {
  const d = new Date(ts);
  if (period === 'day') return dayKey(d);
  if (period === 'week') return dayKey(weekStart(d));
  return monthKey(d);
}

export function aggregate(runs, period) {
  const bs = buckets(period).map((b) => ({ ...b, runs: 0, prompts: 0, correct: 0, timeSum: 0, timeN: 0, ms: 0 }));
  const idx = new Map(bs.map((b, i) => [b.key, i]));
  for (const r of runs) {
    const i = idx.get(keyOf(period, r.start));
    if (i === undefined) continue;
    const b = bs[i];
    b.runs++;
    b.prompts += r.rounds;
    b.correct += r.correct;
    if (r.avgMs) { b.timeSum += r.avgMs * r.correct; b.timeN += r.correct; }
    b.ms += Math.max(0, (r.end || r.start) - r.start);
  }
  for (const b of bs) {
    b.acc = b.prompts ? Math.round((100 * b.correct) / b.prompts) : null;
    b.avg = b.timeN ? b.timeSum / b.timeN : null;
  }
  return bs;
}

export function summary(runs, sinceTs) {
  const rs = runs.filter((r) => r.start >= sinceTs);
  const prompts = rs.reduce((a, r) => a + r.rounds, 0);
  const correct = rs.reduce((a, r) => a + r.correct, 0);
  const ms = rs.reduce((a, r) => a + Math.max(0, (r.end || r.start) - r.start), 0);
  return { runs: rs.length, prompts, correct, acc: prompts ? Math.round((100 * correct) / prompts) : null, minutes: Math.round(ms / 60000) };
}

export function periodStarts(now = new Date()) {
  return {
    today: new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(),
    week: weekStart(now).getTime(),
    month: new Date(now.getFullYear(), now.getMonth(), 1).getTime(),
  };
}

export function chartSvg(bs) {
  const W = 340, H = 170, L = 28, B = 26, T = 14;
  const n = bs.length;
  const bw = (W - L - 6) / n;
  const maxPrompts = Math.max(1, ...bs.map((b) => b.prompts));
  const y = (pct) => T + (H - T - B) * (1 - pct / 100);
  const parts = [];
  for (const g of [0, 50, 100]) {
    parts.push(`<line x1="${L}" x2="${W - 4}" y1="${y(g)}" y2="${y(g)}" class="ch-grid"/>`);
    parts.push(`<text x="${L - 4}" y="${y(g) + 3}" class="ch-axis" text-anchor="end">${g}%</text>`);
  }
  bs.forEach((b, i) => {
    const x = L + i * bw + bw * 0.18;
    const w = bw * 0.64;
    // volume (prompts) as faint background bar
    const vh = ((H - T - B) * b.prompts) / maxPrompts;
    if (b.prompts) parts.push(`<rect x="${x}" y="${H - B - vh}" width="${w}" height="${vh}" class="ch-vol" rx="2"><title>${b.prompts} notes</title></rect>`);
    if (b.acc !== null) {
      parts.push(`<rect x="${x + w * 0.2}" y="${y(b.acc)}" width="${w * 0.6}" height="${H - B - y(b.acc)}" class="ch-acc" rx="2"><title>${b.label}: ${b.acc}% of ${b.prompts}</title></rect>`);
    }
    if (n <= 14 && (n <= 12 || i % 2 === 1)) {
      parts.push(`<text x="${x + w / 2}" y="${H - 8}" class="ch-axis" text-anchor="middle">${b.label}</text>`);
    }
  });
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Accuracy chart">${parts.join('')}</svg>`;
}

export function fmtSec(ms) {
  return ms == null ? '–' : `${(ms / 1000).toFixed(1)} s`;
}

// ---------- per-skill filtering, streaks, heat map ----------
export const SKILL_TYPES = { all: null, sight: ['sight'], ear: ['ear'], rhythm: ['rhythm'], review: ['review'], game: ['game'] };

export function filterRuns(runs, skill) {
  const t = SKILL_TYPES[skill];
  return t ? runs.filter((r) => t.includes(r.type || 'sight')) : runs;
}

// Consecutive days (ending today, or yesterday if today isn't done yet) with a completed daily session.
export function dailyStreak(daily, now = new Date()) {
  const done = new Set(daily.filter((d) => d.completed).map((d) => d.date));
  let d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!done.has(dayKey(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (done.has(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

export function doneToday(daily, now = new Date()) {
  return daily.some((d) => d.completed && d.date === dayKey(now));
}

// Last `days` days: minutes practiced and whether the daily session was completed.
export function heat(runs, daily, days = 28, now = new Date()) {
  const out = [];
  const mins = new Map();
  for (const r of runs) {
    const k = dayKey(new Date(r.start));
    mins.set(k, (mins.get(k) || 0) + Math.max(0, (r.end || r.start) - r.start) / 60000);
  }
  const done = new Set(daily.filter((d) => d.completed).map((d) => d.date));
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const k = dayKey(d);
    out.push({ key: k, day: d.getDate(), dow: (d.getDay() + 6) % 7, min: Math.round(mins.get(k) || 0), done: done.has(k) });
  }
  return out;
}

export function heatSvg(cells) {
  const size = 22, gap = 4;
  const firstDow = cells[0].dow;
  const parts = [];
  ['M', 'T', 'W', 'T', 'F', 'S', 'S'].forEach((l, i) => parts.push(`<text x="${i * (size + gap) + size / 2}" y="10" class="ch-axis" text-anchor="middle">${l}</text>`));
  cells.forEach((c, i) => {
    const idx = i + firstDow;
    const x = (idx % 7) * (size + gap);
    const y = 16 + Math.floor(idx / 7) * (size + gap);
    const lvl = c.min === 0 ? 0 : c.min < 5 ? 1 : c.min < 10 ? 2 : c.min < 15 ? 3 : 4;
    parts.push(`<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="4" class="hm hm-${lvl}${c.done ? ' hm-done' : ''}"><title>${c.key}: ${c.min} min${c.done ? ' · daily done ✓' : ''}</title></rect>`);
    if (c.done) parts.push(`<text x="${x + size / 2}" y="${y + size / 2 + 4}" class="hm-check" text-anchor="middle">✓</text>`);
  });
  const rows = Math.ceil((cells.length + firstDow) / 7);
  return `<svg viewBox="0 0 ${7 * (size + gap)} ${16 + rows * (size + gap)}" class="heat" role="img" aria-label="Practice calendar">${parts.join('')}</svg>`;
}
