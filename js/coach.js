// Coach: turns history into concrete, actionable suggestions.
import { noteName, makeNote } from './music.js';
import { dailyStreak, doneToday } from './stats.js';

const DAY = 864e5;
const acc = (rs) => {
  const n = rs.reduce((a, r) => a + r.rounds, 0);
  return n ? { n, pct: Math.round((100 * rs.reduce((a, r) => a + r.correct, 0)) / n) } : null;
};
const avgTime = (rs) => {
  const w = rs.filter((r) => r.avgMs && r.correct);
  const n = w.reduce((a, r) => a + r.correct, 0);
  return n ? w.reduce((a, r) => a + r.avgMs * r.correct, 0) / n : null;
};

/** Returns [{ icon, text, action?: { label, patch: (S) => void } }] */
export function coachTips({ S, runs, daily, weak, weakRhythms }) {
  const tips = [];
  const now = Date.now();
  const last7 = runs.filter((r) => r.start > now - 7 * DAY);
  const prev7 = runs.filter((r) => r.start <= now - 7 * DAY && r.start > now - 14 * DAY);
  const streak = dailyStreak(daily);

  if (!runs.length) {
    return [{ icon: '👋', text: 'Start with the 15-minute <b>Daily practice</b>. I will track your progress and adjust these tips as you go.' }];
  }

  if (!doneToday(daily)) tips.push({ icon: '📅', text: `Today's daily practice isn't done yet${streak ? ` — keep your <b>${streak}-day streak</b> alive` : ''}.` });
  else tips.push({ icon: '🔥', text: `Daily practice done today. Streak: <b>${streak} day${streak === 1 ? '' : 's'}</b>.` });

  // Growth: compare this week with last week, per skill.
  for (const [type, label] of [['sight', 'Sight reading'], ['ear', 'Ear training'], ['rhythm', 'Rhythm']]) {
    const a = acc(last7.filter((r) => r.type === type));
    const b = acc(prev7.filter((r) => r.type === type));
    if (a && b && a.n >= 10 && b.n >= 10 && Math.abs(a.pct - b.pct) >= 5) {
      tips.push({ icon: a.pct > b.pct ? '📈' : '📉', text: `${label}: <b>${a.pct}%</b> this week vs ${b.pct}% last week.` });
    }
  }

  // Sight reading difficulty.
  const sight = last7.filter((r) => r.type === 'sight');
  const sa = acc(sight);
  const st = avgTime(sight);
  if (sa && sa.n >= 30) {
    if (sa.pct >= 92 && S.timeLimit > 1.5 && st && st < S.timeLimit * 1000 * 0.5) {
      const nt = Math.max(1, Math.round(S.timeLimit * 0.75 * 2) / 2);
      tips.push({ icon: '⚡', text: `Sight reading is ${sa.pct}% with ${(st / 1000).toFixed(1)} s answers. Ready for a tighter limit?`,
        action: { label: `Time limit → ${nt} s`, patch: (s) => { s.timeLimit = nt; } } });
    } else if (sa.pct >= 92 && S.timeLimit <= 1.5) {
      tips.push({ icon: '🎯', text: 'Sight reading is fast and accurate. Add more notes per prompt or widen the range.',
        action: S.notesCount < 3 ? { label: `Notes per prompt → ${S.notesCount + 1}`, patch: (s) => { s.notesCount++; } } : null });
    } else if (sa.pct < 70) {
      const nt = Math.min(30, S.timeLimit + 2);
      tips.push({ icon: '🐢', text: `Sight reading accuracy is ${sa.pct}%. Slow down a bit: accuracy first, speed later.`,
        action: S.timeLimit && S.timeLimit < 30 ? { label: `Time limit → ${nt} s`, patch: (s) => { s.timeLimit = nt; } } : null });
    }
  }

  // Clef balance.
  const pc = { treble: { n: 0, c: 0 }, bass: { n: 0, c: 0 } };
  for (const r of sight) for (const [k, v] of Object.entries(r.perClef || {})) if (pc[k]) { pc[k].n += v.n; pc[k].c += v.c; }
  if (pc.treble.n >= 15 && pc.bass.n >= 15) {
    const t = Math.round((100 * pc.treble.c) / pc.treble.n), b = Math.round((100 * pc.bass.c) / pc.bass.n);
    if (Math.abs(t - b) >= 10) {
      const weakC = t < b ? 'treble' : 'bass';
      tips.push({ icon: '⚖️', text: `${weakC === 'bass' ? 'Bass' : 'Treble'} clef is weaker (${Math.min(t, b)}% vs ${Math.max(t, b)}%). Spend a session on it.`,
        action: { label: `Practice ${weakC} clef`, patch: (s) => { s.clef = weakC; } } });
    }
  } else if (S.clef === 'treble' && sa && sa.pct >= 85 && sa.n >= 40) {
    tips.push({ icon: '𝄢', text: 'Treble clef is going well — time to add the bass clef.', action: { label: 'Use both clefs', patch: (s) => { s.clef = 'mixed'; } } });
  }

  // Weak notes.
  const weakNotes = Object.values(weak).filter((v) => v.w > 0).sort((a, b) => b.w - a.w);
  if (weakNotes.length) {
    const names = weakNotes.slice(0, 4).map((v) => `${v.clef === 'ear' ? '🎧' : v.clef === 'treble' ? '𝄞' : '𝄢'}&nbsp;${noteName(makeNote(v.note.letter, v.note.octave, v.note.acc))}`).join(', ');
    tips.push({ icon: '🔁', text: `Weakest notes: ${names}. They come up more often and are retried at the end of the daily session.` });
  }

  // Ear training.
  const ear = acc(last7.filter((r) => r.type === 'ear'));
  if (ear && ear.n >= 20) {
    if (ear.pct >= 90) {
      if (!S.ear.accidentals) tips.push({ icon: '🎧', text: `Ear training is at ${ear.pct}%. Add black keys for a new challenge.`, action: { label: 'Add sharps & flats', patch: (s) => { s.ear.accidentals = true; } } });
      else if (S.ear.hi - S.ear.lo < 2) tips.push({ icon: '🎧', text: `Ear training is at ${ear.pct}%. Widen the range by an octave.`, action: { label: 'Widen range', patch: (s) => { s.ear.hi = Math.min(7, s.ear.hi + 1); } } });
      else if (S.ear.notesCount < 3) tips.push({ icon: '🎧', text: `Ear training is at ${ear.pct}%. Try short melodies.`, action: { label: `Notes → ${S.ear.notesCount + 1}`, patch: (s) => { s.ear.notesCount++; s.ear.multiMode = 'sequence'; } } });
    } else if (ear.pct < 60 && !S.ear.reference) {
      tips.push({ icon: '🎧', text: `Ear training is at ${ear.pct}%. A reference C before each note makes it easier to find the pitch.`, action: { label: 'Play reference C', patch: (s) => { s.ear.reference = true; } } });
    }
  }

  // Rhythm.
  const rh = last7.filter((r) => r.type === 'rhythm' && !r.ladder);
  const ra = acc(rh);
  if (ra && ra.n >= 8) {
    const errs = rh.filter((r) => r.meanErr != null);
    const me = errs.length ? errs.reduce((a, r) => a + r.meanErr, 0) / errs.length : 0;
    if (Math.abs(me) >= 35) tips.push({ icon: '🥁', text: `You tend to play <b>${Math.round(Math.abs(me))} ms ${me > 0 ? 'late' : 'early'}</b>. ${me > 0 ? 'Anticipate the beat a little' : 'Wait for the click — don’t rush'}. If it feels right to you, calibrate latency in Settings.` });
    if (ra.pct >= 85) {
      if (S.rhythm.level < 4) tips.push({ icon: '🥁', text: `Rhythm passes ${ra.pct}% of patterns. Ready for the next level?`, action: { label: `Level ${S.rhythm.level + 1}`, patch: (s) => { s.rhythm.level++; } } });
      else tips.push({ icon: '🥁', text: `Rhythm passes ${ra.pct}% of patterns. Speed it up.`, action: { label: `Tempo → ${S.rhythm.bpm + 10}`, patch: (s) => { s.rhythm.bpm += 10; } } });
    } else if (ra.pct < 50 && S.rhythm.bpm > 50) {
      tips.push({ icon: '🥁', text: `Rhythm passes ${ra.pct}% of patterns. Slow the tempo down.`, action: { label: `Tempo → ${S.rhythm.bpm - 10}`, patch: (s) => { s.rhythm.bpm -= 10; } } });
    }
  }
  if ((weakRhythms || []).some((r) => r.w > 0)) tips.push({ icon: '🔁', text: `${weakRhythms.filter((r) => r.w > 0).length} rhythm pattern(s) are queued for retry.` });

  return tips;
}
