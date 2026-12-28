// "Export for AI analysis": one self-describing file (JSON inside a .txt) with the practice history,
// a readme and data dictionary written from this code, the changelog, and a cross-check summary.
import { loadRuns } from './store.js';
import { readRows } from './log.js';
import { isoLocal, timeZone } from './runlog.js';
import { RUNNING_VERSION, CHANGELOG } from './updates.js';

const DAY = 864e5;

// ---------------------------------------------------------------------------------------------
// README (keep in sync with the code it describes)
// ---------------------------------------------------------------------------------------------
export const README = {
  app: 'Note Trainer: a phone web app for practising piano sight reading, ear training and rhythm with a Roland HP704 (or any MIDI piano) over Bluetooth, or an on-screen keyboard / TAP pad. All data is stored on the phone; this file is a read-only export.',
  howToRead: [
    'Tables are {"columns": [...], "rows": [[...]]}; each row has one value per column, in column order. "dictionary" explains every column.',
    'Missing or unknown values are null (never 0). Booleans are true/false.',
    'Wall-clock times are ISO 8601 in local time with the UTC offset (e.g. 2026-12-17T04:23:11.123+01:00); timeZone gives the IANA zone. Times inside a run are ms offsets from the run start (runs.startTime), all on the browser\'s performance.now() clock, so they can be compared with each other exactly.',
    'Old runs recorded before app version 2.9.0 have no per-answer log: they appear in "runs" with hasLog=false and null for everything they never recorded. Their wrong answers are in "legacyMistakes" (wrong answers only; correct answers were never stored, so do not compute accuracy per note from them).',
    'The "summary" block is computed by the app separately from the rows, as a cross-check.',
  ],
  exercises: {
    sight: 'Sight reading. A prompt shows 1–6 notes on a treble or bass staff (clef "mixed" picks a clef per prompt). The player must play them: multiMode "sequence" = in order, "chord" = together (any order); "single" = one note. A prompt is correct when every note is played correctly; the first wrong key ends the prompt as wrong; if a time limit is set and runs out, the prompt ends as timeout. With strictOctave false, any octave of the right pitch class counts.',
    ear: 'Ear training. The app plays the target note(s) (on the piano when connected, otherwise the phone), optionally preceded by a reference C4. The prompt runs in stages: ready → ref (reference C4) → listen (target audio) → turn ("Your turn"). Keys pressed before "turn" are ignored (logged as event "early", never as answers). Replay is allowed during "turn"; it replays the target and restarts the timer. Matching rules are as in sight reading.',
    review: 'Retry mistakes. Notes review: prompts are built around weak notes (see weakItems) mixed with ordinary notes from the normal range, using the normal sight or ear settings for that clef/kind. Rhythm review: failed rhythm patterns, each paired with a freshly generated pattern. runs.type is "review" for both; runs.isRhythm tells them apart; attempts.kind tells sight vs ear prompts.',
    game: 'Hidden Melody. The player reads a public-domain tune note by note (one note = one prompt, kind "game"). A wrong key resets the combo and the player stays on that note until it is played correctly (every key is logged). Optional time per note: when it runs out the note counts as missed (timeout) and the game moves on. Each tune is one run.',
    rhythm: 'Rhythm. A 1–2 bar pattern is shown (optionally played once first: "demo"), then a one-bar count-in, then the player taps it on any key or the TAP pad while a metronome clicks. Only tap onset times matter.',
    ladder: '16th ladder (runs.type rhythm, rhythmRounds.ladderCell set): one 4/4 bar with one 16th-note cell mixed with quarters, counted aloud as ko-lo-běž-ka. 3 passes in a row +5 BPM, 2 fails in a row -5 BPM, 40–70 BPM; all syllables up to 50, one word per beat up to 60, none above. Its fails are not added to the weak rhythms.',
    daily: 'Daily practice runs the parts sight → ear → rhythm → review for set minutes; every part creates normal runs that share runs.sessionId.',
  },
  timing: {
    responseMs: 'From the moment the prompt was ready to the timestamp of the input event (the browser\'s own event time for MIDI / Bluetooth / touch). Ready = sight and game: the first animation frame after the note was drawn (requestAnimationFrame time); ear: the scheduled end of the target audio (start of "Your turn"), re-set after each replay. For 2nd and later notes of a multi-note prompt, responseMs is still measured from the prompt start, so the gap between notes is the difference of consecutive responseMs values.',
    eventMs: 'Offset of the input (or timeout) from the run start. promptReadyMs is the prompt\'s ready time on the same scale.',
    rhythm: 'All rhythm times are ms from the round start on one clock (performance.now()). rawMs is when the tap event happened; correctedMs = rawMs − latencyMs (the calibrated input latency for the sound path in use). offsetMs = matched correctedMs − expectedMs (positive = late).',
  },
  scoring: {
    sightEarReview: 'runs.prompts counts finished prompts; runs.correct counts prompts answered fully correctly (no wrong key, no timeout). runs.avgMsApp is the app\'s own average for correct prompts, measured from prompt creation to the moment the app handled the last key — it differs slightly from attempts.responseMs, which is the precise measure.',
    game: 'Points per note: first try = round(10 × multiplier + speed bonus); multiplier = min(3, 1 + 0.5 × floor(combo / 5)); speed bonus +5 under 1.2 s, +2 under 2.5 s (measured from when the note became current); a note played correctly after a wrong key = 2 points; timeout = 0. Stars from first-try accuracy: ≥95% 3, ≥80% 2, else 1. runs.prompts = notes reached, runs.correct = notes right first time.',
    rhythm: 'Windows: good = max(45 ms, 10% of a beat), ok = max(90 ms, 20% of a beat). Each expected onset, in order, takes the nearest unused tap within the ok window (good or ok), otherwise it is a miss; unused taps are extras. score = max(0, round(100 × (good + 0.6 × ok − 0.5 × extras) / expected)). pass = no misses and no extras. Taps earlier than half a beat before the play start are ignored (listed as ignoredTaps). runs.prompts = rounds, runs.correct = passed rounds.',
  },
  weakItems: {
    notes: 'Each note has a weight per clef (treble, bass) and for ear: +2 on a mistake (first wrong key of a prompt, or each unanswered note on timeout; in Hidden Melody once per note), −1 for every note of a correctly answered prompt (in Hidden Melody: when played right first time); range 0–10. attempts.weakWeightBefore is the weight just before the input.',
    selection: 'With "show weak notes more often" on, a note\'s chance of being picked is proportional to 1 + 3 × weight. With "repeat missed notes" on, a missed note comes back 3 prompts later in the same run.',
    review: 'Notes review: a prompt is built around a weak note (weight > 0) with probability min(0.5, 0.2 + 0.08 × number of weak notes), forced when 3 prompts in a row had none, never the same weak note twice in a row; otherwise around an ordinary note. The review ends early when no weak notes are left.',
    rhythm: 'A failed fresh pattern gets weight +2 (max 5); in review a failed pattern gets +1, a passed one −1.',
  },
  knownLimitations: [
    'Bluetooth MIDI adds roughly 10–30 ms between the key press and the event time on the phone; it is not subtracted from responseMs (it is part of the calibrated latency in rhythm).',
    'In ear training with sound from the piano, the note reaches the player a little after its scheduled time (Bluetooth out); responseMs is measured from the scheduled end.',
    'Ready time for drawn notes is the animation-frame time; the screen shows it up to one frame (~16 ms) later.',
    'Note-off (release) and velocity are not recorded.',
    'A rhythm round stopped before it was scored is not logged. A notes prompt stopped mid-way is logged with promptOutcome "abandoned" and is not counted in runs.prompts.',
    'Runs with zero finished prompts are not saved, so a few attempts (e.g. early inputs or an abandoned first prompt) may have a runId that is not in the runs table.',
    'Daily-practice pauses end the current run; leaving the app during a free run does not pause it (that time is backgroundMs).',
    'Runs before 2.9.0: no attempts, no rhythm taps; their settings field may describe the sight-reading settings even for ear review runs, and Hidden Melody runs have no settings.',
    'Data comes from one browser on one device.',
  ],
};

