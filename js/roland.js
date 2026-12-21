// Roland digital pianos (Roland Piano App protocol, as reverse engineered for the FP-30 and others):
// read the piano's metronome tempo (its Tempo knob/buttons) over SysEx, so a song can follow it.
//
//   F0 41 10 <model 4 bytes> <cmd> <address 4 bytes> <data…> <checksum> F7
//   cmd 11 = RQ1 (request: data = size), 12 = DT1 (data set / reply)
//   checksum = (128 − (sum(address + data) mod 128)) mod 128
//   01 00 01 08: sequencer/metronome tempo, read (2 bytes, bpm = b0·128 + b1, 10–500)
//   01 00 03 00 = 00 01: the piano sends its own changes (DT1); 01 00 03 06 = 01: "app connected"
//
// The model ID differs between pianos (FP-30: 00 00 00 28) and the HP704's is not documented, so the
// request is sent for each candidate ID and the one that answers is kept.

const ROLAND = 0x41, DEV = 0x10;
const A_TEMPO = [0x01, 0x00, 0x01, 0x08];
const A_NOTIFY = [0x01, 0x00, 0x03, 0x00];
const A_CONNECT = [0x01, 0x00, 0x03, 0x06];
const CANDIDATES = [0x28, 0x19, 0x1a, 0x1b, 0x1c, 0x1d, 0x1e, 0x1f, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27,
  0x29, 0x2a, 0x2b, 0x2c, 0x2d, 0x2e, 0x2f, 0x30, 0x31, 0x32, 0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18];

export const checksum = (bytes) => (128 - (bytes.reduce((a, b) => a + b, 0) % 128)) % 128;
export const rq1 = (model, addr, size) => [0xf0, ROLAND, DEV, 0, 0, 0, model, 0x11, ...addr, ...size, checksum([...addr, ...size]), 0xf7];
export const dt1 = (model, addr, data) => [0xf0, ROLAND, DEV, 0, 0, 0, model, 0x12, ...addr, ...data, checksum([...addr, ...data]), 0xf7];

/** Parse a Roland DT1: { model, addr: 'aa bb cc dd', data: [...] } or null. */
export function parseDt1(m) {
  if (m.length < 14 || m[0] !== 0xf0 || m[1] !== ROLAND || m[3] !== 0 || m[4] !== 0 || m[5] !== 0 || m[7] !== 0x12) return null;
  const addr = m.slice(8, 12), data = m.slice(12, m.length - 2);
  if (checksum([...addr, ...data]) !== m[m.length - 2]) return null;
  return { model: m[6], addr: addr.map((b) => b.toString(16).padStart(2, '0')).join(' '), data };
}

export class RolandTempo extends EventTarget {
  constructor(midi) {
    super();
    this.midi = midi;
    this.model = null; // the answering model ID
    this.tempo = null;
    this.state = 'off'; // off | searching | ok | none (no answer) | unsupported
    this.timers = [];
    midi.addEventListener('sysex', (e) => this.onSysex(e.detail.data));
    midi.addEventListener('status', () => { if (!midi.connected) { this.model = null; this.tempo = null; if (this.wanted) this.setState('searching'); } else if (this.wanted && !this.model) this.search(); });
  }

  setState(s) { this.state = s; this.dispatchEvent(new CustomEvent('change')); }

  /** Start following (find the piano, read its tempo, then keep it up to date). */
  start() {
    this.wanted = true;
    if (!this.midi.canSysex) return this.setState('unsupported');
    if (this.model) { this.request(); this.poll(); return this.setState('ok'); }
    this.search();
  }
  stop() {
    this.wanted = false;
    this.timers.forEach(clearTimeout); this.timers = [];
    clearInterval(this.pollTimer); this.pollTimer = 0;
    this.setState('off');
  }

  search() {
    if (!this.midi.canSysex) return this.setState('unsupported');
    this.timers.forEach(clearTimeout); this.timers = [];
    this.setState('searching');
    CANDIDATES.forEach((id, k) => this.timers.push(setTimeout(() => !this.model && this.midi.sendSysex(rq1(id, A_TEMPO, [0, 0, 0, 2])), 40 * k)));
    this.timers.push(setTimeout(() => { if (!this.model && this.wanted) this.setState('none'); }, 40 * CANDIDATES.length + 1500));
  }

  request() { if (this.model != null) this.midi.sendSysex(rq1(this.model, A_TEMPO, [0, 0, 0, 2])); }
  // the piano may not send tempo changes by itself: ask every 1.5 s while following
  poll() { clearInterval(this.pollTimer); this.pollTimer = setInterval(() => this.wanted && this.request(), 1500); }

  onSysex(m) {
    const d = parseDt1(m);
    if (!d || d.addr !== '01 00 01 08' || d.data.length < 2) return;
    const bpm = d.data[0] * 128 + d.data[1];
    if (bpm < 10 || bpm > 500) return;
    if (this.model == null) {
      this.model = d.model;
      this.timers.forEach(clearTimeout); this.timers = [];
      // ask the piano to report its own changes ("app connected")
      this.midi.sendSysex(dt1(this.model, A_NOTIFY, [0x00, 0x01]));
      this.midi.sendSysex(dt1(this.model, A_CONNECT, [0x01]));
      if (this.wanted) this.poll();
    }
    const changed = bpm !== this.tempo;
    this.tempo = bpm;
    if (this.state !== 'ok') this.setState('ok');
    if (changed) this.dispatchEvent(new CustomEvent('tempo', { detail: { bpm } }));
  }
}
