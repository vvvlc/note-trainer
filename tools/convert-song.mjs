#!/usr/bin/env node
// Convert a MusicXML score (+ optional MIDI reference) into a Note Trainer song JSON.
// Usage: node tools/convert-song.mjs score.musicxml|score.mxl [reference.mid] [--id my-song] [--out songs/]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { buildSong, serializeSong } from '../js/song-format.js';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const id = opt('--id');
const outDir = opt('--out') || 'songs';
const [xmlPath, midPath] = args;
if (!xmlPath) { console.error('Usage: node tools/convert-song.mjs score.musicxml|score.mxl [reference.mid] [--id id] [--out dir]'); process.exit(2); }

// .mxl = zip; META-INF/container.xml names the score file.
function unzip(buf) {
  const files = {};
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  let p = buf.readUInt32LE(eocd + 16);
  const n = buf.readUInt16LE(eocd + 10);
  for (let k = 0; k < n; k++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString();
    const lnl = buf.readUInt16LE(off + 26), lxl = buf.readUInt16LE(off + 28);
    const data = buf.slice(off + 30 + lnl + lxl, off + 30 + lnl + lxl + csize);
    files[name] = method === 8 ? inflateRawSync(data) : data;
    p += 46 + nlen + xlen + clen;
  }
  return files;
}

let xml;
const raw = readFileSync(xmlPath);
if (raw[0] === 0x50 && raw[1] === 0x4b) {
  const files = unzip(raw);
  const container = files['META-INF/container.xml']?.toString();
  const root = container?.match(/full-path="([^"]+)"/)?.[1] || Object.keys(files).find((f) => /\.(xml|musicxml)$/.test(f) && !f.startsWith('META-INF'));
  xml = files[root].toString('utf8');
} else xml = raw.toString('utf8');

const midi = midPath ? new Uint8Array(readFileSync(midPath)) : null;
const song = buildSong(xml, midi, { id, musicxmlName: basename(xmlPath), midiName: midPath ? basename(midPath) : null });
mkdirSync(outDir, { recursive: true });
const out = join(outDir, `${song.id}.json`);
writeFileSync(out, serializeSong(song));
const c = song.check;
console.log(`${out}: "${song.title}" by ${song.composer || '?'} · ${song.measures.rows.length} measures · ${song.notes.rows.length} notes · key ${song.key.fifths} · ${song.time.beats}/${song.time.beatType} · ♩=${song.tempo.bpm}`);
if (c) console.log(`reference: ${c.referencePianoNotes} piano notes, hands ${JSON.stringify(song.reference.hands)}, matched ${c.matched}/${c.scoreSoundingNotes} score notes, unmatched reference ${c.unmatchedReferenceNotes.length}, timing vs score median ${c.referenceTimingVsScoreMs?.median} ms (max ${c.referenceTimingVsScoreMs?.maxAbs}), hands agree: ${c.handsAgree}; band: ${song.reference.accompaniment.channels.map((x) => `${x.channel}=${x.name}`).join(', ')}`);