// ---------------------------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------------------------
const RUN_COLS = [
  ['runId', 'Run identifier (= start time in ms since 1970-01-01 UTC).', 'integer'],
  ['startTime', 'Run start, local time with UTC offset.', 'ISO 8601'],
  ['endTime', 'Run end, local time with UTC offset.', 'ISO 8601'],
  ['type', 'Exercise of the run.', 'sight | ear | review | rhythm | game'],
  ['isRhythm', 'true for rhythm runs (type rhythm, or review of rhythm patterns).', 'boolean'],
  ['hasLog', 'true when attempts / rhythm rounds were recorded for this run (app 2.9.0+).', 'boolean'],
  ['playerName', 'Name chosen before practising.', 'text | null'],
  ['appVersion', 'App version that recorded the run.', 'semver | null'],
  ['sessionId', 'Daily practice session this run belongs to.', 'integer | null'],
  ['prompts', 'Finished prompts as counted by the app (rhythm: scored rounds; game: notes reached).', 'count'],
  ['correct', 'Correct prompts as counted by the app (rhythm: passed rounds; game: notes right first time).', 'count'],
  ['avgMsApp', 'App\'s own average time for correct prompts (see readme.scoring).', 'ms | null'],
  ['bestStreak', 'Longest run of correct prompts (game: best combo).', 'count | null'],
  ['score', 'Hidden Melody points.', 'points | null'],
  ['stars', 'Hidden Melody stars (0 for unfinished tunes).', '0–3 | null'],
  ['songId', 'Hidden Melody tune.', 'text | null'],
  ['unfinished', 'Hidden Melody tune left before the end.', 'boolean | null'],
  ['rhythmAvgScore', 'Average rhythm round score.', '0–100 | null'],
  ['rhythmMeanErrMs', 'Average signed timing error of matched taps (positive = late).', 'ms | null'],
  ['durationMs', 'Run duration.', 'ms | null'],
  ['activeMs', 'durationMs minus time the app was in the background.', 'ms | null'],
  ['backgroundMs', 'Time the app was hidden (other app, screen off) during the run.', 'ms | null'],
  ['gapsOver60s', 'Periods of more than 60 s without input: [{fromMs, durationMs, atEnd?}] with fromMs from run start.', 'array | null'],
  ['audioOutput', 'Where app sounds played.', 'piano | phone | null'],
  ['audioOutputLatencyMs', 'Phone audio output latency reported by the browser.', 'ms | null'],
  ['platform', 'Device platform, mobile flag, installed-app flag, screen size, user agent.', 'object | null'],
  ['settingsInEffect', 'Settings that actually shaped the run (per type; see readme.exercises).', 'object | null'],
  ['legacySettings', 'The settings object older app versions stored (may be inaccurate, see knownLimitations).', 'object | null'],
];

