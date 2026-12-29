# Note Trainer — Product & Technical Specification

Version 2.17.3 · 2026-12-20

This document describes the app completely enough to rebuild it from scratch. Section 12 holds the acceptance criteria.

---

## 1. Purpose

Note Trainer is a practice companion for an adult piano learner. It trains three skills:

1. **Sight reading:** see a note (or chord or short melody) on a staff and play it on the piano quickly.
2. **Ear (listening):** hear a note (or chord or melody) and play the same pitch(es).
3. **Rhythm:** read a rhythm, optionally hear it, and play it in time with a metronome.

It also **tracks growth over time** (daily, weekly and monthly). It **remembers every mistake** and brings it back until it is fixed. A **coach** turns the history into concrete suggestions.

The core habit is a **timeboxed daily session** (15 minutes by default). It covers each skill in turn and ends by retrying the day's mistakes.

### 1.1 Target setup

| Item | Value |
|---|---|
| Device | Android phone on the piano's music stand |
| Browser | Chrome for Android (current) |
| Piano | Roland HP704 (Bluetooth LE MIDI). Any BLE-MIDI or USB-MIDI keyboard should work |
| Fallback | On-screen piano keyboard (and a TAP pad for rhythm) when no piano is connected |
| Hosting | Static files over HTTPS (GitHub Pages: `https://vvvlc.github.io/note-trainer/`) |

### 1.2 Principles

- **No backend, no account.** Everything runs in the browser, and data stays on the device (with export/import).
- **No build step.** Plain HTML, CSS and ES modules, so it can be edited and deployed by copying files.
- **Installable and offline.** It's a PWA: manifest plus service worker.
- **Phone-first.** Big touch targets, readable at arm's length, works in portrait and landscape.
- **Honest feedback.** Show the correct answer right after a mistake, both visually and (for ear training) audibly.

---

## 2. Glossary

| Term | Meaning |
|---|---|
| Prompt | One question: the note(s) or rhythm the user must play |
| Run | A sequence of prompts of one exercise type, saved as one history record |
| Daily session | A timeboxed sequence of parts (sight → ear → rhythm → review), which creates several runs plus one daily record |
| Weak note | A note with a positive mistake weight, more likely to appear and eligible for review |
| Weak rhythm | A rhythm pattern the user failed, queued for retry |
| MIDI number | 60 = middle C (C4); 69 = A4 = 440 Hz |
| Octave n | C*n* … B*n* (scientific pitch notation) |

---

## 3. Screens

There are three tabs in a bottom navigation bar: **Practice**, **Settings** and **Progress**. A header shows the app name, the connection status pill (grey "No piano" or green with the device name), a **Bluetooth** button and a **MIDI** button. The MIDI button is hidden when Web MIDI is unavailable.

### 3.1 Practice tab: idle

- **Daily practice card** (a large gradient button):
  - title "Daily practice"
  - total minutes and the icons of the enabled parts (🎼 🎧 🥁 🔁)
  - status on the right: "Start ▶" or "✓ Done today", with the 🔥 streak
- **Exercise selector:** a segmented control with 🎼 Sight reading / 🎧 Ear / 🥁 Rhythm.
- **Start** (runs the selected exercise freely) and **Retry mistakes** (with a red badge counting weak notes plus weak rhythms).
- A score bar ("Ready", ✓ count, ✗ count, streak) and a timer bar.
- The **paper card** (cream background, dark ink in both themes) holds:
  - the staff/notation area
  - a feedback line
  - an actions row for context buttons (Replay, Start now, Resume)
- The on-screen keyboard or the TAP pad (see 3.4).

### 3.2 Practice tab: running

**Focus mode.** While an exercise, daily session or calibration runs, `body.running` is set and the screen shows only what's needed to play. This works in portrait and landscape.

- **Hidden:** the app header, the tab bar, the daily card, the exercise picker and Start / Retry mistakes. Everything returns when the run ends.
- **Shown, as a full-height column with no page scrolling:**
  1. A thin status line: progress (`3 / 20` or `#4`), ✓/✗ counts, streak, and **✕ Stop** (free runs only).
  2. In a daily session, the compact **session bar** above it:
     - icon, part name and step ("🎼 Sight reading · 1/4")
     - time left in the part (m:ss; "finishing…" once the time is up)
     - **Pause/Resume** and **Quit** (with confirmation)
     - a thin progress bar for the whole session
  3. The 4 px timer bar.
  4. The paper card, filling the remaining height. The staff SVG scales to fit both width and height, with one feedback line and the actions row under it.
  5. The on-screen keyboard or TAP pad, when no piano is connected (or "Always show on-screen keyboard" is on).
     - Keyboard height: `clamp(110px, 27vh, 200px)` in portrait, `clamp(96px, 38vh, 190px)` in landscape.
     - TAP pad: `clamp(90px, 26vh, 170px)` in portrait, `clamp(70px, 30vh, 150px)` in landscape.
- With the piano connected, the music gets the whole space below the status line.
- Page padding respects the safe-area insets on every side.

### 3.3 Feedback conventions

- Correct: a green flash of the paper and "✓ 1.3 s".
- Wrong: a red flash, "✗ You played A5 — it was G5", the played note drawn as a faded red notehead next to the target, the target drawn red, the names revealed, and the correct keys highlighted (yellow) on the on-screen keyboard.
- Timeout: "⏱ Time's up — G5".
- End of a free run: a summary with the big percentage, correct/total, average response time and best streak. Rhythm shows the average score and the early/late tendency instead.

### 3.4 Input surfaces

- **On-screen keyboard:**
  - shown when no piano is connected, or when "Always show on-screen keyboard" is on
  - the range covers whole octaves (C…B) around the current exercise's notes
  - scrolls horizontally, with the scroll centred on the range
  - white key width = `clamp(24px, availableWidth / min(whiteKeyCount, 21), 72px)`, recomputed on resize and rotation: the keys fill the width when the whole range fits, otherwise at least 3 octaves (21 white keys) are visible, never narrower than 24 px; black keys are 62% of the white-key width; C keys labelled (C4, C5, …)
  - **follows the clef:** with every sight-reading or review prompt the keyboard scrolls (smoothly, about 0.3 s; instantly with reduced motion) to its **low end for bass** and its **high end for treble** prompts; ear prompts and the idle screen are centred. It scrolls by clef, never to the note, so the position gives no hint. The scroll range includes the container's side padding
  - pressing a key plays a synth tone (unless sound is off, or during rhythm)
- **TAP pad:** a large dashed button replaces the keyboard during rhythm exercises and latency calibration when no piano is connected. Any piano key also works as a tap.

### 3.5 Settings tab

Settings are grouped into fieldsets. Every change saves immediately; there's no Save button. See section 8 for the full list and defaults.

### 3.6 Progress tab

From top to bottom:

1. **Coach card:** a list of tips, each with an icon and text, some with a one-tap action button that changes a setting (section 7).
2. **Practice calendar:** the last 28 days as a Monday-first grid. Cell shade shows minutes practised (0, <5, <10, <15, ≥15). A ✓ and green border mark days with a completed daily session. The header shows the 🔥 streak.
3. **Skill filter:** All / Sight / Ear / Rhythm. It applies to everything below.
4. **Tiles:** Today, This week and This month, each showing accuracy %, prompt count and minutes.
5. **Accuracy chart:**
   - Daily (last 14 days), Weekly (last 12 weeks, Monday start) or Monthly (last 12 months).
   - Bars show accuracy %, with a faint background bar for volume (prompts).
   - A table below lists the non-empty buckets: runs, prompts, accuracy, minutes.
6. **Weakest notes:** chips showing a clef icon (𝄞, 𝄢 or 🎧), the note name and the weight. Also a count of rhythm patterns waiting for a retry.
7. **Common confusions:** "expected → played" pairs from the last 30 days, with counts ("timeout" when nothing was played).
8. **Recent runs:** the last 12, with time, a 📅 mark if part of a daily session, exercise type, score, and detail (average response time, or rhythm timing tendency).

---

## 4. Exercises

### 4.1 Sight reading

**Prompt generation**

- Clef: treble, bass, or both. With both, each prompt picks a clef at random.
- Note pool for each clef: every natural note from C of the low octave to B of the high octave. If accidentals are on, it also includes C♯ D♯ F♯ G♯ A♯ and D♭ E♭ G♭ A♭ B♭. E♯, B♯, C♭ and F♭ are never used.
- Weight of a note = `1 + 3 × weakWeight(note)` when "Show weak notes more often" is on, otherwise 1.
- The first ("anchor") note is a weighted random pick. It avoids the previous prompt's notes when possible.
- **N notes, together (chord):**
  - Add notes from a weighted shuffle of the pool.
  - Skip any note that has the same MIDI number or the same staff position (letter and octave) as a chosen note.
  - Keep the total span ≤ 12 semitones (one hand).
  - Sort low to high.
- **N notes, in order (sequence):**
  - Weighted picks, with no immediate repeats.
  - The anchor is placed at a random position.
- **In-run retry:** a note answered wrong is queued to come back 3 prompts later in the same run, once, when "Repeat missed notes" is on. A due retry note becomes the next anchor.

**Answer matching**

- "Octave must match" on: the played MIDI number must equal the target's. Off: the pitch class must match (MIDI mod 12).
- **Chord:** each note-on marks the first un-hit matching target. Re-pressing an already-hit note is ignored. Any other note is wrong; the mistake is attributed to the closest un-hit target. The prompt is solved when every target is hit.
- **Sequence:** the next expected note must match, otherwise it's wrong. The current note is drawn in the accent colour and hit notes in green.
- Note-offs and velocity are ignored. A note-on with velocity 0 counts as a note-off.

