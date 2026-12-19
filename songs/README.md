# Songs

Song files in the `note-trainer-song` format (version 1), made from a MusicXML score and, optionally, a MIDI
reference performance:

```sh
node tools/convert-song.mjs score.musicxml|score.mxl [reference.mid] [--id my-song] [--out songs/]
```

**Only commit songs you may publish** (public-domain editions or your own arrangements). This repository is
public. Files under `songs/private/` are ignored by git.

## Format

All times are in quarter notes ("Q") from the start of measure 1. Tables are `{"columns": [...], "rows": [[...]]}`,
one row per line.

| Key | Content |
|---|---|
| `format`, `formatVersion` | `"note-trainer-song"`, `1` |
| `id`, `title`, `composer`, `arranger`, `rights` | from the MusicXML |
| `source` | file names, the MusicXML encoding note, the MIDI copyright text |
| `key`, `time`, `tempo`, `lengthQ` | first key signature (`fifths`, `mode`), metre, tempo (♩ per minute), total length |
| `staves` | staff 1 = right hand, staff 2 = left hand |
| `measures` | `index, number, startQ, lengthQ, beats, beatType, fifths` |
| `notes` | `id, measure, startQ, beatQ` (position in the measure), `durQ` (written), `soundingDurQ` (whole tied chain, on the struck note), `midi, step, alter, octave` (spelling as written), `staff, voice, chord, tie` (`start/stop/both`), `sounding` (false for tie continuations, which are not struck), `type, dots, accidental, clef, ref` (index into `reference.notes`) |
| `rests` | `measure, startQ, durQ, staff, voice` |
| `reference` | from the MIDI: `ppq`, `offsetQ` (MIDI quarter − score quarter), `tempoBpm`, `hands` (channel per hand), `notes` (`startQ, durQ, midi, velocity, channel, hand, scoreNote`), `pedal` (sustain spans), `accompaniment` (other channels: names, notes, and all controller/program events for faithful playback) |
| `check` | conversion cross-check: notes matched between score and MIDI, unmatched notes on either side, reference timing vs the written beats |
| `musicxml` | the original MusicXML, embedded for drawing the score |
| `midiBase64` | the original MIDI file, base64-encoded, so the one JSON file is all the app needs |

The converter finds the MIDI offset from the most common same-pitch time difference, picks the piano channels as
those whose notes match the score, assigns each channel to the staff (hand) it matches most, and matches each struck
score note to the nearest same-pitch reference note within 0.2 Q.