const ATTEMPT_COLS = [
  ['attemptId', 'Row identifier (increasing in recording order).', 'integer'],
  ['time', 'When the input (or timeout) happened, local time with UTC offset.', 'ISO 8601'],
  ['runId', 'Run (see runs.runId).', 'integer'],
  ['runType', 'Type of the run.', 'sight | ear | review | game'],
  ['kind', 'What the prompt asked.', 'sight | ear | game'],
  ['promptId', 'Prompt identifier: "<runId>-<promptSeq>".', 'text'],
  ['promptSeq', 'Prompt number within the run (1, 2, …).', 'integer'],
  ['noteIndex', 'Which note of the prompt this row is about (0-based; sequence order or low-to-high for chords); null for early inputs.', 'integer | null'],
  ['notesInPrompt', 'Number of notes in the prompt.', '1–6'],
  ['multiMode', 'How a multi-note prompt is played.', 'single | sequence | chord'],
  ['event', 'answer = key evaluated against a target; repeat = re-press of an already-correct chord/sequence note (not evaluated); early = key before "Your turn" in ear training (ignored); timeout = time ran out for this note.', 'answer | repeat | early | timeout'],
  ['clef', 'Staff the note was shown on, or "ear".', 'treble | bass | ear'],
  ['targetMidi', 'Expected note as MIDI number (60 = middle C).', '0–127 | null'],
  ['targetName', 'Expected note name.', 'e.g. C4, F♯5 | null'],
  ['playedMidi', 'Key played.', '0–127 | null'],
  ['playedName', 'Key played, name (sharps for black keys).', 'text | null'],
  ['correct', 'Whether the key matched the target (null for repeat / early).', 'boolean | null'],
  ['timedOut', 'true for timeout rows.', 'boolean'],
  ['responseMs', 'Prompt ready → this input (see readme.timing). Null for timeout and early rows.', 'ms | null'],
  ['promptReadyMs', 'When the prompt became ready, ms from run start.', 'ms | null'],
  ['eventMs', 'When this input / timeout happened, ms from run start.', 'ms | null'],
  ['keyIndex', 'Nth evaluated key within the prompt (answer and repeat rows).', 'integer | null'],
  ['promptOutcome', 'How the prompt ended: correct, wrong, timeout, or abandoned (Stop mid-prompt; not counted in runs.prompts). Game: correct = first try, wrong = right after a wrong key.', 'correct | wrong | timeout | abandoned'],
  ['inputSource', 'Where the key came from.', 'ble | web-midi | onscreen-key | tap-pad | null'],
  ['timeLimitMs', 'Time limit of the prompt.', 'ms | null (no limit)'],
  ['strictOctave', 'Octave had to match exactly.', 'boolean'],
  ['referenceMidi', 'Ear: reference note played before the target.', '60 | null'],
  ['replayCount', 'Ear: how many times the target was replayed before this row.', 'count | null (not ear)'],
  ['earStage', 'Early rows: stage when the key was pressed.', 'ready | ref | listen | null'],
  ['weakWeightBefore', 'Weak weight of the target note just before this row.', '0–10 | null'],
  ['songId', 'Hidden Melody tune.', 'text | null'],
  ['songNoteIndex', 'Hidden Melody: position of the note in the tune (0-based).', 'integer | null'],
];