**Timing**

- The time limit is per prompt (0.5–30 s, or 0 = none). A bar shrinks and turns red in the last 25%.
- Response time is measured from when the prompt is shown until it is solved.

**After each prompt**

- Correct: wait 450 ms, then the next prompt.
- Wrong or timeout: wait 1900 ms with the answer shown.

### 4.2 Ear training ("play the note you hear")

- The pool is every MIDI note in the configured octaves: naturals only, or all 12 pitch classes with "Include black keys" (spelled with sharps).
- **Every prompt runs in clearly separated stages.** Each stage has its own icon and label in place of the staff, so you always know what you're hearing. Sounds go to the piano when it is connected.

| Stage | Screen | Sound | Starts |
|---|---|---|---|
| ready | ⏳ "Next note…" | silence | when the prompt is created |
| ref (only with "reference C4") | 🔈 "Reference: C4 (not the answer)", grey | C4 for 0.8 s, softer (vol 0.26 ≈ velocity 65) | 0.7 s after ready |
| listen | 🎧 "Listen to the note(s)", blue | the target: melody notes 0.7 s apart, or a chord | 0.9 s after the reference ends (or at once without reference) |
| turn | 🎹 "Your turn — play the same note / the notes in order / together", green | silence | when the target has finished (1.0 s after the last melody note, 1.3 s after a chord) |

- **Input before "Your turn" is ignored.** It is not an answer and not a mistake; the feedback shows "⏳ Not yet — wait for “Your turn”".
- The response timer (if any) starts at "Your turn". **🔊 Replay** is enabled only during "Your turn". It replays the target without the reference (listen → turn) and restarts the timer.
- Matching works as in sight reading, with its own settings (time limit, octave strictness, number of notes, melody or chord).
- After the answer, the notes are revealed on a staff with their names. The clef is treble if the average MIDI ≥ 60, otherwise bass.
- **After a correct answer:** "✓ 1.2 s — G4", then the next prompt after 1.2 s.
- **After a mistake or timeout:** the feedback reads "✗ You played F4 · listen, the right note: E4" (or "⏱ Time's up · …").
  - Your own wrong note is left to ring out first. The correct note(s) play 1.0 s later (0.4 s after a timeout), melody notes 0.6 s apart.
  - Then 1.6 s of silence before the next prompt's "Next note…", so the answer replay, the reference C4 and the next note are never run together.
- Ear mistakes are stored as weak notes with the clef `ear`, keyed by the sharp spelling.

### 4.3 Rhythm

**Pattern model**

- Durations are in sixteenth-note units: 1=16th, 2=8th, 3=dotted 8th, 4=quarter, 6=dotted quarter, 8=half, 12=dotted half, 16=whole.
- A pattern is `{ beats: 3|4, measures: 1|2, cells: [{ pos, ev: [[duration, isRest], …] }] }`. Each cell starts on a beat.
- The cell vocabulary unlocks by level (weights in brackets):

| Level | Cells added |
|---|---|
| 1 | quarter (5), half (2), whole (1) |
| 2 | quarter rest (2), two eighths (4) |
| 3 | dotted quarter + eighth (2), eighth rest + eighth (2), dotted half (1), half rest (1) |
| 4 | four 16ths (3), eighth + two 16ths (2), two 16ths + eighth (2), dotted eighth + 16th (2) |

- Placement rules:
  - Whole and dotted-half cells only at the start of a measure.
  - Half-length cells in 4/4 only on beats 1 or 3; in 3/4 on any beat where they fit.
  - Cells never cross a bar line.
- Cells introduced at the current level get double weight. A pattern must have at least 2 onsets and more than one cell, otherwise it is regenerated.

**Notation (SVG, single-line staff)**

- Time signature as two stacked serif numbers. Bar lines, and a final double bar.
- Grey beat numbers under each beat.
- Spacing: each event gets width `20 + 8.5 × duration`, plus 22 px at each bar line.
- Noteheads: filled for quarter and shorter, hollow for half and whole. Stems up, except whole notes. Augmentation dot for durations 3, 6 and 12.
- Beams: a cell of two or more notes with no rests, all ≤ dotted 8th, is beamed.
  - The primary beam spans the cell.
  - A secondary beam connects consecutive 16ths.
  - A lone 16th gets a stub pointing toward its neighbour.
  - Unbeamed eighth and 16th notes get one or two flags.
- Rests use the SMuFL/Unicode glyphs 𝄻 𝄼 𝄽 𝄾 (font: Noto Music).
- During play, a vertical accent-coloured cursor moves through the pattern.
- After scoring, noteheads are coloured: green = good, amber = ok, red = miss. Small triangles under the line mark each tap (blue = matched, red = extra).

**Flow for one pattern** (beat = 60000 / BPM ms)

1. Show the pattern for 1.5 s ("Read the rhythm…").
2. If "Play the rhythm once before I play" is on, play it with a wood-block tick (and quiet clicks), showing "🎧 Listen…" and the moving cursor, then pause for one beat.
3. Count-in: one measure of clicks, accented on beat 1. The feedback shows ●○○○ → ●●○○ ….
4. Play: shows "Play!" and the cursor; metronome clicks continue if enabled.
   - The cursor (the sliding bar, in the demo and while playing) can be turned off with `rhythm.cursor` (2.15.0+); the notation then stays still.
5. Score at pattern end + 0.6 beat.

**Input**

- Any MIDI note-on, an on-screen key or the TAP pad counts as a tap. Only the onset time matters (MIDI event `timeStamp` when available).
- Taps earlier than half a beat before play starts are ignored.
- Each tap time is corrected by the calibrated latency of the active sound path (section 6.3): `tap − latency`.

**Scoring**

- Expected onset times: `playStart + pos × (beat / 4)` for each non-rest event.
- Windows: good = max(45 ms, 10% of a beat); ok = max(90 ms, 20% of a beat).
- Greedy matching: for each expected onset in order, take the nearest unused tap within the ok window and grade it good or ok; otherwise it's a miss. Unused taps are extras.
- `score = max(0, round(100 × (good + 0.6 × ok − 0.5 × extras) / expected))`.
- `pass = (miss == 0 && extras == 0)`.
- Timing tendency = the mean signed error of matched taps (positive = late).
- Feedback: "✓ 92% · 23 ms late", "right on the beat" when |mean| < 20 ms, or "✗ 1 missed, 2 extra · …".
- Next pattern after 1.6 s (pass) or 2.6 s (fail).
- Failed patterns go into the weak-rhythm list (weight +2, max 5). In review mode a pass is −1 and a fail +1. Entries with weight 0 older than 30 days are pruned.

**Latency calibration** (Settings → Rhythm → Calibrate)

- 12 clicks at 80 BPM: 4 to get ready, then the user plays along with 8.
- For each of those 8 clicks, take the nearest tap within 300 ms.
- With at least 5 matches, the median offset is saved as `rhythm.latency` (clamped to −150…400 ms).

**Sound-shift calibration** (Settings → Rhythm → "Match click to screen" → Calibrate, 2.26.0+; phone sounds only)

- An instruction screen with ▶ Start comes first. Part 1: 12 screen flashes at 80 BPM (no sound), the user taps on the last 8. Part 2: 12 clicks, the user taps on the last 8. A tap counts for a part only within half a beat of its 8 targets; earlier taps are ignored and reported ("too early"). Live line: tap count, last tap's offset, "extra tap" for doubles.
- Each target takes the nearest tap within 350 ms. Each part needs at least 5 matches.
- Input delay is the same in both parts, so `residual = median(click offsets) − median(flash offsets)` is how much later than the flash the click is still heard with the current `rhythm.soundShift`.
- New `rhythm.soundShift = current + residual`, rounded to 10 ms and clamped to 0…400. Nothing is saved, and the reasons are listed, when a part has no taps, fewer than 5 matches, 3 or more extra taps, or the spread (median absolute deviation) is above 60 ms. On success the result shows old → new, the median tap offset of both parts, with Run again / Back to Settings.
- Limit: people tap a little earlier on clicks than on flashes, so the result can be 20–30 ms off; fine-tune with the slider. It does not run while sounds go to the piano.

### 4.3a 16th ladder (2.23.0+)

`js/ladder.js`, a variant of the rhythm exercise. One 4/4 bar: the chosen cell (`1.1.1.1`, `1.1.2`, `2.1.1`, `3.1`) on 2–3 beats, quarters elsewhere. Syllables `ko lo běž ka` mark the 16th slots (grey = silent), `tá` a quarter. 3 clean rounds in a row: +5 BPM; 2 failed: −5 (40–70). Help: all syllables and a demo up to 50 BPM, one whole word per beat up to 60, none above. The choice `mix` puts two 16th beats among quarters, eighths and rests; the result always shows all, coloured by grade. A run lasts 5 minutes. Mastered = 8 of the last 10 rounds at 70 BPM clean. Progress is in `nt.ladder.v1` (in backups); fails do not enter the weak-rhythm list, and the Coach ignores ladder runs.

### 4.4 Retry mistakes (review)

Mistakes are always **mixed with ordinary material**, so that a single remembered mistake can't be recognised just because it is the only thing being asked.

- **Notes:**
  - For every clef that has weak notes (`treble`, `bass`, `ear`), the pool is the normal pool for that clef from the current settings, plus any weak notes outside that range.
  - Prompts use the normal settings for that exercise (notes per prompt, chord or sequence, time limit, octave rule).
  - Each prompt's anchor note is a **weak note** with probability `min(0.5, 0.2 + 0.08 × liveWeakCount)`, or forced when 3 prompts in a row had none. Otherwise it is a **filler**: a random non-weak note from the pool.
  - Clef choice (2.17.3+): each prompt picks a clef with weight = its number of live weak notes (0.15 when it has none left), so time goes where the mistakes are. Before, the clefs were equally likely.
  - A weak note is never repeated in two consecutive prompts.
  - "Live" weak notes are those whose weight is still > 0. When none are left, the review ends early ("all fixed").
