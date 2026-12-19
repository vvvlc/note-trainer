// Import songs on the phone: a song .json (one file), or a score (.musicxml / .xml / .mxl) with an optional
// reference .mid, converted here with the same converter as tools/convert-song.mjs.
import { buildSong, SONG_FORMAT } from './song-format.js';

const ext = (f) => (f.name.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();

// .mxl is a zip; META-INF/container.xml names the score. Inflate with the browser's DecompressionStream.
async function unzipScore(buf) {
  const b = new Uint8Array(buf);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let eocd = b.length - 22;
  while (eocd >= 0 && dv.getUint32(eocd, true) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('This .mxl file is not a valid zip archive');
  let p = dv.getUint32(eocd + 16, true);
  const n = dv.getUint16(eocd + 10, true);
  const files = {};
  for (let k = 0; k < n; k++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nlen = dv.getUint16(p + 28, true);
    const xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(b.slice(p + 46, p + 46 + nlen));
    const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
    files[name] = { method, data: b.slice(start, start + csize) };
    p += 46 + nlen + xlen + clen;
  }
  const read = async (f) => {
    if (f.method === 0) return new TextDecoder().decode(f.data);
    const stream = new Blob([f.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).text();
  };
  const container = files['META-INF/container.xml'] ? await read(files['META-INF/container.xml']) : '';
  const root = container.match(/full-path="([^"]+)"/)?.[1] || Object.keys(files).find((f) => /\.(xml|musicxml)$/i.test(f) && !f.startsWith('META-INF'));
  if (!root || !files[root]) throw new Error('No score found inside the .mxl file');
  return read(files[root]);
}

export function validateSong(s) {
  if (!s || s.format !== SONG_FORMAT) throw new Error('Not a Note Trainer song file');
  if (s.formatVersion !== 1) throw new Error(`Song format version ${s.formatVersion} is not supported`);
  if (!s.notes?.rows?.length || !s.measures?.rows?.length) throw new Error('The song has no notes');
  if (!s.musicxml) throw new Error('The song file has no embedded score to show');
  return s;
}

/** files: FileList/array. Returns { song, summary } or throws with a readable message. */
export async function importSongFiles(files) {
  const list = [...files];
  const json = list.find((f) => ext(f) === 'json');
  if (json) {
    const song = validateSong(JSON.parse(await json.text()));
    song.importedAt = Date.now();
    return { song, summary: summarize(song) };
  }
  const score = list.find((f) => ['musicxml', 'xml', 'mxl'].includes(ext(f)));
  const midi = list.find((f) => ['mid', 'midi'].includes(ext(f)));
  if (!score) throw new Error(midi ? 'A MIDI file alone has no notation. Choose the MusicXML score too (both files at once).' : 'Choose a song .json, or a MusicXML score (.musicxml, .xml or .mxl) with an optional .mid');
  const xml = ext(score) === 'mxl' ? await unzipScore(await score.arrayBuffer()) : await score.text();
  const song = buildSong(xml, midi ? new Uint8Array(await midi.arrayBuffer()) : null, { musicxmlName: score.name, midiName: midi ? midi.name : null });
  song.importedAt = Date.now();
  return { song, summary: summarize(song) };
}

export function summarize(song) {
  const c = song.check;
  const base = `${song.title || 'Untitled'} · ${song.measures.rows.length} measures`;
  if (!c) return `${base} · no reference MIDI`;
  return `${base} · ${c.matched}/${c.scoreSoundingNotes} notes match the MIDI${c.unmatchedScoreNotes.length ? ` (${c.unmatchedScoreNotes.length} differ)` : ''}`;
}