const ROUND_COLS = [
  ['roundId', 'Round identifier.', 'integer'],
  ['time', 'Round start, local time with UTC offset.', 'ISO 8601'],
  ['runId', 'Run (see runs.runId).', 'integer'],
  ['runType', 'rhythm or review (retry of failed patterns).', 'rhythm | review'],
  ['roundSeq', 'Round number within the run.', 'integer'],
  ['roundStartRunMs', 'Round start, ms from run start.', 'ms'],
  ['patternId', 'Canonical pattern: "<beats>/<measures>:" then cells separated by |, durations in 16ths, r = rest (e.g. 4/1:4|2.2|r4|4).', 'text'],
  ['isRetryPattern', 'Pattern came from the weak-rhythm list.', 'boolean'],
  ['isRepeat', 'The same pattern replayed with Retry or Loop (2.24.0+).', 'boolean | null'],
  ['bpm', 'Tempo.', 'beats per minute'],
  ['beats', 'Beats per bar.', '3 | 4'],
  ['measures', 'Bars in the pattern.', '1 | 2'],
  ['level', 'Pattern difficulty level (null for retried patterns).', '1–4 | null'],
  ['demo', 'Pattern was played once before the count-in.', 'boolean'],
  ['metronome', 'Clicks during playing.', 'boolean'],
  ['slidingBar', 'The sliding bar followed the beat on the notation (false = read without help; null in rounds before 2.15.0).', 'boolean | null'],
  ['latencyKey', 'Which calibrated latency applied: latency (sounds from the phone) or latencyPiano (sounds from the piano).', 'latency | latencyPiano'],
  ['latencyMs', 'Latency subtracted from every tap.', 'ms'],
  ['soundsOnPiano', 'Clicks/notes played on the piano.', 'boolean | null'],
  ['ladderCell', '16th ladder: the one-beat rhythm being practised (durations in 16ths); null in other rhythm rounds.', 'text | null'],
  ['syllableHelp', '16th ladder: which counting syllables were shown before the result.', 'full | word | first (before 2.25.0) | none | null'],
  ['beatMs', 'Length of one beat.', 'ms'],
  ['goodWindowMs', '|offset| ≤ this = good.', 'ms'],
  ['okWindowMs', '|offset| ≤ this = ok, beyond = miss.', 'ms'],
  ['countInStartMs', 'First count-in click, ms from round start.', 'ms'],
  ['playStartMs', 'Beat 1 of the pattern, ms from round start.', 'ms'],
  ['endMs', 'When the round was scored, ms from round start.', 'ms'],
  ['score', 'Round score (readme.scoring.rhythm).', '0–100'],
  ['pass', 'No misses and no extras.', 'boolean'],
  ['good', 'Onsets hit within the good window.', 'count'],
  ['ok', 'Onsets hit within the ok window.', 'count'],
  ['miss', 'Onsets with no tap in the ok window.', 'count'],
  ['extra', 'Taps not matched to an onset.', 'count'],
  ['meanErrMs', 'Mean signed offset of matched taps (positive = late).', 'ms | null'],
  ['meanAbsErrMs', 'Mean absolute offset of matched taps.', 'ms | null'],
];

