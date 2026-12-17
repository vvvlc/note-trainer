// Virtual on-screen piano keyboard.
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
      this.onNote(m, e.timeStamp, 'onscreen-key');
    });
    this.el.replaceChildren(inner);
    this.whites = whiteIndex;
    if (!this.resizeHooked) {
      this.resizeHooked = true;
      window.addEventListener('resize', () => this.fit());
      new ResizeObserver(() => this.fit()).observe(this.el);
    }
    this.fit();
  }

  // Stretch keys to fill the available width (landscape), but never below a playable size (then scroll).
  fit() {
    const inner = this.el.firstElementChild;
    if (!inner || !this.whites || !this.el.clientWidth) return;
    const avail = this.el.clientWidth - 16;
    const wk = Math.max(32, Math.min(72, Math.floor(avail / this.whites)));
    this.el.style.setProperty('--wk', `${wk}px`);
    this.el.style.setProperty('--bk', `${Math.round(wk * 0.62)}px`);
    requestAnimationFrame(() => { this.el.scrollLeft = (inner.scrollWidth - this.el.clientWidth) / 2; });
  }

  mark(midi, cls) {
    this.keys.get(midi)?.classList.add(cls);
  }

  clearMarks() {
    for (const k of this.keys.values()) k.classList.remove('hint', 'good', 'bad');
  }
}
