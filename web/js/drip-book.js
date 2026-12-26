// Keeps the running list of drips. Rhythm looks at the last 20 seconds or so
// every time, and can change its mind about the newest ones: a splash looks
// like a drip until the beat is clear. Older drips are settled and stay.

const SETTLED_S = 8;
const KEEP_S = 240;

export class DripBook {
  constructor() {
    this.reset(-Infinity);
  }

  reset(now) {
    this.from = now; // ignore anything before this
    this.settled = 0; // drips too old to still be in the list
    this.times = [];
    this.speeds = [];
    this.lastPerMinute = null;
    this.beat = null;
  }

  // found: what Rhythm.find() returned. now: seconds on the same clock.
  update({ times, beat, perMinute }, now) {
    const line = now - SETTLED_S;
    const kept = this.times.filter((t) => t < line);
    const gap = beat ? beat * 0.55 : 0.2;
    const last = kept.at(-1) ?? -Infinity;
    const fresh = times.filter((t) => t >= this.from && (kept.length ? t >= line && t - last > gap : true));
    this.times = [...kept, ...fresh];
    while (this.times.length && this.times[0] < now - KEEP_S) {
      this.times.shift();
      this.settled += 1;
    }
    this.beat = beat;
    if (perMinute !== null) {
      // the middle of the last three, so one bad guess never reaches the screen
      this.speeds = [...this.speeds, perMinute].slice(-3);
      this.lastPerMinute = [...this.speeds].sort((a, b) => a - b)[this.speeds.length >> 1];
    }
  }

  get total() {
    return this.settled + this.times.length;
  }

  countBetween(from, to) {
    return this.times.filter((t) => t >= from && t < to).length;
  }

  since(t) {
    return this.times.filter((d) => d >= t);
  }
}
