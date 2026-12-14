// Persistence in localStorage (per device / browser).

const K_SETTINGS = 'nt.settings.v1';
const K_RUNS = 'nt.runs.v1';
const K_WEAK = 'nt.weak.v1';
const K_WEAK_RHYTHM = 'nt.weakRhythm.v1';
const K_DAILY = 'nt.daily.v1';
const K_GAMES = 'nt.games.v1';

export const DEFAULTS = {
  // sight reading
  timeLimit: 5, // seconds per prompt, 0 = no limit
  rounds: 20, // prompts per free run, 0 = endless
  clef: 'treble', // treble | bass | mixed
  treble: { lo: 4, hi: 5 },
  bass: { lo: 2, hi: 3 },
  notesCount: 1,
  multiMode: 'chord', // chord (together) | sequence (in order)
  accidentals: false,
  strictOctave: true,
  // ear training
  ear: { timeLimit: 10, lo: 4, hi: 4, accidentals: false, notesCount: 1, multiMode: 'sequence', strictOctave: true, reference: false },
  // rhythm
  rhythm: { bpm: 70, level: 1, beats: 4, measures: 1, demo: true, metronome: true, latency: 0, latencyPiano: 0, clickSound: 'piano' },
  // Hidden Melody game
  game: { timeLimit: 0 }, // seconds per note, 0 = no limit
  // daily session (minutes per part)
  daily: { sight: 6, ear: 4, rhythm: 3, review: 2 },
  // mistakes
  focusMistakes: true,
  retryMistakes: true,
  // general
  showNames: false,
  alwaysKeyboard: false,
  sound: true,
  pianoSound: true, // play the app's notes on the connected piano instead of the phone
  pianoVelocity: 80,
  keepAwake: true,
};

const NESTED = ['treble', 'bass', 'ear', 'rhythm', 'daily', 'game'];

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.warn('Storage write failed', e);
  }
}

export function loadSettings() {
  const s = read(K_SETTINGS, {});
  const out = { ...DEFAULTS, ...s };
  for (const k of NESTED) out[k] = { ...DEFAULTS[k], ...(s[k] || {}) };
  return out;
}
export const saveSettings = (s) => write(K_SETTINGS, s);

// Runs: { id, type: sight|ear|rhythm|review, start, end, rounds, correct, avgMs, ... }
export const loadRuns = () => read(K_RUNS, []).map((r) => ({ type: 'sight', ...r }));
export function addRun(run) {
  const runs = read(K_RUNS, []);
  runs.push(run);
  write(K_RUNS, runs);
}

// Weak notes: { [key]: { w, clef: treble|bass|ear, note, misses } }
export const loadWeak = () => read(K_WEAK, {});
export const saveWeak = (w) => write(K_WEAK, w);

// Weak rhythm patterns: [{ id, pattern, w, misses, last }]
export const loadWeakRhythms = () => read(K_WEAK_RHYTHM, []);
export const saveWeakRhythms = (l) => write(K_WEAK_RHYTHM, l);

// Daily sessions: [{ id, date, start, end, plannedMin, completed, parts: [{ type, ms, rounds, correct }] }]
export const loadDaily = () => read(K_DAILY, []);
export function saveDailyRecord(rec) {
  const list = loadDaily().filter((d) => d.id !== rec.id);
  list.push(rec);
  write(K_DAILY, list);
}

// Hidden Melody results: { ['songId:clef']: { completed, plays, best, stars, bestCombo, last } }
export const loadGames = () => read(K_GAMES, {});
export const saveGames = (g) => write(K_GAMES, g);

export function exportAll() {
  return {
    app: 'note-trainer', version: 2, exported: new Date().toISOString(),
    settings: loadSettings(), runs: read(K_RUNS, []), weak: loadWeak(), weakRhythms: loadWeakRhythms(), daily: loadDaily(), games: loadGames(),
  };
}

export function importAll(data) {
  if (!data || data.app !== 'note-trainer') throw new Error('Not a Note Trainer backup file');
  if (data.settings) write(K_SETTINGS, data.settings);
  if (Array.isArray(data.runs)) write(K_RUNS, data.runs);
  if (data.weak) write(K_WEAK, data.weak);
  if (Array.isArray(data.weakRhythms)) write(K_WEAK_RHYTHM, data.weakRhythms);
  if (Array.isArray(data.daily)) write(K_DAILY, data.daily);
  if (data.games) write(K_GAMES, data.games);
}

export function resetHistory() {
  write(K_RUNS, []);
  write(K_WEAK, {});
  write(K_WEAK_RHYTHM, []);
  write(K_DAILY, []);
  write(K_GAMES, {});
}
