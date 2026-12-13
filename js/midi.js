// Piano input: Web MIDI (USB / OS-paired devices) and direct Bluetooth LE MIDI via Web Bluetooth.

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
  _emitNote(midi, velocity, ts) { this.dispatchEvent(new CustomEvent('note', { detail: { midi, velocity, ts } })); }

  _handleMessage(bytes, ts = performance.now()) {
    const status = bytes[0] & 0xf0;
    if (status === 0x90 && bytes[2] > 0) this._emitNote(bytes[1], bytes[2], ts);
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
      inp.onmidimessage = (e) => this._handleMessage(e.data, e.timeStamp || performance.now());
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
      for (const msg of parseBleMidi(bytes)) this._handleMessage(msg, ts);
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
