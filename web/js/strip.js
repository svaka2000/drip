// The strip of recent sound: loudness as bars, with a mark for every drip counted.

const SPAN_S = 9;
const AHEAD_S = 5; // recordings arrive this much early
const BAR = 6; // px per bar, including the gap

export class Strip {
  constructor(canvas) {
    this.canvas = canvas;
    this.levels = []; // { t, h } with h from 0 to 1
    this.drips = [];
  }

  level(t, rms) {
    const h = Math.max(0, Math.min(1, (20 * Math.log10(rms + 1e-8) + 70) / 60));
    this.levels.push({ t, h });
    while (this.levels[0].t < t - SPAN_S - AHEAD_S - 1) this.levels.shift();
  }

  // The drips of the last few seconds. The newest can move until the beat is clear.
  setDrips(times) {
    this.drips = times;
  }

  clear() {
    this.levels = [];
    this.drips = [];
  }

  draw(now) {
    const { canvas } = this;
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const css = getComputedStyle(canvas);
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    // Bars sit on a fixed time grid, so they slide instead of shimmering.
    const slot = (SPAN_S * BAR) / w;
    const top = 26; // room for the drip marks
    const x = (t) => w - ((now - t) / SPAN_S) * w;
    const loudest = new Map();
    for (const { t, h: v } of this.levels) {
      if (t > now) break;
      const k = Math.floor(t / slot);
      loudest.set(k, Math.max(loudest.get(k) ?? 0, v));
    }
    g.fillStyle = css.getPropertyValue('--bar');
    for (const [k, v] of loudest) {
      const tall = Math.max(3, v * (h - top));
      g.fillRect(x(k * slot), h - tall, BAR - 2, tall);
    }

    g.fillStyle = css.getPropertyValue('--mark');
    for (const t of this.drips) {
      if (t > now) break;
      const at = x(t);
      g.fillRect(at - 2, 14, 4, h - 14);
      // a drop: round at the bottom, pointed at the top
      g.beginPath();
      g.moveTo(at, 0);
      g.quadraticCurveTo(at + 8.5, 10, at + 7.5, 15);
      g.arc(at, 15, 7.5, 0, Math.PI);
      g.quadraticCurveTo(at - 8.5, 10, at, 0);
      g.fill();
    }
  }
}