const TAP_COLS = [
  ['roundId', 'Rhythm round (see rhythmRounds.roundId).', 'integer'],
  ['row', 'onset = an expected note (with its matched tap, if any); extra = a tap matched to no onset; ignored = a tap before the play window (not scored).', 'onset | extra | ignored'],
  ['onsetIndex', 'Expected note number in the pattern (0-based).', 'integer | null'],
  ['expectedMs', 'When the note was due, ms from round start.', 'ms | null'],
  ['tapIndex', 'Tap number within the round (0-based, scored taps only).', 'integer | null'],
  ['tapRawMs', 'When the tap event happened, ms from round start.', 'ms | null'],
  ['tapCorrectedMs', 'tapRawMs − latencyMs.', 'ms | null'],
  ['offsetMs', 'tapCorrectedMs − expectedMs for matched taps (positive = late).', 'ms | null'],
  ['grade', 'good / ok / miss for onsets; extra / ignored for unmatched taps.', 'good | ok | miss | extra | ignored'],
  ['inputSource', 'Where the tap came from.', 'ble | web-midi | onscreen-key | tap-pad | null'],
];

const LEGACY_COLS = [
  ['runId', 'Run (see runs.runId).', 'integer'],
  ['time', 'When the mistake happened.', 'ISO 8601'],
  ['kind', 'Prompt kind (old runs without it were sight reading).', 'sight | ear | game | rhythm'],
  ['clef', 'Staff, or "ear".', 'treble | bass | ear | null'],
  ['targetName', 'Expected note.', 'text | null'],
  ['targetMidi', 'Expected note, MIDI.', '0–127 | null'],
  ['playedName', 'Key played (null = time ran out).', 'text | null'],
  ['playedMidi', 'Key played, MIDI.', '0–127 | null'],
  ['rhythmPattern', 'Failed rhythm pattern id.', 'text | null'],
  ['rhythmMiss', 'Missed onsets in that rhythm round.', 'count | null'],
  ['rhythmExtra', 'Extra taps in that rhythm round.', 'count | null'],
];

const table = (cols, rows) => ({ columns: cols.map((c) => c[0]), rows });
const dict = (cols) => Object.fromEntries(cols.map(([name, meaning, values]) => [name, { meaning, values }]));
const nv = (v) => (v === undefined ? null : v);

function runRow(r) {
  const hasLog = r.logVersion === 1;
  const isRhythm = !!r.rhythm;
  return [
    r.start, isoLocal(r.start), isoLocal(r.end), r.type || 'sight', isRhythm, hasLog, nv(r.playerName), nv(r.appVersion), nv(r.sessionId),
    r.rounds, r.correct, nv(r.avgMs), nv(r.bestStreak), r.type === 'game' ? nv(r.score) : null, r.type === 'game' ? nv(r.stars) : null,
    nv(r.song), r.type === 'game' ? !!r.partial : null,
    isRhythm ? (r.avgScore == null ? null : Math.round(r.avgScore * 10) / 10) : null,
    isRhythm ? (r.meanErr == null ? null : Math.round(r.meanErr * 10) / 10) : null,
    hasLog ? r.durationMs : null, hasLog ? r.activeMs : null, hasLog ? r.backgroundMs : null, hasLog ? r.gapsOver60s : null,
    r.audio ? nv(r.audio.output) : null, r.audio ? nv(r.audio.outputLatencyMs) : null, nv(r.platform), nv(r.settingsInEffect),
    hasLog ? null : nv(r.settings),
  ];
}

