// The water on the page. The same wave is painted on three layers: the first
// turns whatever is under it inside out, the second lifts what was blue to
// white, the third tints the rest blue. So black words on white become white
// words on blue, exactly at the waterline, and a blue button becomes a white one.

import { waterAt } from './edges.js';

const GAP = 6; // px between the points that make up the surface
const STEP = 1 / 60;
const GRAVITY = 3200; // px per second per second
const SWELL_S = 0.22; // a drop hangs on the spout this long before it lets go

export class Water {
  constructor({ parent = document.body } = {}) {
    this.layers = ['turn', 'lift', 'tint'].map((name) => {
      const c = document.createElement('canvas');
      c.className = `water water-${name}`;
      c.setAttribute('aria-hidden', 'true');
      parent.append(c);
      return c;
    });
    this.still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.level = 0; // 0 is empty, 1 covers the screen
    this.target = 0; // the level it is heading for
    this.ease = 2.2; // higher gets there faster
    this.rough = 1; // 0 is glassy, 1 is a gentle swell, 3 is a full bath running
    this.drops = [];
    this.y = new Float32Array(0);
    this.v = new Float32Array(0);
    this.time = 0;
    this.left = 0;
    this.fit = this.fit.bind(this);
    this.frame = this.frame.bind(this);
    addEventListener('resize', this.fit);
    this.fit();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  stop() {
    this.running = false;
  }

  // Straight there, no easing.
  jump(level) {
    this.level = this.target = level;
  }

  // Height of the surface, in px from the top of the screen.
  get surface() {
    return this.h * (1 - this.level);
  }

  // A drop leaves (x, y) and lands at the time `at` (as in performance.now()).
  drop({ x, y, at = performance.now() + 900, r = 9, onLand }) {
    if (this.still) {
      if (onLand) setTimeout(onLand, Math.max(0, at - performance.now()));
      return;
    }
    const fall = Math.sqrt((2 * Math.max(1, this.surface - y)) / GRAVITY);
    this.drops.push({ x, from: y, y, r, lets: at / 1000 - fall, lands: at / 1000, onLand });
  }

  splash(x, push = 1) {
    if (this.still) return;
    const mid = x / GAP;
    for (let i = Math.max(0, Math.floor(mid - 5)); i <= Math.min(this.v.length - 1, mid + 5); i++) {
      this.v[i] += push * 520 * Math.exp(-((i - mid) ** 2) / 5);
    }
  }

  fit() {
    this.w = innerWidth;
    this.h = innerHeight;
    this.dpr = Math.min(2, devicePixelRatio || 1);
    for (const c of this.layers) {
      c.width = Math.round(this.w * this.dpr);
      c.height = Math.round(this.h * this.dpr);
    }
    const n = Math.ceil(this.w / GAP) + 2;
    if (n !== this.y.length) {
      this.y = new Float32Array(n);
      this.v = new Float32Array(n);
    }
    this.blue = getComputedStyle(document.documentElement).getPropertyValue('--water').trim() || '#0b4da2';
    this.paint();
  }

  move(dt) {
    const { y, v } = this;
    this.time += dt;
    this.level += (this.target - this.level) * (1 - Math.exp(-dt * this.ease));
    if (Math.abs(this.target - this.level) < 0.0004) this.level = this.target;
    for (let i = 0; i < y.length; i++) {
      const sides = (y[i - 1] ?? y[i]) + (y[i + 1] ?? y[i]) - 2 * y[i];
      v[i] += (sides * 1150 - y[i] * 14 - v[i] * 1.5) * dt;
    }
    for (let i = 0; i < y.length; i++) y[i] += v[i] * dt;
  }

  frame(ms) {
    if (!this.running) return;
    requestAnimationFrame(this.frame);
    this.left = Math.min(0.1, this.left + (ms - this.last) / 1000);
    this.last = ms;
    for (; this.left >= STEP; this.left -= STEP) this.still ? (this.level = this.target) : this.move(STEP);
    const now = ms / 1000;
    for (const d of this.drops) {
      const t = now - d.lets;
      d.grown = Math.min(1, Math.max(0, 1 + t / SWELL_S));
      d.y = t <= 0 ? d.from : d.from + 0.5 * GRAVITY * t * t;
      if (now < d.lands && d.y < this.surface) continue;
      d.done = true;
      this.splash(d.x, d.r / 9);
      if (d.r > 5) {
        // Drops bounce. These little ones are what fooled the first version.
        for (const side of [-1, 1]) this.spray.push({ x: d.x, y: this.surface, vx: side * (30 + Math.random() * 50), vy: -(170 + Math.random() * 130), r: d.r * 0.3 });
      }
      d.onLand?.();
    }
    this.drops = this.drops.filter((d) => !d.done);
    const dt = 1 / 60;
    for (const s of this.spray) {
      s.vy += GRAVITY * 0.35 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.vy > 0 && s.y > this.surface) (s.done = true), this.splash(s.x, 0.12);
    }
    this.spray = this.spray.filter((s) => !s.done);
    this.paint();
  }

  spray = [];

  // How far the surface is from flat at x: ripples plus a slow swell.
  bend(i) {
    if (this.still) return 0;
    const x = i * GAP;
    const t = this.time;
    const swell = Math.sin(x * 0.011 + t * 1.1) * 3.2 + Math.sin(x * 0.023 - t * 1.7) * 1.8 + Math.sin(x * 0.0047 + t * 0.6) * 3;
    return this.y[i] + swell * this.rough;
  }

  paint() {
    const top = this.surface;
    waterAt(top < -12, this.h - top > 12);
    this.layers.forEach((c, k) => {
      const g = c.getContext('2d');
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      g.clearRect(0, 0, this.w, this.h);
      g.fillStyle = k ? this.blue : '#fff';
      g.beginPath();
      if (this.level > 0.0005) {
        g.moveTo(0, this.h + 2);
        for (let i = 0; i < this.y.length; i++) g.lineTo(i * GAP, top + this.bend(i));
        g.lineTo(this.w + GAP, this.h + 2);
        g.closePath();
      }
      for (const d of this.drops) if (d.grown > 0) teardrop(g, d.x, d.y, d.r * d.grown, d.y > d.from ? 1.5 : 1.15);
      for (const s of this.spray) {
        g.moveTo(s.x + s.r, s.y);
        g.arc(s.x, s.y, s.r, 0, 7);
      }
      g.fill();
    });
  }
}

function teardrop(g, x, y, r, long) {
  g.moveTo(x, y - r * long);
  g.bezierCurveTo(x + r * 0.35, y - r * 0.6, x + r, y - r * 0.1, x + r, y + r * 0.35);
  g.arc(x, y + r * 0.35, r, 0, Math.PI);
  g.bezierCurveTo(x - r, y - r * 0.1, x - r * 0.35, y - r * 0.6, x, y - r * long);
}
