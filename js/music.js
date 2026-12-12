// Note model and helpers.
// A note is { letter: 0..6 (C..B), octave, acc: -1|0|1, midi }.

export const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
const PC_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

// Bottom staff line, as a diatonic step (octave * 7 + letter).
export const CLEF_BOTTOM = { treble: 4 * 7 + 2 /* E4 */, bass: 2 * 7 + 4 /* G2 */ };
export const CLEF_LABEL = { treble: 'Treble', bass: 'Bass' };

export function makeNote(letter, octave, acc = 0) {
  return { letter, octave, acc, midi: (octave + 1) * 12 + LETTER_PC[letter] + acc };
}

export function step(n) {
  return n.octave * 7 + n.letter;
}

export function noteName(n) {
  return LETTERS[n.letter] + (n.acc === 1 ? '♯' : n.acc === -1 ? '♭' : '') + n.octave;
}

export function midiName(m) {
  return PC_NAMES[m % 12] + (Math.floor(m / 12) - 1);
}

// Spell a MIDI number as a note (sharps for black keys).
export function midiToNote(m) {
  const pc = m % 12;
  const octave = Math.floor(m / 12) - 1;
  let letter = LETTER_PC.indexOf(pc);
  if (letter >= 0) return makeNote(letter, octave, 0);
  letter = LETTER_PC.indexOf(pc - 1);
  return makeNote(letter, octave, 1);
}

export function noteKey(clef, n) {
  return `${clef}:${noteName(n)}`;
}

export function isBlack(m) {
  return [1, 3, 6, 8, 10].includes(m % 12);
}

// All notes for a clef between octave lo and hi (inclusive, C..B).
export function notePool(lo, hi, accidentals) {
  const pool = [];
  for (let o = lo; o <= hi; o++) {
    for (let l = 0; l < 7; l++) {
      pool.push(makeNote(l, o, 0));
      if (accidentals) {
        if ([0, 1, 3, 4, 5].includes(l)) pool.push(makeNote(l, o, 1)); // C D F G A sharp
        if ([1, 2, 4, 5, 6].includes(l)) pool.push(makeNote(l, o, -1)); // D E G A B flat
      }
    }
  }
  return pool;
}
