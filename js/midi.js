// Piano I/O: Web MIDI (USB / OS-paired devices) and direct Bluetooth LE MIDI via Web Bluetooth.
// Input: note-ons from the piano. Output: the app's own notes (ear training etc.) played on the piano.

const BLE_MIDI_SERVICE = '03b80e5a-ede8-4b33-a751-6ce34ec4c700';
const BLE_MIDI_CHAR = '7772e5db-3868-4112-a1a9-f2669d106bf3';

export class MidiHub extends EventTarget {
  constructor() {
    super();
    this.access = null;
    this.bleDevice = null;
    this.bleChar = null;
    this.bleName = null;
  }

  get webMidiSupported() { return typeof navigator.requestMIDIAccess === 'function'; }
  get bluetoothSupported() { return !!(navigator.bluetooth && navigator.bluetooth.requestDevice); }

  get inputs() {
    const list = [];
    if (this.access) for (const inp of this.access.inputs.values()) if (inp.state === 'connected') list.push(inp.name || 'MIDI device');
    if (this.bleChar && this.bleDevice?.gatt?.connected) list.push(this.bleName);
    return list;
  }
  get connected() { return this.inputs.length > 0; }

  _emitStatus() { this.dispatchEvent(new CustomEvent('status', { detail: { connected: this.connected, names: this.inputs } })); }
  _emitNote(midi, velocity, ts, source) { this.dispatchEvent(new CustomEvent('note', { detail: { midi, velocity, ts, source } })); }

  // source: 'ble' (direct Web Bluetooth) | 'web-midi' (USB or OS-connected device)
  // pianoTs: event time from the piano's own clock (BLE only), mapped to performance.now(); used by the recorder.
  // Exercises keep using the arrival time ts, as before.
  // deviceMs: the piano's clock unwrapped to a continuous ms count (BLE only), for exact intervals.
  _handleMessage(bytes, ts = performance.now(), source = 'web-midi', pianoTs = null, deviceMs = null) {
    if (bytes[0] === 0xf0) {
      this.dispatchEvent(new CustomEvent('sysex', { detail: { data: [...bytes], ts, source } }));
      return;
    }
    if (bytes[0] < 0xf0) {
      this.dispatchEvent(new CustomEvent('message', { detail: { data: [...bytes], ts: pianoTs ?? ts, arrival: ts, deviceMs, source, clock: pianoTs == null ? 'arrival' : 'piano' } }));
    }
    const status = bytes[0] & 0xf0;
    if (status === 0x90 && bytes[2] > 0) {
      if (this._isEcho(bytes[1], ts)) return;
      this._emitNote(bytes[1], bytes[2], ts, source);
    }
  }

  // ---------- output: let the piano play the app's notes ----------
  get webMidiOutputs() {
    return this.access ? [...this.access.outputs.values()].filter((o) => o.state === 'connected') : [];
  }
  get bleOutput() { return !!(this.bleChar && this.bleDevice?.gatt?.connected); }
  get canOutput() { return this.bleOutput || this.webMidiOutputs.length > 0; }

  // If the instrument echoes notes it receives back to its MIDI out, don't treat them as the user playing.
  _isEcho(note, ts) {
    const now = performance.now();
    this.sent = (this.sent || []).filter((s) => now - s.t < 3000);
    return this.sent.some((s) => s.note === note && ts - s.t > -30 && ts - s.t < 150);
  }

  /** Play a note on the piano at performance time `at` (ms) for `durMs` (channel 0 = MIDI channel 1, 9 = drums). */
  sendNote(note, velocity, at, durMs, channel = 0) {
    const vel = Math.max(1, Math.min(127, Math.round(velocity)));
    const ch = channel & 0x0f;
    const key = ch * 128 + note;
    (this.sent ||= []).push({ note, t: at });
    this.sounding ||= new Set();
    this._send([0x90 | ch, note, vel], at, () => this.sounding.add(key));
    this._send([0x80 | ch, note, 0], at + durMs, () => this.sounding.delete(key));
  }

  /** Silence everything the app started (pending notes are cancelled). */
  allNotesOff() {
    for (const t of this.outTimers || []) clearTimeout(t);
    this.outTimers = [];
    for (const o of this.webMidiOutputs) { try { o.clear?.(); } catch { /* not supported */ } }
    for (const key of this.sounding || []) this._send([0x80 | (key >> 7), key & 0x7f, 0], 0);
    this.sounding?.clear();
  }

