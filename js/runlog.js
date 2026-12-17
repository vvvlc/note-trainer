// Per-run context recorded on every new run: who, which app version, which device and audio output,
// and how the time was spent (active, in the background, long gaps without input).
import { logAttempts } from './log.js';

const GAP_MS = 60000;
const active = new Set();
let hiddenSince = document.visibilityState === 'hidden' ? performance.now() : null;

document.addEventListener('visibilitychange', () => {
  const now = performance.now();
  if (document.visibilityState === 'hidden') {
    hiddenSince = now;
  } else if (hiddenSince != null) {
    for (const r of active) r._addBackground(hiddenSince, now);
    hiddenSince = null;
  }
});

/** ISO 8601 in local time with the UTC offset, e.g. 2026-12-17T04:23:11.123+01:00 */
export function isoLocal(ms) {
  if (ms == null) return null;
  const d = new Date(ms);
  const pad = (n, l = 2) => String(Math.abs(n)).padStart(l, '0');
  const off = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}${off >= 0 ? '+' : '-'}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
}

export const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || null;

export function platformInfo() {
  const ua = navigator.userAgent;
  const standalone = matchMedia('(display-mode: standalone)').matches;
  return {
    platform: navigator.userAgentData?.platform || navigator.platform || null,
    mobile: navigator.userAgentData?.mobile ?? /Mobi|Android/i.test(ua),
    userAgent: ua,
    installedApp: standalone,
    screen: `${screen.width}x${screen.height}`,
  };
}

/**
 * Start tracking a run. env.ui.runInfo() supplies { playerName, appVersion, audio }.
 * Times inside the run are performance.now() values; `perf0` is the run start on that clock.
 */
export class RunContext {
  constructor(env, type) {
    this.type = type;
    this.startMs = Date.now();
    this.perf0 = performance.now();
    this.id = this.startMs;
    const info = env.ui.runInfo ? env.ui.runInfo() : {};
    this.playerName = info.playerName || null;
    this.appVersion = info.appVersion || null;
    this.audio = info.audio || null;
    this.backgroundMs = 0;
    this.lastActivity = this.perf0;
    this.gaps = [];
    this.promptSeq = 0;
    if (hiddenSince != null) this._hiddenAtStart = this.perf0;
    active.add(this);
  }

  _addBackground(from, to) {
    const a = Math.max(from, this.perf0);
    if (to > a) this.backgroundMs += to - a;
  }

  /** ms offset from run start for a performance.now() timestamp */
  off(perf) { return perf == null ? null : Math.round(perf - this.perf0); }
  /** wall-clock ISO time for a performance.now() timestamp */
  iso(perf) { return perf == null ? null : isoLocal(this.startMs + (perf - this.perf0)); }

  /** Record that the player did something at perf time ts (input), to detect gaps > 60 s. */
  activity(ts) {
    if (ts - this.lastActivity > GAP_MS) this.gaps.push({ fromMs: this.off(this.lastActivity), durationMs: Math.round(ts - this.lastActivity) });
    if (ts > this.lastActivity) this.lastActivity = ts;
  }

  nextPromptId() { this.promptSeq++; return { promptId: `${this.id}-${this.promptSeq}`, promptSeq: this.promptSeq }; }

  /** Fields added to the run record when it is saved. */
  end(settingsInEffect) {
    const now = performance.now();
    active.delete(this);
    if (hiddenSince != null) this._addBackground(hiddenSince, now);
    if (now - this.lastActivity > GAP_MS) this.gaps.push({ fromMs: this.off(this.lastActivity), durationMs: Math.round(now - this.lastActivity), atEnd: true });
    const durationMs = Math.round(now - this.perf0);
    const audio = this.audio ? { ...this.audio } : null;
    return {
      logVersion: 1, // this run has a detailed log (attempts / rhythm rounds)
      playerName: this.playerName,
      appVersion: this.appVersion,
      platform: platformInfo(),
      timeZone: timeZone(),
      audio,
      durationMs,
      backgroundMs: Math.round(this.backgroundMs),
      activeMs: Math.max(0, durationMs - Math.round(this.backgroundMs)),
      gapsOver60s: this.gaps,
      settingsInEffect: settingsInEffect ?? null,
    };
  }
}

/**
 * Collects the attempt rows of one prompt and writes them when its outcome is known.
 * Rows of a prompt abandoned by Stop are written with promptOutcome 'abandoned'.
 */
export class PromptLog {
  constructor(ctx, base) {
    this.ctx = ctx;
    this.base = base; // fields shared by all rows of the prompt
    this.rows = [];
    this.keyIndex = 0;
    this.flushed = false;
  }

  add(fields, ts) {
    this.keyIndex += fields.event === 'answer' || fields.event === 'repeat' ? 1 : 0;
    if (ts != null && fields.event !== 'timeout') this.ctx.activity(ts);
    this.rows.push({
      ...this.base,
      ...fields,
      keyIndex: fields.event === 'answer' || fields.event === 'repeat' ? this.keyIndex : null,
      eventMs: this.ctx.off(ts),
      t: ts == null ? Date.now() : Math.round(this.ctx.startMs + (ts - this.ctx.perf0)),
    });
  }

  flush(outcome) {
    if (this.flushed) return;
    this.flushed = true;
    if (!this.rows.length) return;
    for (const r of this.rows) r.promptOutcome = outcome;
    logAttempts(this.rows);
  }
}
