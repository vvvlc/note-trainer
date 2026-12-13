// Melodies for the Hidden Melody game. Public-domain tunes only (traditional or composers who died long ago).
// Notation: space-separated "Note[:beats]"; beats default to 1 (quarter note). Example: "E4 D4:0.5 C4:2".
// Accidentals: F#5, Eb4. Pitches are written in treble range; the game shifts them by octaves to fit the clef.

export const SONGS = [
  { id: 'mary', title: 'Mary Had a Little Lamb', by: 'Traditional', level: 'easy', bpm: 110,
    notes: 'E4 D4 C4 D4 E4 E4 E4:2 D4 D4 D4:2 E4 G4 G4:2 E4 D4 C4 D4 E4 E4 E4 E4 D4 D4 E4 D4 C4:4' },
  { id: 'ode', title: 'Ode to Joy', by: 'Ludwig van Beethoven', level: 'easy', bpm: 110,
    notes: 'E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4:1.5 D4:0.5 D4:2 E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4:1.5 C4:0.5 C4:2' },
  { id: 'twinkle', title: 'Twinkle Twinkle Little Star', by: 'Traditional', level: 'easy', bpm: 100,
    notes: 'C4 C4 G4 G4 A4 A4 G4:2 F4 F4 E4 E4 D4 D4 C4:2 G4 G4 F4 F4 E4 E4 D4:2 G4 G4 F4 F4 E4 E4 D4:2 C4 C4 G4 G4 A4 A4 G4:2 F4 F4 E4 E4 D4 D4 C4:2' },
  { id: 'jacques', title: 'Frère Jacques', by: 'Traditional', level: 'easy', bpm: 110,
    notes: 'C4 D4 E4 C4 C4 D4 E4 C4 E4 F4 G4:2 E4 F4 G4:2 G4:0.5 A4:0.5 G4:0.5 F4:0.5 E4 C4 G4:0.5 A4:0.5 G4:0.5 F4:0.5 E4 C4 C4 G3 C4:2 C4 G3 C4:2' },
  { id: 'lune', title: 'Au clair de la lune', by: 'Traditional', level: 'easy', bpm: 100,
    notes: 'C4 C4 C4 D4 E4:2 D4:2 C4 E4 D4 D4 C4:4 C4 C4 C4 D4 E4:2 D4:2 C4 E4 D4 D4 C4:4 D4 D4 D4 D4 A3:2 A3:2 D4 C4 B3 A3 G3:4 C4 C4 C4 D4 E4:2 D4:2 C4 E4 D4 D4 C4:4' },
  { id: 'london', title: 'London Bridge Is Falling Down', by: 'Traditional', level: 'easy', bpm: 110,
    notes: 'G4:1.5 A4:0.5 G4 F4 E4 F4 G4:2 D4 E4 F4:2 E4 F4 G4:2 G4:1.5 A4:0.5 G4 F4 E4 F4 G4:2 D4:2 G4 E4 C4:2' },
  { id: 'saints', title: 'When the Saints Go Marching In', by: 'Traditional', level: 'easy', bpm: 120,
    notes: 'C4 E4 F4 G4:4 C4 E4 F4 G4:4 C4 E4 F4 G4:2 E4:2 C4:2 E4:2 D4:4 E4 E4 D4 C4:3 C4 E4 G4:2 G4 F4:3 E4 F4 G4:2 E4:2 C4:2 D4:2 C4:4' },
  { id: 'jingle', title: 'Jingle Bells', by: 'James Lord Pierpont', level: 'easy', bpm: 130,
    notes: 'E4 E4 E4:2 E4 E4 E4:2 E4 G4 C4:1.5 D4:0.5 E4:4 F4 F4 F4:1.5 F4:0.5 F4 E4 E4 E4:0.5 E4:0.5 E4 D4 D4 E4 D4:2 G4:2 E4 E4 E4:2 E4 E4 E4:2 E4 G4 C4:1.5 D4:0.5 E4:4 F4 F4 F4:1.5 F4:0.5 F4 E4 E4 E4:0.5 E4:0.5 G4 G4 F4 D4 C4:4' },
  { id: 'row', title: 'Row, Row, Row Your Boat', by: 'Traditional', level: 'medium', bpm: 100,
    notes: 'C4:1.5 C4:1.5 C4 D4:0.5 E4:1.5 E4 D4:0.5 E4 F4:0.5 G4:3 C5:0.5 C5:0.5 C5:0.5 G4:0.5 G4:0.5 G4:0.5 E4:0.5 E4:0.5 E4:0.5 C4:0.5 C4:0.5 C4:0.5 G4 F4:0.5 E4 D4:0.5 C4:3' },
  { id: 'macdonald', title: 'Old MacDonald Had a Farm', by: 'Traditional', level: 'medium', bpm: 120,
    notes: 'G4 G4 G4 D4 E4 E4 D4:2 B4 B4 A4 A4 G4:3 D4 G4 G4 G4 D4 E4 E4 D4:2 B4 B4 A4 A4 G4:3' },
  { id: 'lullaby', title: 'Lullaby (Wiegenlied)', by: 'Johannes Brahms', level: 'medium', bpm: 90,
    notes: 'E4:0.5 E4:0.5 G4:2 E4:0.5 E4:0.5 G4:2 E4:0.5 G4:0.5 C5 B4:1.5 A4:0.5 A4 G4 D4:0.5 E4:0.5 F4 D4 D4:0.5 E4:0.5 F4:2 D4:0.5 F4:0.5 B4 A4 G4 B4 C5:3' },
  { id: 'minuet', title: 'Minuet in G', by: 'Christian Petzold', level: 'hard', bpm: 110,
    notes: 'D5 G4:0.5 A4:0.5 B4:0.5 C5:0.5 D5 G4 G4 E5 C5:0.5 D5:0.5 E5:0.5 F#5:0.5 G5 G4 G4 C5 D5:0.5 C5:0.5 B4:0.5 A4:0.5 B4 C5:0.5 B4:0.5 A4:0.5 G4:0.5 F#4 G4:0.5 A4:0.5 B4:0.5 G4:0.5 A4:3' },
  { id: 'elise', title: 'Für Elise', by: 'Ludwig van Beethoven', level: 'hard', bpm: 120,
    notes: 'E5:0.5 D#5:0.5 E5:0.5 D#5:0.5 E5:0.5 B4:0.5 D5:0.5 C5:0.5 A4:1.5 C4:0.5 E4:0.5 A4:0.5 B4:1.5 E4:0.5 G#4:0.5 B4:0.5 C5:1.5 E4:0.5 E5:0.5 D#5:0.5 E5:0.5 D#5:0.5 E5:0.5 B4:0.5 D5:0.5 C5:0.5 A4:1.5 C4:0.5 E4:0.5 A4:0.5 B4:1.5 E4:0.5 C5:0.5 B4:0.5 A4:2' },
];

const LETTER = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };

/** Parse a song's note string into [{ letter, octave, acc, beats }]. */
export function parseSong(song) {
  return song.notes.trim().split(/\s+/).map((tok) => {
    const [pitch, beats] = tok.split(':');
    const m = pitch.match(/^([A-G])(#|b)?(\d)$/);
    if (!m) throw new Error(`Bad note "${tok}" in ${song.id}`);
    return { letter: LETTER[m[1]], acc: m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0, octave: Number(m[3]), beats: beats ? Number(beats) : 1 };
  });
}
