// Single source of truth for the app version and changelog.
// Classic script (not a module) so both the page and the service worker (importScripts) can load it.
// Release checklist: bump APP_VERSION, add a changelog entry here and in CHANGELOG.md, push to main and gh-pages.
self.APP_VERSION = '2.28.0';
self.APP_CHANGELOG = [
  {
    version: '2.28.0', date: '2026-12-30',
    items: [
      'Settings → Rhythm: the sound shift can switch itself on only for Bluetooth (Auto, by the delay the phone reports), and shows what it detected',
    ],
  },
  {
    version: '2.27.1', date: '2026-12-29',
    items: [
      'Calibrate for "Play phone sounds earlier": instead of a flashing circle, a bar slides back and forth and touches a block once a second with a click at each touch. Move a slider (or press −50 / −10 / +10 / +50) until the click lands exactly when the bar touches',
    ],
  },
  {
    version: '2.27.0', date: '2026-12-29',
    items: [
      'Calibrate for "Play phone sounds earlier" no longer uses tapping (reaction time made it unreliable). A circle flashes with a click once a second; press −50 / −10 / +10 / +50 until they feel together, then Save. Cancel keeps the old value',
    ],
  },
  {
    version: '2.26.1', date: '2026-12-29',
    items: [
      'The Calibrate button for "Play phone sounds earlier" now starts with short instructions, counts your taps live, says when a tap was too early or doubled, shows old → new value when done, and explains why it changed nothing when the taps were not reliable',
    ],
  },
  {
    version: '2.26.0', date: '2026-12-29',
    items: [
      'Settings → Rhythm: new Calibrate button for "Play phone sounds earlier". It taps along with screen flashes and then with clicks, and sets the slider to the difference',
    ],
  },
  {
    version: '2.25.1', date: '2026-12-28',
    items: [
      'Ear prompts in Retry mistakes show only the ear-training octaves on the on-screen keyboard; the ear screen no longer overlaps with the phone held sideways',
    ],
  },
  {
    version: '2.25.0', date: '2026-12-28',
    items: [
      '🪜 16ths: new Mix choice (16ths with eighths and rests), and the whole word (koloběžka) instead of only “ko” at 55–60 BPM',
    ],
  },
  {
    version: '2.24.0', date: '2026-12-28',
    items: [
      'Rhythm and 🪜 16ths: ⏸ Pause, ↻ Retry and 🔁 Loop buttons. Repeated patterns do not move the ladder tempo',
      'Settings → Rhythm: new "Play phone sounds earlier" slider, to line up the click with the sliding bar on Bluetooth headphones or speakers',
    ],
  },
  {
    version: '2.23.1', date: '2026-12-27',
    items: [
      "🪜 16ths: the count-in now follows the demo without a pause, so the beat stays steady",
    ],
  },
  {
    version: '2.23.0', date: '2026-12-27',
    items: [
      "🪜 16ths: new ladder exercise. One 16th rhythm at a time, counted as ko-lo-běž-ka, tempo 40–70 BPM follows your results and the syllables fade as you speed up",
    ],
  },
  {
    version: '2.22.0', date: '2026-12-22',
    items: [
      "Songs step practice: notes you played wrong turn red on the score (they stay after the run); a new round, ↻ restart or the next 🔁 loop round starts without red notes",
    ],
  },
  {
    version: '2.21.0', date: '2026-12-21',
    items: [
      "Songs: ⚙ \"The app plays the other hand\" (with Left or Right): in Listen the app plays only the other hand so you can play yours along; in Step, each note or chord you play brings in the other hand up to your next note, at the song tempo (on the piano or the phone). The piano echoing those notes is never counted as your mistake",
    ],
  },
  {
    version: '2.20.0', date: '2026-12-21',
    items: [
      "Songs: ⏸ pause also in Listen; ▶ continues from where it stopped (not from the start)",
      "Songs: count-in option (⚙): one measure of metronome before Listen and Step (and before each loop round); notes played during the count-in are ignored",
      "Songs: follow the piano's tempo (⚙, experimental): over Bluetooth the app reads the Roland piano's metronome tempo, so turning the Tempo knob on the piano sets the song tempo, also while Listen plays",
      "Songs: Left / Right / Both hands is now on the song page (no longer behind ⚙); it applies to Listen and Step",
    ],
  },
  {
    version: '2.19.0', date: '2026-12-21',
    items: [
      "Songs step practice: ⏸ pause button. While paused the score and cursor stay, everything you play is ignored (no wrong notes, no progress) and the hesitation clock stops; ▶ resumes on the same note. The score gets an amber frame while paused",
      "Songs: shorter play bar text (\"m. 9–12\", \"2/30 · ✗0\") so it fits next to the buttons in portrait",
    ],
  },
  {
    version: '2.18.0', date: '2026-12-21',
    items: [
      "Songs: 🔁 loop next to ↻ restart: Listen repeats the passage until you stop; step practice saves each round, shows a short result (\"Round 2: ✓ clean!\") and starts the passage again; ■ Stop shows the result of the last completed round. Remembered per song",
      "Songs: the play bar uses icon buttons (↻ restart, 🔁 loop, ■ stop) to leave room for the range and progress",
    ],
  },
  {
    version: '2.17.4', date: '2026-12-21',
    items: [
      "Songs: ↻ Restart next to ■ Stop: step practice starts again from the first note with a clean count (the interrupted run is not saved); during Listen it plays the passage from the start",
    ],
  },
  {
    version: '2.17.3', date: '2026-12-20',
    items: [
      "Daily practice → Retry mistakes: rhythms now get at most 2 failed patterns and 40 % of the part when there are note mistakes too, so ear and sight mistakes get more time (rhythm used to take about half)",
      "Retry mistakes: treble, bass and ear are picked by how many unfixed mistakes each has, instead of equally",
      "Rhythm: the notation keeps the same size through reading, count-in, playing and the result (it used to bounce)",
      "Fixed: a \"Retry this…\" button from the previous result could stay visible during the next run",
    ],
  },
  {
    version: '2.17.2', date: '2026-12-20',
    items: [
      "Fixed: swiping at the bottom of Settings (or another long page) moved the whole page, tab bar included; now only the content scrolls and the tab bar stays at the bottom",
    ],
  },
  {
    version: '2.17.1', date: '2026-12-20',
    items: [
      "Retry these mistakes: starts with an ordinary note, and each missed note comes back twice with other notes in between, so even a single mistake is a real test",
    ],
  },
  {
    version: '2.17.0', date: '2026-12-20',
    items: [
      "After a sight, ear or rhythm run with mistakes, the result offers 🔁 Retry these mistakes: a short review of just that run's missed notes (or failed rhythms), mixed with ordinary prompts; it starts with an ordinary note and each missed note must be answered right twice",
      "The general Retry mistakes button is unchanged (all saved mistakes)",
    ],
  },
  {
    version: '2.16.0', date: '2026-12-20',
    items: [
      "Fixed: scrolling Settings with a finger on a slider, or a stray tap on its track, could change the value (this set Ear training in Daily practice to 0); sliders now change only when you drag them sideways",
      "Settings: changes are kept only after Apply. A bar shows Apply / Discard while there are unapplied changes, and leaving Settings asks: Apply, Discard or Keep editing",
      "Daily practice card shows the minutes of each part, and parts set to 0 as off",
    ],
  },
  {
    version: '2.15.0', date: '2026-12-20',
    items: [
      "Settings → Rhythm: new \"Sliding bar that follows the beat\" option; turn it off to read the rhythm without the moving bar (in free practice, the daily session and retries)",
      "The setting is recorded with each rhythm round and in the AI export",
    ],
  },
  {
    version: '2.14.1', date: '2026-12-20',
    items: [
      "Fixed: after an update was announced, Reload could keep the old version (or fail to start) for up to 10 minutes, because files came from the browser cache; the app now checks every file with the server and Reload waits for the new version",
      "If the app ever fails to start, a message offers a clean Reload",
    ],
  },
  {
    version: '2.14.0', date: '2026-12-20',
    items: [
      "Songs: 🎹 Step practice: the cursor waits on each note or chord of the chosen hands until you play it (on the piano or the on-screen keys), with no time pressure",
      "A wrong note is counted, flashes, and the keys to play light up; a note or chord that takes longer than 3 s counts as a hesitation",
      "At the end: wrong notes, hesitations and the measures to work on (also marked red on the measure picker), compared with your last run of the same passage; ↻ Again to repeat",
      "Step results are saved per song and included in backups (Reset history clears them)",
    ],
  },
  {
    version: '2.13.1', date: '2026-12-19',
    items: [
      "Songs: the song page fills the screen: the score in the middle, drawn so a whole line of music fits, and the on-screen piano always at the bottom (it no longer covers the score)",
      "Songs: hands, tempo, band and the song file moved behind ⚙; on a landscape phone the app header and tabs are hidden on the song page (‹ goes back) and the title, measures, ⚙ and ▶ Listen share one row",
      "Songs: rotating the phone while playing redraws the score for the new screen and the highlight and cursor carry on",
      "Songs: the page no longer scrolls as a whole, so the piano stays put when you scroll the score",
    ],
  },
  {
    version: '2.13.0', date: '2026-12-19',
    items: [
      'Songs: while a selection plays, the current measure is highlighted on the score and a cursor marks the current note',
      'Songs: playing switches to a play layout with only the music (and the keyboard); the score is drawn so a whole line fits the screen and it scrolls to follow the music',
      'Songs: without a piano, an on-screen piano sits at the bottom of the song page; the sounding notes light up, and tapping a key plays it',
    ],
  },
  {
    version: '2.12.0', date: '2026-12-19',
    items: [
      'New 🎼 Songs tab: import a song (one .json file, or a MusicXML score with its MIDI) and pick it from your song list',
      'See the score of the measures you choose (real notation, 2 per line in portrait, 4 in landscape)',
      'Choose right hand, left hand or both, and the tempo; ▶ Listen plays the selection on the piano (with the original velocities and pedal) or on the phone, optionally with the band accompaniment',
      'Songs are included in backups and kept by Reset history',
    ],
  },
  {
    version: '2.11.0', date: '2026-12-19',
    items: [
      'On-screen keyboard follows the clef: it slides to the low end for bass prompts and to the high end for treble prompts',
      'Keys are sized so 3 octaves are visible in landscape (at least 24 px wide in portrait)',
      'Fixed: the highest keys could be cut off at the right edge',
    ],
  },
  {
    version: '2.10.0', date: '2026-12-17',
    items: [
      'New 🎙 Record tab: records everything you play on the piano (notes, velocities, pedals) with the piano\u2019s own precise timing',
      '🤖 Send to AI shares a recording as a text file that asks for an analysis of your playing with suggestions how to improve (for example to the Claude app)',
      'Play recordings back on the piano or the phone, or save them as a standard MIDI file',
      'Recordings are kept separately from backups and practice history; a recording cut short by closing the app is recovered',
    ],
  },
  {
    version: '2.9.0', date: '2026-12-17',
    items: [
      'New: Settings → Data → "Export for AI analysis" shares a text file (last 30 days by default) with every run, answer and rhythm tap, plus an explanation of every column, to the Claude app',
      'Every answer is now recorded with its exact response time (from the moment the note appears or the ear-training note ends), input source and outcome; early keys in ear training are logged separately',
      'Rhythm rounds now record every expected and tapped time, the latency used and the timing offsets',
      'Runs record the player name, app version, device, audio output, active and background time, and the settings actually in effect (review runs no longer show sight-reading settings for ear notes)',
      'Optional player name on the Practice screen',
      'The answer log uses a larger storage area; the app asks to keep it permanently and shows whether that was granted. If anything cannot be saved, a red banner says so',
      'Backups now include the answer log and rhythm rounds (older backups can no longer be imported)',
    ],
  },
  {
    version: '2.8.0', date: '2026-12-14',
    items: [
      'Ear training shows each step clearly: ⏳ Next note → 🔈 Reference C4 (not the answer) → 🎧 Listen → 🎹 Your turn',
      'Keys pressed before “Your turn” are ignored (not counted as mistakes)',
      'After a mistake: your note rings out, then the right note is played and labelled, then a pause before the next prompt',
      'The reference C4 is a little softer than the note you have to find',
    ],
  },
  {
    version: '2.7.0', date: '2026-12-14',
    items: [
      'Hidden Melody: optional time per note (off, 2, 3, 5, 8 s on the tune list, or any value in Settings). A timed-out note counts as missed and the game moves on',
      'Hidden Melody: every wrong key is now counted in statistics, not just the first one on a note',
      'Hidden Melody: a tune you leave before the end is saved as an unfinished run, so its mistakes still show in Progress',
    ],
  },
  {
    version: '2.6.0', date: '2026-12-13',
    items: [
      'New game: Hidden Melody 🎵. Read a mystery tune note by note; the title is revealed as you go and the piano plays the melody at the end',
      '13 public-domain tunes (easy, medium, hard) for treble or bass clef, with combo, speed bonus, stars and best scores',
      'Progress: new "Melody" filter',
    ],
  },
  {
    version: '2.5.0', date: '2026-12-13',
    items: [
      'Focus mode: during an exercise only the music, a thin status line and the keyboard are shown',
      'Landscape: the on-screen keyboard is now visible and its keys stretch to fill the width',
      'The staff grows to use the free space (especially with the piano connected)',
    ],
  },
  {
    version: '2.4.0', date: '2026-12-13',
    items: [
      'With the piano connected, all app sounds come from the piano, including the rhythm metronome, count-in and rhythm demo',
      'Setting: metronome on the piano as high piano notes or as drum sounds (GM channel 10)',
      'Separate latency calibration for sounds from the phone and sounds from the piano',
    ],
  },
  {
    version: '2.3.0', date: '2026-12-13',
    items: [
      'App version shown in the header and in Settings → About, with this changelog',
      'Banner when a newer version has been deployed than the one running on the phone (checked at start, when the app comes back to the foreground, and every 10 minutes)',
      '"What’s new" message after an update',
    ],
  },
  {
    version: '2.2.0', date: '2026-12-13',
    items: [
      'The app’s notes (ear training, reference C, answer replays, on-screen keys) play on the connected piano instead of the phone',
      'Settings: "Play the app’s notes on the piano" and piano volume',
      'Notes echoed back by the piano are not counted as your answer',
    ],
  },
  {
    version: '2.1.0', date: '2026-12-13',
    items: [
      'Retry mistakes mixes weak notes with ordinary notes (never the same weak note twice in a row)',
      'Failed rhythms are paired with fresh patterns during review',
    ],
  },
  {
    version: '2.0.0', date: '2026-12-13',
    items: [
      'Ear training: the app plays a note, chord or melody and you play it back',
      'Rhythm exercise: notation, count-in, timing scored in milliseconds, latency calibration, TAP pad',
      '15-minute daily practice: sight reading → ear → rhythm → retry mistakes, with pause, streak and calendar',
      'Coach tips with one-tap setting changes; progress filtered by skill',
      'Screen stays on while the app is open',
      'Full specification in docs/SPEC.md',
    ],
  },
  {
    version: '1.0.0', date: '2026-12-12',
    items: [
      'Sight reading with treble, bass or both clefs, octave ranges, time limit, 1–6 notes as a chord or in order',
      'Bluetooth MIDI connection to the Roland HP704; on-screen keyboard when no piano is connected',
      'History with daily, weekly and monthly progress; mistakes tracked and repeated',
    ],
  },
];