- **Rhythms:** take up to N weak patterns (highest weight first; N = 5 from the button; in the daily session 3, or 2 when there are weak notes too). Pair each with a freshly generated pattern in random order, so two failed patterns are never adjacent. Only failed patterns change their weak weight (pass −1, fail +1). A fresh pattern failed during review is added as a new weak rhythm (+2).
- **Daily session review part** (2.17.3+): rhythms first, then notes for the rest of the time. When there are weak notes as well, the rhythm step takes at most 2 failed patterns and stops (after the round in progress) once 40 % of the part is used, so the notes, often slower ear prompts, get the larger share. Before, 3 patterns plus their fresh partners (≈ 6 rounds × 10 s) took about half of a 2-minute part.
- Free "Retry mistakes" button: the rhythm queue first, then `min(30, max(12, 4 × weakNoteCount))` note prompts. Stop ends both steps.

### 4.4a Hidden Melody (game)

A sight-reading game, chosen as **🎵 Melody** on the Practice tab. It is not part of the daily session.

- **Tunes:** `js/songs.js` holds public-domain melodies only (traditional, or composers long out of copyright).
  - Each tune has `{ id, title, by, level: easy|medium|hard, bpm, notes }`.
  - `notes` is a space-separated list of `Pitch[:beats]` tokens, e.g. `E4 D4:0.5 C4:2 F#5`; beats default to 1.
  - Shipped: Mary Had a Little Lamb, Ode to Joy, Twinkle Twinkle Little Star, Frère Jacques, Au clair de la lune, London Bridge, When the Saints, Jingle Bells (easy); Row Row Row Your Boat, Old MacDonald, Brahms' Lullaby (medium); Minuet in G (Petzold), Für Elise (hard).
- **Clef fit:** a Treble/Bass switch, defaulting to bass only when the sight-reading clef is bass. The tune is shifted by whole octaves, choosing from {−1, 0, +1} for treble and {−3, −2, −1} for bass, whichever needs the fewest ledger lines in total. Ties go to the smaller shift.
- **Tune list:**
  - Cards sorted by level. Each shows "Mystery tune #n" (or the real title and composer once completed on either clef), a level badge, the note count, and the best stars and score for the selected clef.
  - **🎲 Surprise me** picks a random tune not yet completed on this clef.
  - The status line shows "🎵 completed / total tunes".
