// Single source of truth for the app version and changelog.
// Classic script (not a module) so both the page and the service worker (importScripts) can load it.
// Release checklist: bump APP_VERSION, add a changelog entry here and in CHANGELOG.md, push to main and gh-pages.
self.APP_VERSION = '2.8.0';
self.APP_CHANGELOG = [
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
