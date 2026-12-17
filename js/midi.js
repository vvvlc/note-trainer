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
  _handleMessage(bytes, ts = performance.now(), source = 'web-midi') {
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
    ch.addEventListener('characteristicvaluechanged', (e) => {
      const v = e.target.value;
      const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
      const ts = e.timeStamp || performance.now();
      for (const msg of parseBleMidi(bytes)) this._handleMessage(msg, ts, 'ble');
    });
    await ch.startNotifications();
    this.bleChar = ch;
    this._emitStatus();
  }

  async _onBleDisconnect() {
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
export function parseBleMidi(data) {
  const out = [];
  let i = 1;
  let status = 0;
  let sysex = false;
  while (i < data.length) {
    let b = data[i];
    if (b & 0x80) {
      // Timestamp byte; the next byte is a status byte or running-status data.
      i++;
      if (i >= data.length) break;
      b = data[i];
      if (b & 0x80) {
        if (b >= 0xf8) { i++; continue; } // real-time (clock, active sensing): keep running status
        if (b === 0xf7) { sysex = false; i++; continue; }
        if (b === 0xf0) sysex = true;
        status = b;
        i++;
      }
    }
    if (sysex || status === 0 || status >= 0xf0) {
      // Skip sysex / system common message data.
      while (i < data.length && !(data[i] & 0x80)) i++;
      continue;
    }
    const t = status & 0xf0;
    const len = t === 0xc0 || t === 0xd0 ? 1 : 2;
    if (i + len > data.length) break;
    out.push([status, ...data.slice(i, i + len)]);
    i += len;
  }
  return out;
}

// Build a BLE-MIDI packet: header (timestamp high bits), then per message a timestamp-low byte + the message.
export function bleMidiPacket(msgs, nowMs) {
  const ts = Math.floor(nowMs) & 0x1fff;
  const out = [0x80 | ((ts >> 7) & 0x3f)];
  for (const m of msgs) out.push(0x80 | (ts & 0x7f), ...m);
  return new Uint8Array(out);
}
