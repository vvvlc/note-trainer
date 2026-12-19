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
    this.focus = null;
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

  // Key width: fill the width when the whole range fits; otherwise make at least 3 octaves (21 white keys)
  // visible, but never narrower than a playable 24 px (then the rest scrolls, see focusClef).
  fit() {
    const inner = this.el.firstElementChild;
    if (!inner || !this.whites || !this.el.clientWidth) return;
    const avail = this.el.clientWidth - 16;
    const wk = Math.max(24, Math.min(72, Math.floor(avail / Math.min(this.whites, 21))));
    this.el.style.setProperty('--wk', `${wk}px`);
    this.el.style.setProperty('--bk', `${Math.round(wk * 0.62)}px`);
    requestAnimationFrame(() => this.applyFocus(false));
  }

  /**
   * Scroll by clef, never by note (that would hint at the answer): bass → the low end of the keyboard,
   * treble → the high end, anything else → centred. Called for every prompt.
   */
  focusClef(clef) {
    this.focus = clef || null;
    this.applyFocus(true);
  }

  applyFocus(smooth) {
    const inner = this.el.firstElementChild;
    if (!inner) return;
    const max = Math.max(0, this.el.scrollWidth - this.el.clientWidth); // includes the side padding
    const left = this.focus === 'bass' ? 0 : this.focus === 'treble' ? max : max / 2;
    if (Math.abs(this.el.scrollLeft - left) < 1) return;
    this.el.scrollTo({ left, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  }

  mark(midi, cls) {
    this.keys.get(midi)?.classList.add(cls);
  }

  clearMarks() {
    for (const k of this.keys.values()) k.classList.remove('hint', 'good', 'bad');
  }
}