- **Play screen:**
  - Masked title: letters and digits are replaced by `_` and revealed in a fixed pseudo-random order seeded by the tune id. It reaches 85% revealed at the last note, and 100% only at completion.
  - A green progress bar.
  - A sequence staff (no rhythm values) showing the last notes played (green), the current note (accent; red after a wrong key) and the next notes. Portrait (width < 600 px) shows 1 behind + current + 3 ahead; landscape shows 2 + 1 + 4.
  - The on-screen keyboard (when there's no piano) covers the tune's range, and is shown only while a tune is being played.
  - Status line: `♪ i / n · score pts`, ✓ first-try count, ✗ mistakes, and the combo shown as the streak.
- **Input:** the exact MIDI note is required (octave included).
  - **Correct:** move to the next note.
    - First try: combo +1, points `round(10 × multiplier + speed bonus)`, where multiplier = `min(3, 1 + 0.5 × floor(combo / 5))` and the speed bonus is +5 under 1.2 s or +2 under 2.5 s, measured from when the note became current. Weak weight −1.
    - After a mistake on this note: 2 points.
  - **Wrong key:** the combo resets to 0 and the note stays current (drawn red). **Every** wrong key records `{ kind: 'game', target, played }`. The note's weak weight (+2 on that clef) goes up only once per note. There is no game over.
  - **Time per note** (`game.timeLimit`, 0 = off; set in Settings → Hidden Melody, or with chips on the tune list: off / 2 / 3 / 5 / 8 s):
    - The timer bar counts down from when the note becomes current; a wrong key does not reset it.
    - When it runs out: record `{ target, played: null }` (shown as "timeout" in confusions), add weak +2 unless the note already had a wrong key, reset the combo, count a timeout, and draw the note red.
    - The correct key is highlighted with "⏱ Time's up — it was X". Input is ignored for 1 s, then the game moves to the next note. A timed-out note scores 0 and is not a first-try note.
- **Completion:**
  - Stars from first-try accuracy: ≥ 95% ★★★, ≥ 80% ★★☆, otherwise ★☆☆.
  - The title is revealed, with the composer, score, accuracy, best combo and "new best!".
  - After 0.7 s the whole melody plays in rhythm at the tune's bpm (on the piano when connected), with the staff window following the playing note. Input is ignored during playback.
  - Buttons: **▶ Listen again**, **Next tune** (the next uncompleted tune after this one), **All tunes**.
- **Saved data:**
  - `nt.games.v1['<id>:<clef>'] = { completed, plays, best, stars, bestCombo, last }`, included in backup export/import and cleared by Reset history.
  - **Unfinished tunes count too:** leaving a tune with Stop or All tunes after at least one note or mistake saves a run with `partial: true` (rounds = notes reached, no stars and no best score). It shows as "unfinished" in Recent runs and in the Stop summary.
  - Each completed tune is a run record `{ type: 'game', song, clef, rounds: notes, correct: firstTry, score, stars, avgMs, bestStreak: bestCombo, timeLimit, timeouts, mistakes, perClef }`.
  - Progress has a **Melody** skill filter. Recent runs show 🎵 and the stars and score. Stop shows the last tune's summary.

### 4.5 Weak-note weights

| Event | Weight change |
|---|---|
| Mistake (wrong key or timeout) | +2, capped at 10; misses counter +1 |
| Correct answer of a prompt containing the note | −1, floored at 0 |

Keys: `treble:C♯5`, `bass:E♭3`, `ear:F♯4`.

---

## 5. Daily session (timebox)

- Default parts: sight reading 6 min, ear 4 min, rhythm 3 min, retry mistakes 2 min (15 min total). Each is configurable from 0 to 15 min (review up to 10); 0 skips the part.
- **Before each part:** an intro card (icon, part name, minutes, "part i of n"), a 3-second countdown and a **Start now** button.
- **During a part:** the exercise runs endlessly. A part's clock only advances while an exercise is running; intros, pauses and backgrounding don't count.
- **When the part's time is up:** the prompt in progress finishes normally, then the session moves to the next part. A prompt is never cut off.
- **Review part:**
  1. If there are weak rhythms, retry up to 3 of them first, each paired with a fresh pattern.
  2. Then, if time remains (> 5 s) and weak notes exist, run the mixed note review until time is up, or until every weak note is fixed.
  3. If nothing is weak, show "🎉 No mistakes to review" and finish.
- **Pause:** the current exercise stops, its partial run is saved, and the part clock freezes. Resume starts a fresh exercise for the rest of the part. Leaving the tab or switching app **pauses automatically**.
- **Quit:** after confirmation, the session is saved as incomplete.
- **End:** a summary card (🏆 "Daily practice complete!", the streak, and a table of part / minutes / correct / accuracy).
- The daily record is saved after every part, so a crash keeps the progress.
- **Streak:** consecutive days with a completed session, ending today, or yesterday if today isn't done yet.

---

## 6. Piano connection

### 6.1 Bluetooth LE MIDI (primary)

- Uses `navigator.bluetooth.requestDevice({ filters: [{ services: ['03b80e5a-ede8-4b33-a751-6ce34ec4c700'] }] })`.
- Connect GATT, then subscribe to notifications on the characteristic `7772e5db-3868-4112-a1a9-f2669d106bf3`.
- **BLE-MIDI packet parser:**
  - Byte 0 is a header.
  - Each byte with bit 7 set is a timestamp byte. The byte after it is a status byte (bit 7 set) or running-status data.
  - Real-time bytes (≥ 0xF8) are skipped without changing the running status.
  - SysEx (0xF0 … 0xF7) and system-common data are skipped, even across packets.
  - Channel messages 0xC0 and 0xD0 have 1 data byte; the others have 2.
  - Example: `80 81 90 3C 64 40 5A 82 FE 83 80 3C 00` → `[90 3C 64] [90 40 5A] [80 3C 00]`.
- On `gattserverdisconnected`: update the status, then try to reconnect 5 times with back-off (1, 2, 3, 4 and 5 s).
- The piano must not be "paired" as an audio device for this. The Chrome chooser connects directly. On the HP704, Bluetooth is turned on in the Function menu.

### 6.2 Web MIDI (secondary)

- `navigator.requestMIDIAccess()` listens to every input, and `onstatechange` rebinds inputs.
- Covers USB-OTG cables and devices already connected through Android's MIDI service.
- If MIDI permission was granted before, it is initialised silently at startup.

### 6.3 Output: the piano plays the app's notes

When a piano is connected and `pianoSound` is on, **every sound** the app makes is sent to the piano as MIDI and is **not** played by the phone:

| Sound | On the piano (`rhythm.clickSound = piano`, default) | With `drums` (GM2 drum kit, channel 10) |
|---|---|---|
| Notes: ear-training prompts, reference C, answer replays, on-screen keys | the note itself, channel 1 | same |
| Metronome / count-in click, beat 1 (accent) | C7 (96), channel 1, 80 ms | note 34 (metronome bell) |
| Metronome / count-in click, other beats | G6 (91), channel 1, 80 ms | note 33 (metronome click) |
| Rhythm demo tick | C5 (72), channel 1, 150 ms | note 76 (hi wood block) |

Click velocity = `pianoVelocity × min(1.3, vol / 0.5) × (1.1 accent | 0.85 beat)`.

- Messages: note-on `0x90 note velocity` on channel 1, then note-off `0x80 note 0` after the note's length. The piano keeps its currently selected tone.
- Velocity = `pianoVelocity × min(1.3, vol / 0.32)`, clamped to 1–127.
- **BLE:** BLE-MIDI has no scheduling, so each message is sent with `setTimeout` when it is due.
  - Messages due at the same moment are batched into one packet (up to 4 messages): `[0x80 | ts[12:7]] then [0x80 | ts[6:0], status, data1, data2] …`, where ts = `performance.now()` mod 8192 ms.
  - Packets are written with `writeValueWithoutResponse`, falling back to `writeValue`, through a promise chain so GATT writes never overlap.
- **Web MIDI:** `output.send(msg, timestamp)` to every connected output, using the precise timestamp.
- **Stop:** stopping an exercise clears pending timers, calls `output.clear()` where supported, and sends note-offs for any note still sounding.
- **Echo guard:** some instruments echo received notes to their MIDI out. An incoming note-on is ignored when the app sent the same note between 30 ms before and 150 ms after it arrived, so the app's own notes are never taken as the user's answer.
- The ear-training response timer starts when the sent notes are due to have finished, exactly as with phone audio.
- **Rhythm latency per sound path:** sounds from the piano reach the ear later (Bluetooth out), and taps arrive later (Bluetooth in). The calibration is therefore stored per path: `rhythm.latencyPiano` while sounds go to the piano, `rhythm.latency` while they come from the phone. Calibration measures and saves the active path, and scoring subtracts the active path's value from every tap.

### 6.4 Events

- Only note-on with velocity > 0 is used. The event carries `{ midi, velocity, ts }`, where `ts` is on the `performance.now()` timeline.
- Notes are routed to the active exercise. With no exercise running, the key is highlighted and "You played X" is shown.

---

## 7. Coach

Tips are recomputed every time the Progress tab opens. The rules are evaluated in order; "last 7 days" means runs that started in the last 7×24 h.

| Rule | Condition | Tip / action |
|---|---|---|
| Welcome | no runs at all | Explain the daily practice (only tip) |
| Daily status | today not done | "Keep your N-day streak alive" |
| Daily status | today done | "🔥 Streak: N days" |
| Growth | per skill: ≥ 10 prompts this week and last week, and accuracy differs by ≥ 5 points | 📈/📉 "Sight reading: 88% this week vs 79% last week" |
| Sight: speed up | ≥ 30 prompts, accuracy ≥ 92%, avg time < 50% of limit, limit > 1.5 s | Action: limit → 75% of current (0.5 s steps, min 1 s) |
| Sight: more notes | accuracy ≥ 92% and limit ≤ 1.5 s | Action: notes per prompt +1 (up to 3) |
| Sight: slow down | accuracy < 70% | Action: limit +2 s |
| Clef balance | both clefs ≥ 15 prompts, accuracy gap ≥ 10 points | Action: practise the weaker clef |
| Add bass clef | treble only, ≥ 40 prompts, ≥ 85% | Action: use both clefs |
| Weak notes | any | Lists the top 4 |
| Ear: harder | ≥ 20 prompts, ≥ 90% | In order: add black keys → widen range by 1 octave → notes +1 (melody) |
| Ear: easier | < 60% and no reference | Action: turn on reference C |
| Rhythm timing | ≥ 8 patterns, mean error ≥ 35 ms | "You tend to play N ms late/early", with advice and a pointer to calibration |
| Rhythm: harder | pass rate ≥ 85% | Action: level +1, or tempo +10 at level 4 |
| Rhythm: easier | pass rate < 50% and tempo > 50 | Action: tempo −10 |
| Rhythm retries | weak patterns exist | "N pattern(s) queued for retry" |

Action buttons change the settings, save them, refresh the Settings form and disable themselves.

---

## 8. Settings (with defaults)

| Path | Default | Range / values |
|---|---|---|
| `daily.sight` / `daily.ear` / `daily.rhythm` / `daily.review` | 6 / 4 / 3 / 2 | 0–15 min (review 0–10) |
| `timeLimit` | 5 | 0–30 s, step 0.5 (0 = none) |
| `rounds` | 20 | 10, 20, 30, 50, 100, 0 (endless). Free runs only; rhythm free runs are 10 patterns unless endless |
| `clef` | treble | treble, bass, mixed |
| `treble.lo` / `treble.hi` | 4 / 5 | octaves 1–7, lo ≤ hi enforced |
| `bass.lo` / `bass.hi` | 2 / 3 | octaves 1–7 |
| `notesCount` | 1 | 1–6 |
| `multiMode` | chord | chord, sequence (disabled when notesCount = 1) |
| `accidentals` | false | |
| `strictOctave` | true | |
| `showNames` | false | names under the staff (sight reading) |
| `ear.timeLimit` | 10 | 0–30 s |
| `ear.lo` / `ear.hi` | 4 / 4 | octaves 1–7 |
| `ear.notesCount` | 1 | 1–5 |
| `ear.multiMode` | sequence | sequence (melody), chord |
| `ear.accidentals` | false | black keys |
| `ear.strictOctave` | true | |
| `ear.reference` | false | play C4 first |
| `rhythm.bpm` | 70 | 40–160, step 5 |
| `rhythm.level` | 1 | 1–4 |
| `rhythm.beats` | 4 | 4, 3 |
| `rhythm.measures` | 1 | 1, 2 |
| `rhythm.demo` | true | play the pattern first |
| `rhythm.metronome` | true | clicks while playing |
| `rhythm.cursor` | true | sliding bar that follows the beat on the notation (2.15.0+) |
| `rhythm.latency` | 0 | ms, set by calibration (sounds from the phone) |
| `rhythm.latencyPiano` | 0 | ms, set by calibration (sounds from the piano) |
| `rhythm.soundShift` | 0 | ms 0–400, how much earlier phone sounds play; slider or Calibrate (2.26.0) |
| `rhythm.clickSound` | piano | piano (high notes), drums (GM channel 10) |
| `game.timeLimit` | 0 | Hidden Melody seconds per note, 0–15 in 0.5 s steps (0 = off) |
| `retryMistakes` | true | |
| `focusMistakes` | true | |
| `keepAwake` | true | screen wake lock while the app is open |
| `alwaysKeyboard` | false | |
| `sound` | true | synth for on-screen keys |
| `pianoSound` | true | play the app's notes on the connected piano instead of the phone |
| `pianoVelocity` | 80 | 30–127 (piano volume) |

When loading, settings are merged with the defaults field by field (including nested objects), so new settings get their defaults.

---

## 9. Data model (localStorage + IndexedDB)

| Key | Content |
|---|---|
| `nt.settings.v1` | the settings object (section 8) |
| `nt.runs.v1` | array of run records |
| `nt.weak.v1` | `{ [key]: { w, clef: 'treble'\|'bass'\|'ear', note: { letter 0–6, octave, acc −1\|0\|1 }, misses } }` |
| `nt.weakRhythm.v1` | `[{ id, pattern, w, misses, last }]`, where `id` is a canonical string such as `4/1:4|r4|2.2|8` |
| `nt.daily.v1` | `[{ id, date 'YYYY-MM-DD', start, end, plannedMin, completed, parts: [{ type, ms, rounds, correct }] }]` |
| `nt.games.v1` | Hidden Melody results per tune and clef: `{ ['<id>:<clef>']: { completed, plays, best, stars, bestCombo, last } }` |

**Run record (notes exercises)**

```json
{ "id": 1765600000000, "type": "sight|ear|review", "start": 1765600000000, "end": 1765600300000,
  "rounds": 20, "correct": 17, "notesTotal": 20, "notesCorrect": 18, "avgMs": 1840, "bestStreak": 9,
  "perClef": { "treble": { "n": 12, "c": 11 }, "bass": { "n": 8, "c": 6 } },
  "mistakes": [{ "kind": "sight", "clef": "treble", "target": "G5", "targetMidi": 79, "played": "A5", "playedMidi": 81, "t": 1765600123000 }],
  "sessionId": 1765600000000, "settings": { "...": "snapshot of the relevant settings" } }
```

**Run record (rhythm)**

`{ type: 'rhythm'|'review', rhythm: true, rounds, correct (passes), avgScore, meanErr, meanAbsErr, avgMs: null, mistakes: [{ kind: 'rhythm', pattern, miss, extra, t }], … }`

Runs with 0 prompts are not saved. Records without `type` (from v1) are read as `sight`.

**Backup**

Export writes `{ app: 'note-trainer', version: 3, exported, settings, runs, weak, weakRhythms, daily, games, attempts, rhythmRounds }` as a downloaded JSON file; `attempts` and `rhythmRounds` are the full IndexedDB log (section 11b).
- Import accepts only `version: 3` (older backups are refused with a message). It overwrites what is present, replaces the whole log, then reloads.
- "Reset history" clears everything except settings, including the log, after a confirmation.

**Storage failures are never silent.** Every localStorage write and every IndexedDB write that fails shows a red banner under the header, e.g. "⚠️ Your answers could not be saved: storage is full. Export a backup and free some space." The banner names what couldn't be saved.

---

## 10. Audio

- One shared `AudioContext` (`latencyHint: 'interactive'`), created or resumed on the first user gesture.
- **Piano-ish note:** a triangle at the fundamental plus sines at 2×, 3× and 4× (gains 0.45, 0.2, 0.1). Envelope: 8 ms attack, decay to 35% at 350 ms, exponential release to the end (about 1–1.6 s).
- **Metronome click:** a 50 ms square blip, 1760 Hz accented and 1175 Hz normal.
- **Rhythm demo tick:** a sine sweeping 880 → 600 Hz over 120 ms.
- **Clock mapping between audio time and `performance.now()`:**
  - `perf = now + (t − ctx.currentTime + outputLatency) × 1000`
  - `audioTime = ctx.currentTime + (perf − now) / 1000 − outputLatency`
  - `outputLatency` falls back to `baseLatency`, then 0.
- Every scheduled node is tracked, so stopping an exercise silences pending clicks.
- `playNote` first offers the note to a **note sink** (set by the app). When the sink accepts it (piano connected and `pianoSound` on), the note goes to the piano as MIDI (section 6.3) and the synth stays silent. `stopAll()` also calls the sink's stop hook, which sends all notes off.

---

## 11. Non-functional requirements

- **Secure context:** Web Bluetooth and Web MIDI need HTTPS (or localhost).
- **PWA:**
  - Manifest: standalone display, theme `#1d2433`, icons 192/512 PNG (512 also maskable) plus SVG.
  - Service worker: network-first with cache fallback, pre-caching the app shell. It loads `js/version.js` with `importScripts` and names its cache `nt-<APP_VERSION>`, so each release gets a fresh cache and the old one is deleted on activate. Requests with a `check` query parameter bypass the service worker.
- **Screen stays on:** a Screen Wake Lock is requested while the app is visible (when `keepAwake` is on) and always during a run or session. It is requested again on `visibilitychange`, and on the first pointer-down if the request was refused at load.
- **Fonts:** Noto Music (Google Fonts) for the clef and rest glyphs. Everything else uses the system UI font.
- **Theming:** light and dark via `prefers-color-scheme`. The paper card always stays cream with dark ink.
- **Layout:** works from 360 px wide. In landscape on short screens, the staff and keyboard shrink.
- **Performance:** a prompt appears within 50 ms of the previous one finishing. Note-on → feedback stays under 1 frame plus the BLE latency.
- **Privacy:** no network requests except the static files and Google Fonts. No analytics.
- **Accessibility:** buttons have labels, SVGs have `aria-label`s, colour is never the only signal (text feedback accompanies it), and touch targets are ≥ 40 px.

---

## 11b. Practice log and "Export for AI analysis" (2.9.0+)

**Where it's stored.** IndexedDB database `note-trainer-log` (version 1), with two object stores. Both are auto-increment, with indexes `t` (wall-clock ms) and `runId`.
- `attempts`: one row per input or timeout.
- `rhythmRounds`: one record per scored round, with its taps.

At start-up the app requests persistent storage (`navigator.storage.persist()`). Settings → Data shows whether it was **granted**, plus usage and quota from `navigator.storage.estimate()`.

**A data version counter** is bumped on every saved run, every log write, restore and reset. The prepared export compares against it.

**Input source.** Every note event carries the input's own timestamp (`event.timeStamp`, on the performance.now() clock) and a source:
- `ble`: direct Web Bluetooth
- `web-midi`
- `onscreen-key`
- `tap-pad`

**Attempt rows** (sight, ear, review and Hidden Melody) are buffered per prompt and written when the prompt ends, with `promptOutcome`:
- `correct`, `wrong` or `timeout`
- `abandoned` when Stop interrupts a prompt; these prompts are not in `runs.rounds`
- Hidden Melody: `correct` = right first time; `wrong` = right after a wrong key.

Row types (`event`):
- `answer`: a key evaluated against a target note.
- `repeat`: a re-press of a note already played correctly in a chord or sequence (not evaluated).
- `early`: an ear-training key pressed before "Your turn" (stage recorded, never an answer).
- `timeout`: one row per unanswered note when the time limit runs out.

Every row has `promptId` ("runId-promptSeq"), `noteIndex`, `notesInPrompt` and `multiMode` (`single | sequence | chord`).

**Response time.** `responseMs` = input event time − prompt ready time.
- **Ready, sight reading and Hidden Melody:** the requestAnimationFrame timestamp of the first frame after the note is drawn.
- **Ready, ear training:** the scheduled end of the target audio (`audioToPerf`), reset by each replay.
- **2nd and later notes** of a multi-note prompt are also measured from the prompt start, so consecutive differences give the gap between notes.
- **Also stored:** `promptReadyMs` and `eventMs` (offsets from the run start), `keyIndex`, the time limit, `strictOctave`, the ear `referenceMidi` and `replayCount`, and `weakWeightBefore`.

**Rhythm rounds** record all times as ms from the round start on one clock:
- **Round settings:** pattern id and object, retry flag, bpm / beats / measures / level, demo, metronome, sliding bar (`slidingBar`), which latency applied (`latency` or `latencyPiano`) and its value, whether sounds were on the piano.
- **Timing windows and events:** `goodWindowMs` / `okWindowMs`, count-in start, play start, scoring time.
- **Results:** score, pass, good / ok / miss / extra, mean and mean-absolute error.
- **Expected onsets:** time, matched tap, grade and offset.
- **Taps:** `rawMs`, `correctedMs = rawMs − latencyMs`, source and an extra flag.
- **Ignored taps:** taps earlier than half a beat before the play start.

The scorer (`evaluate`) reports which tap matched each onset. Its scoring is unchanged.

**Every new run** additionally records:
- `logVersion: 1`, `playerName`, `appVersion`
- `platform`: platform, mobile, user agent, installed app, screen
- `timeZone`
- `audio`: output piano or phone, plus the browser's `outputLatency` / `baseLatency` / sample rate
- `durationMs`, `backgroundMs` (time with `document.visibilityState = hidden`), `activeMs = durationMs − backgroundMs`
- `gapsOver60s`: `[{fromMs, durationMs, atEnd?}]`, measured between inputs and up to the run's end
- `settingsInEffect`, which depends on the exercise:
  - **Sight reading:** clef setting, clefs actually used and their octave ranges, accidentals, notes per prompt, mode, time limit, octave rule, names, mistake options.
  - **Ear training:** its own settings.
  - **Review:** `{sight, ear, weakNotesAtStart}`, with null for a kind it did not ask.
  - **Rhythm:** tempo, level, metre, demo, metronome, sliding bar, click sound, the latency in use, and whether sounds came from the piano.
  - **Hidden Melody:** clef, time per note, song, level, octave shift.

  Review runs also store this object as `settings`, fixing the older bug where it held the sight-reading settings.

**Player name:** an optional field at the top of the Practice tab, saved in settings and on every run. It is locked while a run is active and then shown as "👤 name" in the status line.

**Export for AI analysis** (Settings → Data):
- **Range:** last 7 / 14 / **30** (default) / 90 / 365 days, or All.
- **Prepared in advance:** the file is built when Settings opens, when the range changes, and 400 ms after any data change while Settings is open. A stale or mismatched file is rebuilt on tap.
- **Before sharing,** the status shows the file name, size and counts.
- **Sharing:**
  - If `navigator.canShare({files})` and `navigator.share` exist, it calls `navigator.share({ files: [file], title })`.
  - `AbortError` (cancel) does nothing.
  - Any other error, or no share support, downloads the file and shows a toast saying where it went.
- **File:** `note-trainer-ai-YYYY-MM-DD.txt`, `text/plain`, JSON inside. Its keys:
  - `format`, `formatVersion`, `generatedAt`, `timeZone`, `appVersion`, `range`, `players`
  - `readme` (app, how to read, exercises, timing, scoring, weak-item selection, known limitations)
  - `dictionary` (every column: meaning and allowed values)
  - `changelog` (from `APP_CHANGELOG`)
  - `summary`
  - tables `runs`, `attempts`, `rhythmRounds`, `rhythmTaps`, `legacyMistakes`, each as `{columns, rows}` with one row per line.
- **Values:** missing ones are `null`. Wall-clock times are local ISO 8601 with the UTC offset; in-run times are ms offsets.
- **Pre-2.9 runs** have `hasLog = false`. Their stored mistakes go only to `legacyMistakes` (wrong answers only), never into `attempts`.
- **`summary`:**
  - runs by group
  - attempts by event and by prompt outcome
  - rhythm totals
  - `crossCheck` per logged group: `sight | ear | review | game | rhythm | review-rhythm`. For each, `promptsFromRuns` / `correctFromRuns` (the app's tallies) against `promptsFromRows` / `correctFromRows`, counted from the rows excluding abandoned prompts, plus `match`.

## 11c. Music recorder (2.10.0+)

A separate **🎙 Record** tab, between Practice and Settings in the tab bar. It records everything the piano sends, so a performance can be sent to an AI for feedback. **It is independent of practice data:** recordings live in their own IndexedDB database (`note-trainer-recordings`, store `recordings`). They are **not** in backups, are not affected by Reset history, and are deleted one by one in the tab.

**Input**
- `MidiHub` emits a `message` event for every channel message (`status < 0xF0`): note on/off with velocities, controllers (pedals), program, pressure and pitch bend. The event carries `{ data, ts, arrival, deviceMs, source, clock }`.
- **Bluetooth timing:** `parseBleMidi` keeps each message's 13-bit BLE-MIDI timestamp (`msg.bleTs`: header high 6 bits + timestamp-byte low 7 bits; the high part increments when the low part wraps inside a packet).
  - `BleClock` unwraps it into a continuous piano-clock ms count (`deviceMs`), choosing the 8192-ms wrap closest to the arrival time.
  - Exercises keep using the arrival time, so their timing is unchanged.
- **Final event times** are computed when recording stops (`finaliseEvents`):
  - The events are split into stretches of continuous piano clock (a new stretch starts when `arrival − deviceMs` jumps by more than 300 ms, e.g. after a reconnect).
  - Each stretch gets offset = min(`arrival − deviceMs`), and t = `deviceMs + offset − recordingStart`.
  - So **intervals are exactly the piano's**, with no Bluetooth delivery jitter.
  - Messages without a BLE timestamp (Web MIDI) use the arrival time.
  - `timing` is `piano-clock`, `arrival` or `mixed`.

**Recording flow**
- **Before recording:** optional "What are you playing?" (title) and "What should the feedback focus on?" fields.
- **● Record** is enabled only while a piano is connected, and is refused while an exercise or daily session runs.
- **While recording:** elapsed time, live note count, a pedal indicator, and a 12-second scrolling piano roll (pitch vertical, velocity as opacity). A red dot appears on the Record tab, and the screen is kept on. Recording continues if you switch tabs.
- **Autosave** every 10 s, with `status: 'recording'`. A recording still running when the app closed is finished from its autosave on the next open and marked `interrupted`. Background time is recorded.
- **■ Stop** saves the recording; one with no events is discarded with a message.

**Saved record:** `{ id, startedAt, endedAt, durationMs, status, interrupted?, title, focus, playerName, appVersion, deviceName, source, timing, backgroundMs, events: [[tMs, status, data1, data2?]] }`.

**Recordings list** (newest first), each with title, date, duration, note count and focus, and these actions:
- **▶ Play / ■ Stop:**
  - **Piano connected and app sounds on the piano:** the original bytes are sent at their times, so velocities and pedals are exact; Stop sends sustain-off and all-notes-off.
  - **Otherwise:** the phone synth plays each note to its sounding end, with volume from velocity.
- **🤖 Send to AI · size:** shares `note-trainer-recording-YYYY-MM-DD-HHMM.txt` (text/plain, JSON).
  - The file is prepared when the list renders, so the tap calls `navigator.share` without waiting.
  - The share and fallback behaviour is the same as section 11b.
- **⬇ MIDI file:** a Standard MIDI File (format 0, 480 PPQ, tempo 120 → 0.96 ticks per ms, track name = title).
- **🗑 Delete,** after confirmation.

**Notes from events** (`analyseEvents`):
- A note-on with velocity > 0 opens a note.
- A note-off, or a note-on with velocity 0, closes the oldest open note of that key and channel (release velocity only from `0x80`).
- Notes still open at Stop end at the recording end and are flagged `unclosed`.
- Sustain is CC64, down when the value is ≥ 64. `sustainAtStart` / `sustainAtRelease` are recorded. `soundingEndMs` extends a note released under the pedal to the pedal-up.

**Statistics** (`computeStats`, heuristics):
- Notes, onset groups (notes starting within 40 ms of each other), chords.
- Notes per second, pitch range.
- Velocity: mean, SD, min, max, p10, p90, by register (below middle C vs from middle C up).
- Inter-onset intervals between groups: median, p10, p90, CV. Also `tempoIfMedianIsOneBeat`, tempo drift (median interval in the first vs last third), and chord spread.
- Articulation: legato share and median overlap between consecutive single notes within an octave; median note duration.
- Sustain: presses, share of time down, median press. Soft pedal used.
- Silences over 2 s, and the 5 longest pauses.

**"Send to AI" file contents:**
- `format` and `formatVersion`
- `request`: asks the assistant to analyse the performance and include:
  - what was played
  - strengths
  - problems, each with an mm:ss time: timing and tempo, hesitations, likely wrong notes, dynamics and hand balance, articulation, pedalling, chord synchronisation
  - **suggestions how to improve play**, as concrete practice steps ordered by impact
  - the player's focus first
  - and to say when something is uncertain.
- `player` (name, title, focus)
- `recording` (time, time zone, duration, device, source, timing, background time, interrupted, app version)
- `readme` (what it is, the tables, MIDI basics, timing, statistics, limitations)
- `dictionary`
- `stats`
- tables `notes`, `controls` and `events`, each as `{columns, rows}`, one row per line.

## 11d. Songs (2.12.0+, phase 3 of 5)

A **🎼 Songs** tab (between Record and Settings) for learning whole pieces. It is separate from the drills, the daily practice and the Coach.

**Song files:** `note-trainer-song` format v1, documented in `songs/README.md` and produced by `js/song-format.js`.
- Each file is self-contained: the notation (measures, notes with spelling, staff/hand, voice, ties, chords, rests) and the reference performance from the MIDI (piano notes per hand with velocities, sustain pedal, band accompaniment notes and controller/program events).
- It also embeds the original MusicXML (`musicxml`, for drawing) and the original MIDI (`midiBase64`), plus a score-vs-MIDI cross-check (`check`).
- `tools/convert-song.mjs` converts from the command line, accepting `.musicxml`, `.xml` and `.mxl`, with an optional `.mid`.
- **Copyrighted arrangements stay out of this public repository** (`songs/private/` is git-ignored); they live in the private `note-trainer-songs` repository.

**Storage:** IndexedDB `note-trainer-log` v2, store `songs` (keyPath `id`). Songs are included in backups (`songs` in backup v3), restored with them, and **not** cleared by Reset history.

**Import** (`js/song-import.js`):
- **Song `.json`:** validated as format, version 1, with notes, measures and the embedded score.
- **Score with optional `.mid`:** `.musicxml`, `.xml` or `.mxl` (unzipped with `DecompressionStream('deflate-raw')`), converted on the phone.
- **A `.mid` alone** is refused with "A MIDI file alone has no notation…".
- **Re-importing** a song with the same id replaces it ("Updated"). The toast shows "title · N measures · matched/total notes match the MIDI".

**Song list:** alphabetical, showing title, composer, key, metre, tempo and measure count. Tap a song to open it.

**Song page** (layout 2.13.1+): a full-height layout (`body.songopen`, while the Songs tab shows a song). The page itself never scrolls (`overflow: hidden`, `100dvh`); the setup card sits on top, the score fills the middle and scrolls inside its own area, and the on-screen piano (if shown) is at the bottom. On a landscape phone (height ≤ 500 px) the app header and tabs are hidden and the setup card is one row: ‹, title, measure picker, ⚙, ▶ Listen.
- **Header:** ‹ (back to the list), title, the selected range and metadata, **⚙** (shows or hides the options: hands, tempo, band, cross-check, source, ⬇ Song file, 🗑 Delete; remembered per device in `nt.songopts`, folded by default), **▶ Listen**.
- **Measure picker:** one horizontally scrolling row of measure buttons, scrolled to the selection.
  - The first tap sets the start ("From measure N: tap the last measure"); the second sets the end, swapping the two if needed, and redraws the score.
- **Hands:** right / left / both.
- **Tempo:** 40–120 % of the song tempo, shown with the resulting ♩ value.
- **Band accompaniment:** a checkbox, shown only when the MIDI has band channels; the instruments are named.
- **▶ Listen / ■ Stop.**
- **Remembered per song** (localStorage `nt.songui.<id>`): selection, hands, tempo and band.
- **Score:** OpenSheetMusicDisplay 2.3.1 (BSD-3, `vendor/`), loaded only when the Songs tab is first used, and cached offline. It draws only the selected measures (`drawFromMeasureNumber` / `drawUpToMeasureNumber`), on the paper card, with no title or part names.
  - Narrower than 600 px: 2 measures per line, zoom `clamp(width/480, 0.6, 0.85)`.
  - Wider: 4 per line, zoom `clamp(width/820, 0.9, 1.35)`.
  - It redraws when the width or the height of the score area changes by 20 px or more, also while playing (rotation); then the cursor and highlight start again from the current position.
  - If one line of music (all staves) is taller than the score area, the zoom shrinks so it fits (minimum 0.4).
- **Under ⚙:** the cross-check summary, the source and copyright text, **⬇ Song file** (the clean single-file JSON) and **🗑 Delete song** (with confirmation; practice history is kept).

**Listen:**
- **Notes:** the reference piano notes of the selected measures for the chosen hands (or the score's struck notes, if there is no MIDI), at the chosen tempo, starting 0.4 s after the tap.
- **On the piano** (connected, and app sounds on the piano):
  - Notes are sent on channel 1 with their reference velocities and lengths, and the reference sustain spans as CC64.
  - With the band on: first the band channels' controller and program state at the selection start, then their events and notes inside the selection, on their own channels.
- **Otherwise:** the phone synth plays the piano notes. The band needs the piano, and a toast says so.
- **While playing** (2.13.0+):
  - **Play layout** (`body.songplay`): the header, tabs, setup card and info card are hidden; a bar shows the range, ♩ and **■ Stop**. The score fills the rest of the screen above the on-screen piano (if shown).
  - The score is redrawn for the layout; if one line of music (all staves) is taller than the score area, the zoom shrinks so it fits (minimum 0.4). Width changes are ignored while playing; leaving the layout redraws the normal size.
  - A frame loop follows the music: the current measure is outlined on the picker and highlighted on the score (a yellow box from the `.vf-stave` boxes of `g#osmd-m{index}-{staff}`), and the score scrolls so that line is visible.
  - The OSMD cursor marks the current note: its steps (timestamps × 4 = quarters) are listed once at the start, then it steps forward as the music reaches each one.
  - The sounding notes light up on the on-screen piano, which scrolls to keep them in view.
- **Stop:** clears the timers and sends sustain-off and all-notes-off, including on the band channels.

**🎹 Step practice** (2.14.0+, phase 3):
- **Steps:** the struck score notes (`sounding`; tie continuations excluded) of the selected measures and chosen hands (staff 1 = right, 2 = left), grouped by onset (1/192 quarter). Each step is the set of pitches starting together.
- **Layout:** the play layout (`body.songplay songstep`); the bar shows "step / total · ✗ wrong" and ■ Stop. The score is drawn to fit as for Listen.
- **Position:** the OSMD cursor moves to the step's onset (steps where only the other hand plays are skipped), the measure is highlighted on the score and outlined on the picker, and the on-screen piano scrolls to the step's keys without marking them.
- **Input:** piano notes (MIDI/Bluetooth note-on) and on-screen key taps. Each required pitch turns green once played; repeats are ignored; when all pitches of the step are played, the next step starts. Order within a chord does not matter.
- **Wrong note:** a pitch not in the step counts as wrong (for the step's measure), flashes red on the key and the paper, and the remaining keys of the step light up (hint) until the step is done. A note of the step just completed, within 300 ms, is ignored (rolled chord).
- **Red notes** (2.22.0+): when a wrong note is played, the notes of that step (the chosen hands' pitches at its onset) are coloured red on the score (class `wrong-note` on OSMD's `g.vf-stavenote`, found through `GraphicSheet.MeasureList`: staff entry timestamp × 4 = onset in quarters, `halfTone + 12` = MIDI). One mark per step. The marks are kept for the round and put back after every redraw (rotation, end of the run); they are cleared when a round starts (start, ↻ Again, ↻ restart, the next 🔁 loop round), when the selection changes and when another song is opened.
- **Hesitation:** a step that takes longer than 3 s from when it was shown counts as slow, for its measure.
- **Play bar** (2.18.0+): the range, the progress, and icon buttons **↻** restart, **🔁** loop (toggle, `aria-pressed`), **■** stop.
- **Hands** (2.20.0+): Left / Right / Both is shown on the song page (under the measures; in the top row on a landscape phone) and applies to Listen and Step.
- **The app plays the other hand** (2.21.0+, ⚙ option, per song; only with Left or Right): the other hand's reference notes (or score notes without a MIDI) are played by the app. **Listen:** only the other hand is played, in time, so the player plays the chosen hand along. **Step:** at the start the other hand's notes before the player's first note are played (after the count-in, if on); each completed step plays the other hand's notes from that step's onset up to the next step's onset (the last step: up to the end of the selection), spaced at the current tempo, starting at once. Notes go through `midi.sendNote`, so the piano echoing them back is ignored (echo guard); on the phone they use the synth. Stop silences them. Wrong notes play nothing.
- **⏸ Pause in Listen** (2.20.0+): stops the sound (notes off, pedal off) and remembers the position in quarters; the score, cursor and highlight stay, the bar shows "⏸ ♩ bpm". **▶** schedules the rest of the passage from that position (notes starting at or after it; pedal and band state as at that point). Restart, loop and Stop clear the pause.
- **Count-in** (2.20.0+, ⚙ option, per song): one measure of metronome clicks (the first selected measure's metre; accent on beat 1; on the piano when app sounds go there) before Listen and Step start, also before each loop round and on Restart, not on resume. The bar shows "count ●○". In Step, notes played during the count-in are ignored and the clocks start after it.
- **Follow the piano's tempo** (2.20.0+, ⚙ option, per song, experimental): uses the Roland Piano App SysEx protocol (`js/roland.js`, documented for the FP-30). RQ1 for the metronome tempo (`01 00 01 08`, 2 bytes, bpm = b0·128 + b1) is sent to model IDs `00 00 00 xx` for a list of candidates (FP-30 = 28; the HP704's is not documented); the ID that answers is kept. Then the app sends DT1 `01 00 03 00 = 00 01` (report changes) and `01 00 03 06 = 01` (app connected), and asks for the tempo every 1.5 s while following. The song tempo is then the piano's tempo (the tempo slider shows it and is locked); a change while Listen plays continues from the current position at the new tempo. Shown status: looking for the piano / piano ♩ N / the piano did not answer / needs the piano connected over Bluetooth. SysEx is sent and parsed over Bluetooth MIDI (SysEx spanning several BLE packets is reassembled); over Web MIDI only if SysEx access was granted (it is not requested).
- **⏸ Pause** (2.19.0+, Step, first of the play-bar buttons): the score, cursor and highlight stay; every note played (piano or on-screen keys) is ignored, so nothing counts as wrong or right; the step's hesitation clock and the run time stop (on resume both are shifted by the paused time). The button becomes **▶** (resume), the score gets an amber frame (`body.songpaused`) and the bar shows "⏸ step/total · ✗wrong". Restart, a new loop round and Stop end the pause. Play-bar text is compact: "m. 9–12" and "2/30 · ✗0".
- **🔁 Loop** (2.18.0+, remembered per song in `nt.songui.<id>`): Listen starts the passage again 0.6 s after its end, until stopped. Step practice saves each completed round, shows a toast ("Round N: ✓ clean!" or "Round N: ✗ w wrong · s hesitations") and starts the next round inside the play layout 0.9 s later; the bar shows "🔁N · step / total · ✗ wrong" from round 2. ■ Stop then shows the result card of the last completed round (the round in progress is not saved).
- Restart and loop rounds stay in the play layout (the score is not redrawn).
- **↻ Restart** (2.17.4+, next to ■ Stop in the play bar): starts the same passage again from the first note with a clean count; the interrupted run is not saved. During Listen it plays the passage from the start.
- **Stop** leaves without saving. **Rotation** redraws and the cursor/highlight are put back on the current step.
- **Result** (after the last step): a card on the song page with measures, hands, number of steps, time, wrong notes, hesitations, the comparison with the previous run of the same passage and hands, the run count, and "Work on:" the measures with mistakes (wrong × 2 + slow, top 6). Those measures get a red underline on the picker. **↻ Again** repeats; ✕ closes.
- **Storage:** localStorage `nt.songprog.v1`: `{ [songId]: [{ t, mode: 'step', from, to, hands, steps, wrong, slow, ms, measures: { [number]: { wrong, slow } } }] }`, at most 500 runs per song. Included in backups (`songProgress`), cleared by Reset history.

**On-screen piano** (2.13.0+): shown at the bottom of the song page when no piano is connected, or when "Always show on-screen keyboard" is on. It spans whole octaves around the notes of the selected measures and hands, is rebuilt when they change, and hides when a piano connects. Tapping a key plays it (on the piano if app sounds go there, otherwise on the phone).

## 11f. Retry this run's mistakes (2.17.0+)

- **Offer:** when a free run (sight, ear, review, rhythm; started from Practice, not the daily session) ends or is stopped with mistakes, the result shows **🔁 Retry this note / these N notes** (or rhythm/rhythms) below the score.
- **Notes:** the distinct notes missed in that run (clef + spelling) are retried in a review run (`review-notes` with `only`). As in the general review, they are mixed with ordinary notes from the normal range, the first prompt is always an ordinary note, never the same missed note twice in a row and at least one every 4 prompts. Each missed note must be answered right twice (missing it again adds one more); the run ends when all are cleared or after min(60, 4 + 8 × notes) prompts (with at least one missed note every 4 prompts, that is always enough to clear them). Answers still update the saved mistakes as usual.
- **Rhythm:** the run's failed patterns are retried in a rhythm review (`patterns`), each paired with a fresh pattern.
- The list of notes/patterns to retry is attached to the finished record in memory only (`retryItems` / `retryPatterns`); it is not stored with the run.
- The general **Retry mistakes** button is unchanged (all saved weak notes and rhythms).

## 11e. Settings editing (2.16.0+)

- **Apply / Discard:** a change in the Settings form takes effect in the app at once (preview), but is saved only after **Apply**. Before the first change of an editing round the settings are copied; while they differ from that copy, a sticky bar at the bottom of Settings says "Changes not applied yet" with **Discard** and **Apply**. Changing a value back hides the bar.
- **Leaving Settings** (any tab, or anything that calls `showView`) with unapplied changes opens a dialog: **Apply** (save, then go), **Discard** (restore the copy, then go), **Keep editing** (stay; also a tap outside the dialog). Starting the latency calibration from Settings applies pending changes first. Other Settings buttons (latency reset, coach tips, player name) save as before.
- **Sliders on touch screens:** `input[type=range]` has `touch-action: pan-y`, so a vertical finger move scrolls the page. A touch that did not move sideways at least 12 px puts the value back (no tap-to-jump), so only a deliberate sideways drag changes a slider.
- **Daily practice card:** "total min · 🎼 6 · 🎧 4 · 🥁 3 · 🔁 2", with parts set to 0 listed as "off".

## 11g. Page layout (2.17.2+)

- The page itself never scrolls (`html, body { overflow: hidden; overscroll-behavior: none }`); only `<main>` scrolls (`overscroll-behavior: contain`), so the header and the tab bar stay in place.
- Focus mode (2.17.3+): the feedback line under the music has a fixed height (46 px), so the notation keeps its size when the line switches between text, count-in dots and "Play!". Launching an exercise clears the action buttons (no leftover "Retry this…" from the previous result).
- The visually hidden radio inputs of segmented controls (`.seg`) are positioned inside their label (`.seg label { position: relative }`). Before, they were positioned relative to the page, below the screen in long views such as Settings, which made the whole page scrollable.

## 11a. Versioning, changelog and update notice

- **Single source of truth:** `js/version.js` is a classic script (not a module) that sets `self.APP_VERSION` (semver, e.g. `2.3.0`) and `self.APP_CHANGELOG` (`[{ version, date, items: [string] }]`, newest first). `index.html` loads it before the app module, and the service worker loads it with `importScripts`. `CHANGELOG.md` mirrors it for readers of the repository.
- **Release:** bump `APP_VERSION`, add a changelog entry (in `js/version.js` and `CHANGELOG.md`), then push to `main` and `gh-pages`.
- **Display:**
  - A small `vX.Y.Z` badge next to the app title; tapping it opens Settings → About.
  - About shows the running version, the update status ("✓ up to date", "vX is available", or "could not reach the server (offline?)"), a **Check for updates** button, and the changelog. The running entry is tagged "running", and entries the server has but the phone doesn't are listed at the top.
- **Loading a release** (2.14.1+): GitHub Pages serves files with `Cache-Control: max-age=600`. So that a reload never mixes HTTP-cached old files with new ones:
  - The service worker is registered with `updateViaCache: 'none'` (sw.js and its imported version.js are checked without the HTTP cache).
  - It installs the shell with `cache: 'reload'`.
  - It fetches same-origin files with `cache: 'no-cache'` (revalidated with ETag, 304 when unchanged), falling back to its cache offline.
  - The banner's **Reload** first calls `registration.update()` and, if a new worker is installing, waits for `controllerchange` (at most 6 s), then reloads.
  - If the app has not started 4 s after `load` (no `window.noteTrainer`), an inline script in index.html shows "The app did not load completely" with a **Reload** that updates the service worker first.
- **Update detection:**
  - Fetch `js/version.js?check=<timestamp>` with `cache: 'no-store'`. The query string bypasses the service worker, the browser cache and the CDN.
  - Evaluate the file with a private `self` object, then compare the versions numerically by part.
  - Checks run at start, when the app returns to the foreground (at most once per 30 s), when the device comes back online, and every 10 minutes. Each check also calls `registration.update()`.
- **Notice when a newer version is deployed:** a yellow banner under the header, "🔄 vX is available (running vY)", with the first changelog item of the new version, a **Reload** button and ✕.
  - Reload asks for confirmation if an exercise or daily session is running; a running session is ended as incomplete first.
  - Dismissing hides the banner until an even newer version appears.
- **After an update:** if `localStorage['nt.lastSeenVersion']` is older than the running version, show "✨ Updated to vX (from vY)" with a **What's new** button that opens About. The running version is then stored as last seen.

## 12. Acceptance criteria

1. With no piano, the on-screen keyboard is shown and every exercise can be completed with it (rhythm with the TAP pad).
2. Connecting the HP704 through the Bluetooth button turns the status pill green with the device name, hides the on-screen keyboard, and piano keys answer prompts.
3. Sight reading draws notes at the correct staff positions with ledger lines for both clefs. Examples: G1 sits below 3 ledger lines in bass; C6 sits on 2 ledger lines above treble; middle C has 1 ledger line in both clefs.
4. A wrong key shows the played note faded red, reveals the answer, records the mistake, and brings the note back 3 prompts later.
5. Ear training plays the note, waits for playback before starting the timer, accepts the same pitch, and reveals the note on a staff. Keys pressed before "Your turn" are ignored, and after a mistake the correct note and the next prompt are separated by a clear pause.
6. Rhythm: playing exactly on the expected onsets at 100 BPM scores 100% "right on the beat". Missing the first note gives "1 missed".
7. The daily session runs all enabled parts in order and never cuts a prompt off. Backgrounding the app pauses it. The review part retries failed rhythms and then weak notes. Completing it marks today ✓ in the calendar and increases the streak.
8. The Progress tab shows daily, weekly and monthly accuracy per skill, the weakest notes, the confusions, recent runs and coach tips. Tapping a coach action changes the setting.
9. The app works offline after the first load, and export → import restores all data.
10. The screen does not turn off during practice (Wake Lock), on Chrome for Android.
11. With the piano connected, every app sound (notes, metronome, count-in, rhythm demo) comes from the piano and not from the phone, and none of it is mistaken for the user playing.
12. The header shows the running version. Within 10 minutes of a new deployment (or on reopening the app), a phone running an older version shows the update banner, and Reload brings up the new version and its "Updated" message.
13. In landscape and portrait, during an exercise without a piano, the whole on-screen keyboard height is visible without scrolling the page, and only the status line, music and keyboard are shown.
14. Hidden Melody: playing every note of a tune correctly completes it with ★★★, reveals its title in the tune list, plays the melody back, and saves a `game` run. A wrong key resets the combo without ending the game.
15. Every wrong key and every timeout in any notes exercise (sight, ear, review, Hidden Melody) appears in the run's mistakes and in Common confusions; rhythm failures appear in rhythm accuracy and the rhythm retry queue.
16. Every answer, early key and timeout from 2.9.0 on is in the answer log with a correct `responseMs`. Rhythm rounds store expected and tapped times on one clock. In the AI export, `summary.crossCheck` matches the rows for every group; it also survives backup → reset → restore with identical row counts.
17. "Export for AI analysis" opens the share sheet with one text/plain file. Cancelling does nothing, and a failure or missing share support downloads the file with a message. A storage failure always shows a banner.
18. Music recorder: with a Bluetooth piano, recorded intervals equal the piano's own timestamps (jitter removed, 8192-ms wrap handled). The notes, pedal, statistics and AI file are correct, and the AI file asks for suggestions how to improve. Send to AI shares one text file (download fallback), and the MIDI file is valid. Playback reproduces the original bytes on the piano. An interrupted recording is recovered from its autosave. Recordings are not in backups and survive Reset history.
19. Songs: a one-file song .json imports and is listed. A MusicXML + MIDI pair is converted on the phone. The score draws only the selected measures. Listen for one hand sends exactly that hand's reference notes for the selection, and the band uses its own channels and programs. Songs survive Reset history and come back with a restore.

---

## 13. Code layout (reference implementation)

| File | Role |
|---|---|
| `index.html` | UI shell: three views, header, tab bar |
| `css/style.css` | all styles: tokens, light/dark, components |
| `js/app.js` | controller: navigation, connection, settings form binding, free runs, daily session wiring, Progress rendering, wake lock |
| `js/music.js` | note model: `{ letter, octave, acc, midi }`, names, pools, staff steps |
| `js/staff.js` | SVG staff rendering (clefs, ledger lines, accidentals, chord seconds offset, states, ghost notes) |
| `js/notes-ex.js` | `NotesExercise` (sight / ear / review) and the weak-note store |
| `js/rhythm.js` | rhythm pattern generator, notation renderer, timing evaluator |
| `js/rhythm-ex.js` | `RhythmExercise`, `LatencyCalibration`, weak-rhythm store |
| `js/session.js` | `DailySession` timebox orchestrator |
| `js/songs.js` | Hidden Melody tune library and parser |
| `js/game-ex.js` | `MelodyGame` (Hidden Melody): tune list, clef fit, masked title, scoring, playback |
| `js/coach.js` | tip rules |
| `js/stats.js` | aggregation by day/week/month, streaks, calendar heat map, SVG charts |
| `js/midi.js` | `MidiHub`: Web MIDI and Web Bluetooth BLE-MIDI, packet parser |
| `js/audio.js` | synth, clicks, audio/performance clock mapping |
| `js/keyboard.js` | on-screen keyboard |
| `js/store.js` | localStorage persistence, defaults, backup |
| `js/version.js` | `APP_VERSION` and `APP_CHANGELOG` (classic script, shared with the service worker) |
| `js/log.js` | IndexedDB answer log and rhythm rounds, data version, storage errors, persistent storage |
| `js/runlog.js` | per-run context (player, version, platform, audio, active/background time, gaps) and per-prompt attempt buffering |
| `js/recordings.js` | recordings database, raw capture → timed events, notes/pedal analysis, statistics, Send-to-AI file, MIDI file |
| `js/song-format.js` | song format: MusicXML and MIDI parsers, alignment, cross-check, single-file serialization |
| `js/song-import.js` | importing songs on the phone (.json, .musicxml/.xml/.mxl + .mid) |
| `js/songs-ui.js` | Songs tab: list, song page, measure picker, score (OSMD), Listen with optional band |
| `vendor/opensheetmusicdisplay-2.3.1.min.js` | score renderer (BSD-3, licence in `vendor/`) |
| `tools/convert-song.mjs` | command-line converter |
| `js/recorder-ui.js` | Record tab: capture, live piano roll, autosave/recovery, list, playback, share |
| `js/ai-export.js` | readme, dictionary, tables, summary and serialization of the AI export |
| `js/updates.js` | version comparison, deployed-version check, "just updated" detection, changelog HTML |
| `CHANGELOG.md` | human-readable changelog (mirror of `js/version.js`) |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA |

**Exercise interface**, shared by all exercises so the daily session can drive any of them:

```
constructor(env = { S, ui, onEnd(record) }, opts = { rounds, sessionId, … })
start()                      // begin prompting
handleNote(midi, ts)         // input
stopAfterCurrent()           // timebox: finish after the prompt in progress
stop()                       // finish now (the prompt in progress is discarded), save, call onEnd
keyboardRange() -> [lo, hi] | null
type                         // 'sight' | 'ear' | 'review' | 'rhythm' | 'calibration'
```

**UI facade** given to exercises: `staff(html)`, `feedback(html)`, `actions(html, handlers)`, `score({ label, ok, bad, streak })`, `timer(fraction|null, low)`, `flash(ok)`, `kb` (keyboard marks), `mistakesChanged()`.

---

## 14. Future ideas (out of scope for v2)

- Interval and chord-quality recognition (ear), and key-signature reading.
- Grand-staff prompts using both hands.
- Holding note durations in rhythm (needs note-off timing).
- Adaptive difficulty that changes settings automatically instead of suggesting.
- Optional sync between devices (for example a GitHub Gist or WebDAV backup).
- Spoken count-in, and haptics on mistakes.