const attemptRow = (a) => ATTEMPT_COLS.map(([k]) => (k === 'time' ? isoLocal(a.t) : nv(a[k])));

function roundRow(r) {
  return ROUND_COLS.map(([k]) => (k === 'time' ? isoLocal(r.t) : nv(r[k])));
}

function tapRows(r) {
  const rows = [];
  for (const e of r.expected) {
    const tap = e.tapIndex == null ? null : r.taps[e.tapIndex];
    rows.push([r.roundId, 'onset', e.onsetIndex, e.expectedMs, nv(e.tapIndex), tap ? tap.rawMs : null, tap ? tap.correctedMs : null, nv(e.offsetMs), e.grade, tap ? nv(tap.source) : null]);
  }
  for (const t of r.taps) if (t.extra) rows.push([r.roundId, 'extra', null, null, t.tapIndex, t.rawMs, t.correctedMs, null, 'extra', nv(t.source)]);
  for (const t of r.ignoredTaps || []) rows.push([r.roundId, 'ignored', null, null, null, t.rawMs, t.correctedMs, null, 'ignored', nv(t.source)]);
  return rows;
}

function legacyRows(runs) {
  const rows = [];
  for (const r of runs) {
    if (r.logVersion === 1) continue;
    for (const m of r.mistakes || []) {
      const rhythm = m.kind === 'rhythm';
      rows.push([r.start, isoLocal(m.t), m.kind || 'sight', rhythm ? null : nv(m.clef), rhythm ? null : nv(m.target), rhythm ? null : nv(m.targetMidi),
        rhythm ? null : nv(m.played), rhythm ? null : nv(m.playedMidi), rhythm ? m.pattern : null, rhythm ? m.miss : null, rhythm ? m.extra : null]);
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------------------------
// Summary: totals from the app's own run records, next to the same totals counted from the rows.
// ---------------------------------------------------------------------------------------------
// Summary group of a run: sight | ear | review | game | rhythm | review-rhythm
const groupOf = (type, isRhythm) => (isRhythm ? (type === 'review' ? 'review-rhythm' : 'rhythm') : type || 'sight');

export function buildSummary(runs, attempts, rounds) {
  const logged = runs.filter((r) => r.logVersion === 1);
  const runIds = new Set(logged.map((r) => r.start));
  const byType = {};
  for (const r of runs) {
    const k = groupOf(r.type, !!r.rhythm);
    const t = (byType[k] ||= { runs: 0, runsWithLog: 0, prompts: 0, correct: 0, activeMs: 0, backgroundMs: 0 });
    t.runs++;
    t.prompts += r.rounds;
    t.correct += r.correct;
    if (r.logVersion === 1) { t.runsWithLog++; t.activeMs += r.activeMs; t.backgroundMs += r.backgroundMs; }
  }
  const events = {};
  for (const a of attempts) events[a.event] = (events[a.event] || 0) + 1;
  const promptOutcome = new Map();
  for (const a of attempts) promptOutcome.set(a.promptId, a);
  const outcomes = {};
  for (const a of promptOutcome.values()) outcomes[a.promptOutcome] = (outcomes[a.promptOutcome] || 0) + 1;

  // Cross-check per logged run type: prompts / correct from run records vs. from attempt rows.
  const crossCheck = {};
  for (const r of logged) {
    const k = groupOf(r.type, !!r.rhythm);
    const c = (crossCheck[k] ||= { promptsFromRuns: 0, correctFromRuns: 0, promptsFromRows: 0, correctFromRows: 0 });
    c.promptsFromRuns += r.rounds;
    c.correctFromRuns += r.correct;
  }
  for (const a of promptOutcome.values()) {
    if (!runIds.has(a.runId) || a.promptOutcome === 'abandoned') continue;
    const c = crossCheck[a.runType];
    if (!c) continue;
    c.promptsFromRows++;
    if (a.promptOutcome === 'correct') c.correctFromRows++;
  }
  for (const r of rounds) {
    if (!runIds.has(r.runId)) continue;
    const c = crossCheck[groupOf(r.runType, true)];
    if (!c) continue;
    c.promptsFromRows++;
    if (r.pass) c.correctFromRows++;
  }
  for (const c of Object.values(crossCheck)) c.match = c.promptsFromRuns === c.promptsFromRows && c.correctFromRuns === c.correctFromRows;

  return {
    runs: { total: runs.length, withLog: logged.length, legacy: runs.length - logged.length, byType },
    attempts: {
      rows: attempts.length, byEvent: events, prompts: promptOutcome.size, promptsByOutcome: outcomes,
      answers: events.answer || 0, correctAnswers: attempts.filter((a) => a.event === 'answer' && a.correct).length,
      rowsWithoutSavedRun: attempts.filter((a) => !runIds.has(a.runId)).length,
    },
    rhythm: {
      rounds: rounds.length, passed: rounds.filter((r) => r.pass).length,
      onsets: rounds.reduce((s, r) => s + r.expected.length, 0), scoredTaps: rounds.reduce((s, r) => s + r.taps.length, 0),
      ignoredTaps: rounds.reduce((s, r) => s + (r.ignoredTaps || []).length, 0),
      misses: rounds.reduce((s, r) => s + r.miss, 0), extras: rounds.reduce((s, r) => s + r.extra, 0),
    },
    crossCheck,
  };
}

// ---------------------------------------------------------------------------------------------
// Build the file
// ---------------------------------------------------------------------------------------------
/** days: number of days back, or null for everything. Returns { text, filename, counts }. */
export async function buildAiExport(days) {
  const since = days ? Date.now() - days * DAY : 0;
  const runs = loadRuns().filter((r) => r.start >= since);
  const attempts = await readRows('attempts', since);
  const rounds = await readRows('rhythmRounds', since);
  const tapRowsAll = rounds.flatMap(tapRows);
  const players = [...new Set(runs.map((r) => r.playerName).filter(Boolean))];
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const filename = `note-trainer-ai-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.txt`;

  const doc = {
    format: 'note-trainer-ai-export',
    formatVersion: 1,
    generatedAt: isoLocal(now.getTime()),
    timeZone: timeZone(),
    appVersion: RUNNING_VERSION,
    range: days ? { lastDays: days, from: isoLocal(since), to: isoLocal(now.getTime()) } : { lastDays: null, from: null, to: isoLocal(now.getTime()) },
    players,
    readme: README,
    dictionary: { runs: dict(RUN_COLS), attempts: dict(ATTEMPT_COLS), rhythmRounds: dict(ROUND_COLS), rhythmTaps: dict(TAP_COLS), legacyMistakes: dict(LEGACY_COLS) },
    changelog: CHANGELOG.map((e) => ({ version: e.version, date: e.date, changes: e.items })),
    summary: buildSummary(runs, attempts, rounds),
    runs: table(RUN_COLS, runs.map(runRow)),
    attempts: table(ATTEMPT_COLS, attempts.map(attemptRow)),
    rhythmRounds: table(ROUND_COLS, rounds.map(roundRow)),
    rhythmTaps: table(TAP_COLS, tapRowsAll),
    legacyMistakes: table(LEGACY_COLS, legacyRows(runs)),
  };
  return { text: serialize(doc), filename, counts: { runs: runs.length, attempts: attempts.length, rounds: rounds.length, taps: tapRowsAll.length } };
}

// Readable JSON with one table row per line (much smaller than fully indented JSON).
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
    } else {
      parts.push(`  ${JSON.stringify(k)}: ${JSON.stringify(v, null, 2).replace(/\n/g, '\n  ')}${comma}`);
    }
  });
  parts.push('}');
  return parts.join('\n');
}
