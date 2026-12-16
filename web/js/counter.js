// Phase 3: drip counting and gallons per year. Pure functions and a small
// class, so they're tested in Node and reused in the browser.
//
// How a drip is found: each frame (about 21 ms) gives a spectral flux value
// (from features.js). A drip hitting a sink is a sudden jump in flux. We keep
// the last ~1.5 s of flux, take its median as the "room baseline", and count
// a drip when flux jumps well above that baseline. Any jump within 150 ms of
// the last counted drip is ignored, so one drip and its splash count once.

export const DRIP_ML_DEFAULT = 0.25; // USGS drip calculator: 1/4 mL per drip
export const MINUTES_PER_YEAR = 525_600;
export const ML_PER_GALLON = 3_785.41;

// drips/min x 525,600 x mL per drip / 3,785.41
export function gallonsPerYear(dripsPerMinute, mlPerDrip = DRIP_ML_DEFAULT) {
  if (!(dripsPerMinute > 0) || !(mlPerDrip > 0)) return 0;
  return (dripsPerMinute * MINUTES_PER_YEAR * mlPerDrip) / ML_PER_GALLON;
}

// "Measure my drip": catch N drips in a measuring cup and read the mL.
export function mlPerDripFromCup(totalMl, drips) {
  if (!(totalMl > 0) || !(drips > 0)) return null;
  return totalMl / drips;
}

export function median(values) {
  const a = Array.from(values).filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return 0;
  const mid = a.length >> 1;
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}

export const COUNTER_DEFAULTS = {
  refractoryMs: 150, // from the plan: ignore spikes within 150 ms of the last one
  historyFrames: 70, // ~1.5 s at 48 kHz with 1,024-sample frames
  sensitivity: 4, // threshold = baseline + sensitivity x spread (slider in the app)
  minFlux: 0.5, // absolute floor, so near-silence noise never counts
};

export class DripCounter {
  constructor(opts = {}) {
    this.opts = { ...COUNTER_DEFAULTS, ...opts };
    this.history = [];
    this.lastSpikeMs = -Infinity;
    this.wasAbove = false;
    this.count = 0;
  }

  // Current threshold: median + sensitivity x median absolute deviation.
  threshold() {
    const { sensitivity, minFlux } = this.opts;
    if (this.history.length < 8) return Infinity; // still learning the room
    const base = median(this.history);
    const spread = median(this.history.map((v) => Math.abs(v - base)));
    // Steady sounds (a fan, running water) have a high baseline; a drip has
    // to stand out from that, not just from silence.
    return Math.max(minFlux, base + sensitivity * Math.max(spread, base * 0.1));
  }

  // Feed one frame. Returns true if this frame is a new drip.
  push(flux, tMs) {
    if (!Number.isFinite(flux)) return false;
    const th = this.threshold();
    const above = flux > th;
    let hit = false;
    // Count on the rising edge only, and respect the refractory gap.
    if (above && !this.wasAbove && tMs - this.lastSpikeMs >= this.opts.refractoryMs) {
      this.lastSpikeMs = tMs;
      this.count += 1;
      hit = true;
    }
    this.wasAbove = above;
    // Spikes go into the history clipped to the threshold, so a fast drip
    // doesn't push its own threshold up and hide the next drip.
    this.history.push(above ? th : flux);
    if (this.history.length > this.opts.historyFrames) this.history.shift();
    return hit;
  }

  setSensitivity(s) {
    this.opts.sensitivity = s;
  }

  reset() {
    this.history = [];
    this.lastSpikeMs = -Infinity;
    this.wasAbove = false;
    this.count = 0;
  }
}

// Drips per minute from the times (ms) of counted drips, over a time span.
export function dripsPerMinute(dripTimesMs, spanMs) {
  if (!(spanMs > 0)) return 0;
  return (dripTimesMs.length * 60_000) / spanMs;
}

// The live classifier says "drip" about once a second. Drips found during a
// second are held, then kept only if that second was labeled drip (or the
// app is in count-everything mode). This stops talking or a flush from
// being counted as drips.
export class DripGate {
  constructor() {
    this.pending = [];
    this.kept = [];
    this.dripMs = 0; // total time labeled drip, for the rate
  }

  spike(tMs) {
    this.pending.push(tMs);
  }

  // Call once per classification window with the label for that window.
  decide(isDrip, windowMs) {
    if (isDrip) {
      this.kept.push(...this.pending);
      this.dripMs += windowMs;
    }
    this.pending = [];
  }

  get count() {
    return this.kept.length;
  }

  rate() {
    return dripsPerMinute(this.kept, this.dripMs);
  }

  reset() {
    this.pending = [];
    this.kept = [];
    this.dripMs = 0;
  }
}
