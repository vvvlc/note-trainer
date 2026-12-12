// Virtual on-screen piano keyboard + tiny synth.
import { isBlack, midiName } from './music.js';

export class VirtualKeyboard {
  constructor(el, onNote) {
    this.el = el;
    this.onNote = onNote;
    this.keys = new Map();
  }

  build(loMidi, hiMidi) {
    if (this.range && this.range[0] === loMidi && this.range[1] === hiMidi) return;
    this.range = [loMidi, hiMidi];
    this.keys.clear();
    const inner = document.createElement('div');
    inner.className = 'kb-inner';
    let whiteIndex = 0;
    const whites = [];
    for (let m = loMidi; m <= hiMidi; m++) {
      const k = document.createElement('button');
      k.type = 'button';
      k.dataset.midi = m;
      k.setAttribute('aria-label', midiName(m));
      if (isBlack(m)) {
        k.className = 'kb-key kb-black';
        k.style.left = `calc(${whiteIndex} * var(--wk) - var(--bk) / 2)`;
      } else {
        k.className = 'kb-key kb-white';
        if (m % 12 === 0) k.innerHTML = `<span>${midiName(m)}</span>`;
        whites.push(k);
        whiteIndex++;
      }
      inner.appendChild(k);
      this.keys.set(m, k);
    }
    inner.style.width = `calc(${whiteIndex} * var(--wk))`;
    inner.addEventListener('pointerdown', (e) => {
      const k = e.target.closest('.kb-key');
      if (!k) return;
      e.preventDefault();
      const m = Number(k.dataset.midi);
      k.classList.add('down');
      setTimeout(() => k.classList.remove('down'), 160);
      this.onNote(m);
    });
    this.el.replaceChildren(inner);
    // Center the scroll position around middle of the range.
    requestAnimationFrame(() => { this.el.scrollLeft = (inner.scrollWidth - this.el.clientWidth) / 2; });
  }

  mark(midi, cls) {
    this.keys.get(midi)?.classList.add(cls);
  }

  clearMarks() {
    for (const k of this.keys.values()) k.classList.remove('hint', 'good', 'bad');
  }
}

let ctx = null;
export function playTone(midi) {
  try {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    const f = 440 * Math.pow(2, (midi - 69) / 12);
    const t = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
    g.connect(ctx.destination);
    for (const [type, mul, vol] of [['triangle', 1, 1], ['sine', 2, 0.3]]) {
      const o = ctx.createOscillator();
      const og = ctx.createGain();
      o.type = type;
      o.frequency.value = f * mul;
      og.gain.value = vol;
      o.connect(og).connect(g);
      o.start(t);
      o.stop(t + 1.25);
    }
  } catch { /* audio not available */ }
}
