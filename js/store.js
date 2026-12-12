// Persistence in localStorage (per device / browser).

const K_SETTINGS = 'nt.settings.v1';
const K_RUNS = 'nt.runs.v1';
const K_WEAK = 'nt.weak.v1';

export const DEFAULTS = {
  timeLimit: 5, // seconds per prompt, 0 = no limit
  rounds: 20, // prompts per run, 0 = endless
  clef: 'treble', // treble | bass | mixed
  treble: { lo: 4, hi: 5 },
  bass: { lo: 2, hi: 3 },
  notesCount: 1,
  multiMode: 'chord', // chord (together) | sequence (in order)
  accidentals: false,
  strictOctave: true,
  focusMistakes: true,
  retryMistakes: true,
  showNames: false,
  alwaysKeyboard: false,
  sound: true,
};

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
  return {
    ...DEFAULTS,
    ...s,
    treble: { ...DEFAULTS.treble, ...(s.treble || {}) },
    bass: { ...DEFAULTS.bass, ...(s.bass || {}) },
  };
}
export const saveSettings = (s) => write(K_SETTINGS, s);

export const loadRuns = () => read(K_RUNS, []);
export function addRun(run) {
  const runs = loadRuns();
  runs.push(run);
  write(K_RUNS, runs);
}

// weak: { [key]: { w, clef, note } }
export const loadWeak = () => read(K_WEAK, {});
export const saveWeak = (w) => write(K_WEAK, w);

export function exportAll() {
  return { app: 'note-trainer', version: 1, exported: new Date().toISOString(),
    settings: loadSettings(), runs: loadRuns(), weak: loadWeak() };
}

export function importAll(data) {
  if (!data || data.app !== 'note-trainer') throw new Error('Not a Note Trainer backup file');
  if (data.settings) write(K_SETTINGS, data.settings);
  if (Array.isArray(data.runs)) write(K_RUNS, data.runs);
  if (data.weak) write(K_WEAK, data.weak);
}

export function resetHistory() {
  write(K_RUNS, []);
  write(K_WEAK, {});
}