  _send(msg, at, after) {
    const now = performance.now();
    if (this.bleOutput) {
      // BLE MIDI has no scheduling: send when due (BLE adds ~10–30 ms).
      const fire = () => { this._bleQueue(msg); after?.(); };
      if (at <= now + 4) fire();
      else (this.outTimers ||= []).push(setTimeout(fire, at - now));
      return;
    }
    const outs = this.webMidiOutputs;
    for (const o of outs) { try { o.send(msg, Math.max(at, now)); } catch { /* port closed */ } }
    if (after) (this.outTimers ||= []).push(setTimeout(after, Math.max(0, at - now)));
  }

  // Batch messages due at the same moment into one BLE packet; GATT writes must not overlap.
  _bleQueue(msg) {
    (this.blePending ||= []).push(msg);
    if (this.bleFlushScheduled) return;
    this.bleFlushScheduled = true;
    queueMicrotask(() => {
      this.bleFlushScheduled = false;
      const msgs = this.blePending.splice(0);
      for (let i = 0; i < msgs.length; i += 4) {
        const packet = bleMidiPacket(msgs.slice(i, i + 4), performance.now());
        this.bleWrite = (this.bleWrite || Promise.resolve())
          .then(() => (this.bleChar.writeValueWithoutResponse ? this.bleChar.writeValueWithoutResponse(packet) : this.bleChar.writeValue(packet)))
          .catch(() => { /* dropped packet: link busy or disconnected */ });
      }
    });
  }

  // Silent init if MIDI permission was granted before.
  async autoInit() {
    if (!this.webMidiSupported || !navigator.permissions) return;
    try {
      const p = await navigator.permissions.query({ name: 'midi' });
      if (p.state === 'granted') await this.connectWebMidi();
    } catch { /* ignore */ }
  }

  async connectWebMidi() {
    if (!this.webMidiSupported) throw new Error('Web MIDI is not supported in this browser');
    if (!this.access) {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      this.access.onstatechange = () => { this._bindInputs(); this._emitStatus(); };
    }
    this._bindInputs();
    this._emitStatus();
    return this.connected;
  }

  _bindInputs() {
    for (const inp of this.access.inputs.values()) {
      inp.onmidimessage = (e) => this._handleMessage(e.data, e.timeStamp || performance.now(), 'web-midi');
    }
  }

  async connectBluetooth() {
    if (!this.bluetoothSupported) throw new Error('Web Bluetooth is not supported (use Chrome on Android, over HTTPS)');
    const device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [BLE_MIDI_SERVICE] }],
    });
    this.bleDevice = device;
    this.bleName = device.name || 'Bluetooth MIDI';
    device.addEventListener('gattserverdisconnected', () => this._onBleDisconnect());
    await this._bleConnect();
  }

  async _bleConnect() {
    const server = await this.bleDevice.gatt.connect();
    const service = await server.getPrimaryService(BLE_MIDI_SERVICE);
    const ch = await service.getCharacteristic(BLE_MIDI_CHAR);
    this.bleClock = new BleClock();
    ch.addEventListener('characteristicvaluechanged', (e) => {
      const v = e.target.value;
      this.handleBlePacket(new Uint8Array(v.buffer, v.byteOffset, v.byteLength), e.timeStamp || performance.now());
    });
    await ch.startNotifications();
    this.bleChar = ch;
    this._emitStatus();
  }

  /** One BLE-MIDI notification (also used by tests). */
  handleBlePacket(bytes, arrival = performance.now()) {
    this.bleClock ||= new BleClock();
    this.bleParse ||= {};
    for (const msg of parseBleMidi(bytes, this.bleParse)) {
      const mapped = this.bleClock.map(msg.bleTs, arrival);
      this._handleMessage(msg, arrival, 'ble', mapped, msg.bleTs == null ? null : this.bleClock.lastDev);
    }
  }

  /** Send a SysEx message (F0 … F7) now. Bluetooth: its own packet (must fit the 20-byte BLE payload). */
  sendSysex(bytes) {
    if (this.bleOutput) {
      const packet = bleSysexPacket(bytes, performance.now());
      this.bleWrite = (this.bleWrite || Promise.resolve())
        .then(() => (this.bleChar.writeValueWithoutResponse ? this.bleChar.writeValueWithoutResponse(packet) : this.bleChar.writeValue(packet)))
        .catch(() => { /* dropped */ });
      return true;
    }
    if (this.access?.sysexEnabled) {
      for (const o of this.webMidiOutputs) { try { o.send(bytes); } catch { /* closed */ } }
      return true;
    }
    return false;
  }
  get canSysex() { return this.bleOutput || !!(this.access?.sysexEnabled && this.webMidiOutputs.length); }

  /** Send raw MIDI bytes to the piano at performance time `at` (recording playback). */
  sendRaw(bytes, at = 0) {
    this._send(bytes, at);
  }

  async _onBleDisconnect() {
    this.bleClock?.reset();
    this._emitStatus();
    // Try to reconnect a few times (piano switched off / out of range briefly).
    for (let i = 0; i < 5 && this.bleDevice; i++) {
      await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
      try { await this._bleConnect(); return; } catch { /* retry */ }
    }
  }

  disconnectBluetooth() {
    const d = this.bleDevice;
    this.bleDevice = null;
    this.bleChar = null;
    if (d?.gatt?.connected) d.gatt.disconnect();
    this._emitStatus();
  }
}

