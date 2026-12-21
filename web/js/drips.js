// Counts drips. A drip is a sudden jump in the sound's spectrum, so we watch
// for peaks in spectral flux.
//
// The model's features use back-to-back frames, and Meyda fades out the edges
// of every frame. A sharp tick that lands on an edge almost disappears. The
// counter therefore cuts its own frames that overlap by half, so every moment
// is near the middle of some frame.
//
// A bathroom fan or a hiss would also drown quiet drips, so each frequency is
// measured against its own recent background before looking for jumps. The
// model's 38 numbers are not affected by any of this.

import { BUFFER_SIZE, spectralFlux } from './features.js';

export const REFRACTORY_S = 0.15; // two peaks closer than this are one drip
export const HOP = BUFFER_SIZE / 2;

const HISTORY_S = 2; // how much recent sound sets the threshold
const WARMUP_FRAMES = 24; // about a quarter second before the first count
const SPREAD = 8; // a peak must beat the background by this many spreads...
const RATIO = 0.6; // ...and by this share of the background level
const MIN_PEAK = 12; // steady noise peaks near this, so nothing smaller is a drip
const GATE = 2; // ignore a frequency until it is this many times its background
const BACKGROUND_S = 0.9; // how fast the background level follows the room
const LOOKBACK_S = 3.5; // the label takes about this long to settle on "drip"
const RATE_WINDOW_S = 20;
const RATE_MIN_ONSETS = 5; // slow drips: reach back for this many...
const RATE_MAX_AGE_S = 60; // ...but not further than this
const KEEP_ONSETS_S = 180;

// Cuts a stream of samples into overlapping frames, whatever size the blocks arrive in.
export class Framer {
  constructor(size = BUFFER_SIZE, hop = HOP) {
    this.size = size;
    this.hop = hop;
    this.buf = new Float32Array(0);
    this.start = 0; // index of buf[0] in the whole stream
  }

  push(samples) {
    const buf = new Float32Array(this.buf.length + samples.length);
    buf.set(this.buf);
    buf.set(samples, this.buf.length);
    const out = [];
    let at = 0;
    for (; at + this.size <= buf.length; at += this.hop) {
      out.push({ frame: buf.slice(at, at + this.size), end: this.start + at + this.size });
    }
    this.buf = buf.slice(at);
    this.start += at;
    return out;
  }
}

// Samples -> spectral flux for each overlapping frame, with the time of the frame's middle.
// Flux here is in "times the background" units, so it reads the same on any phone.
export class FluxTracker {
  constructor(Meyda, sampleRate) {
    this.Meyda = Meyda;
    this.sampleRate = sampleRate;
    this.framer = new Framer();
    this.prev = null;
    this.background = null; // usual level of each frequency
    this.frames = 0;
    this.follow = HOP / sampleRate / BACKGROUND_S;
  }

  // How far each frequency sticks out above its own background.
  aboveBackground(amp) {
    this.background ??= Float32Array.from(amp);
    this.frames += 1;
    const bg = this.background;
    const follow = Math.max(1 / this.frames, this.follow);
    const out = new Float32Array(amp.length);
    for (let i = 0; i < amp.length; i++) {
      out[i] = Math.max(0, amp[i] / (bg[i] + 1e-6) - GATE);
      bg[i] += follow * (amp[i] - bg[i]);
    }
    return out;
  }

  push(samples) {
    this.Meyda.bufferSize = BUFFER_SIZE;
    this.Meyda.sampleRate = this.sampleRate;
    return this.framer.push(samples).map(({ frame, end }) => {
      const loud = this.aboveBackground(this.Meyda.extract('amplitudeSpectrum', frame));
      const flux = spectralFlux(loud, this.prev);
      this.prev = loud;
      return { t: (end - BUFFER_SIZE / 2) / this.sampleRate, flux };
    });
  }
}

function median(sorted) {
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Finds peaks that stand out from the last couple of seconds. The middle value
// (median) is used for the background because the drips themselves barely move it.
export class OnsetDetector {
  constructor() {
    this.history = []; // { t, v }
    this.a = null; // the frame before last
    this.b = null; // the last frame: a peak if it beats both neighbours
    this.last = -Infinity;
  }

  threshold() {
    const sorted = this.history.map((h) => h.v).sort((x, y) => x - y);
    const mid = median(sorted);
    const spread = median(sorted.map((v) => Math.abs(v - mid)).sort((x, y) => x - y)) * 1.4826;
    return Math.max(mid + Math.max(SPREAD * spread, RATIO * mid), MIN_PEAK);
  }

  // Returns the time of a new onset, or null. Peaks are confirmed one frame late.
  push(t, value) {
    const v = Number.isFinite(value) ? value : 0;
    const { a, b } = this;
    let hit = null;
    if (a && b && b.v >= a.v && b.v > v && b.t - this.last >= REFRACTORY_S && this.history.length >= WARMUP_FRAMES) {
      if (b.v > this.threshold()) {
        this.last = b.t;
        hit = b.t;
      }
    }
    this.a = b;
    this.b = { t, v };
    this.history.push(this.b);
    while (this.history[0].t < t - HISTORY_S) this.history.shift();
    return hit;
  }
}

// Turns onsets into a drip count, but only while the label says "drip".
export class DripCounter {
  constructor() {
    this.dripping = false;
    this.waiting = []; // onsets heard while the label was something else
    this.reset();
  }

  reset() {
    this.total = 0;
    this.onsets = [];
    this.rateFrom = -Infinity;
  }

  // Returns true if this onset was counted right away.
  onset(t) {
    if (!this.dripping) {
      this.waiting.push(t);
      this.waiting = this.waiting.filter((w) => w >= t - LOOKBACK_S);
      return false;
    }
    this.count(t);
    return true;
  }

  count(t) {
    this.total += 1;
    this.onsets.push(t);
    while (this.onsets[0] < t - KEEP_ONSETS_S) this.onsets.shift();
  }

  // Returns the drips that were waiting for the label and now count.
  setDripping(dripping, t) {
    if (dripping === this.dripping) return [];
    this.dripping = dripping;
    if (!dripping) {
      this.stoppedAt = t;
      return [];
    }
    if (t - (this.stoppedAt ?? -Infinity) > LOOKBACK_S) this.rateFrom = t - LOOKBACK_S;
    const late = this.waiting.filter((w) => w >= t - LOOKBACK_S);
    this.waiting = [];
    late.forEach((w) => this.count(w));
    return late;
  }

  recent(since) {
    return this.onsets.filter((t) => t >= since);
  }

  countBetween(from, to) {
    return this.onsets.filter((t) => t >= from && t < to).length;
  }

  // Average speed over about the last 20 seconds, or null before 3 drips.
  perMinute(now) {
    const usable = this.onsets.filter((t) => t >= this.rateFrom && t >= now - RATE_MAX_AGE_S);
    const inWindow = usable.filter((t) => t >= now - RATE_WINDOW_S);
    const used = inWindow.length >= RATE_MIN_ONSETS ? inWindow : usable.slice(-RATE_MIN_ONSETS);
    if (used.length < 3) return null;
    const gaps = used.length - 1;
    const span = used.at(-1) - used[0];
    // If the next drip is overdue, let the rate fall instead of freezing.
    const overdue = now - used[0] - span / gaps;
    return (gaps / Math.max(span, overdue)) * 60;
  }
}