// Parse a BLE-MIDI packet into plain MIDI messages.
// Packet: header(ts high) then [timestamp-low] status data... with running status.
// Each returned message also carries msg.bleTs: the sender's 13-bit millisecond timestamp (0–8191),
// built from the header's high 6 bits and the timestamp byte's low 7 bits (the high part increments when
// the low part wraps within a packet).
// state (optional, per connection) keeps a SysEx message that continues in the next packets; complete SysEx
// messages are returned as [0xF0, …, 0xF7].
export function parseBleMidi(data, state = {}) {
  const out = [];
  let i = 1;
  let status = 0;
  let sysex = !!state.sysex;
  let tsHigh = data[0] & 0x3f;
  let lastLow = -1;
  let ts13 = null;
  while (i < data.length) {
    let b = data[i];
    if (b & 0x80) {
      // Timestamp byte; the next byte is a status byte or running-status data.
      const low = b & 0x7f;
      if (lastLow >= 0 && low < lastLow) tsHigh = (tsHigh + 1) & 0x3f;
      lastLow = low;
      ts13 = (tsHigh << 7) | low;
      i++;
      if (i >= data.length) break;
      b = data[i];
      if (b & 0x80) {
        if (b >= 0xf8) { i++; continue; } // real-time (clock, active sensing): keep running status
        if (b === 0xf7) {
          if (sysex && state.sysex) { state.sysex.push(0xf7); const m = state.sysex; m.bleTs = ts13; out.push(m); }
          state.sysex = null; sysex = false; i++; continue;
        }
        if (b === 0xf0) { sysex = true; state.sysex = [0xf0]; i++; status = 0xf0; continue; }
        status = b;
        i++;
      }
    }
    if (sysex) {
      // SysEx data bytes (may continue in the next packet)
      while (i < data.length && !(data[i] & 0x80)) { if (state.sysex && state.sysex.length < 512) state.sysex.push(data[i]); i++; }
      continue;
    }
    if (status === 0 || status >= 0xf0) {
      // Skip system common message data.
      while (i < data.length && !(data[i] & 0x80)) i++;
      continue;
    }
    const t = status & 0xf0;
    const len = t === 0xc0 || t === 0xd0 ? 1 : 2;
    if (i + len > data.length) break;
    const msg = [status, ...data.slice(i, i + len)];
    msg.bleTs = ts13;
    out.push(msg);
    i += len;
  }
  return out;
}

/**
 * Maps the piano's 13-bit BLE-MIDI clock (wraps every 8192 ms) onto performance.now().
 * Bluetooth delivers packets in bursts, so arrival times jitter by 10–30 ms; the piano's own clock
 * does not. offset = smallest (arrival − pianoTime) seen so far, i.e. the fastest delivery.
 */
export class BleClock {
  constructor() { this.offset = null; this.lastDev = null; }
  reset() { this.offset = null; this.lastDev = null; }
  map(ts13, arrival) {
    if (ts13 == null) return arrival;
    let dev;
    if (this.offset == null) {
      dev = ts13;
    } else {
      // choose the wrap count that puts the event closest to its arrival
      const est = arrival - this.offset;
      const k = Math.round((est - ts13) / 8192);
      dev = ts13 + 8192 * k;
    }
    if (this.offset == null || arrival - dev < this.offset) this.offset = arrival - dev;
    this.lastDev = dev;
    return dev + this.offset;
  }
}

// Build a BLE-MIDI packet: header (timestamp high bits), then per message a timestamp-low byte + the message.
export function bleMidiPacket(msgs, nowMs) {
  const ts = Math.floor(nowMs) & 0x1fff;
  const out = [0x80 | ((ts >> 7) & 0x3f)];
  for (const m of msgs) out.push(0x80 | (ts & 0x7f), ...m);
  return new Uint8Array(out);
}

// BLE-MIDI packet for one SysEx message: header, timestamp, F0 + data, timestamp, F7.
export function bleSysexPacket(bytes, nowMs) {
  const ts = Math.floor(nowMs) & 0x1fff;
  const hi = 0x80 | ((ts >> 7) & 0x3f), lo = 0x80 | (ts & 0x7f);
  const body = bytes[bytes.length - 1] === 0xf7 ? bytes.slice(0, -1) : bytes;
  return new Uint8Array([hi, lo, ...body, lo, 0xf7]);
}
