// A leak with a known speed, made from real drips.
//
// It cuts single drips out of one recording and plays them in turn, at any
// speed. The page plays the pieces through the speaker. The tests, and Drip
// when there is no phone around, get the very same samples straight from read().

// Where the drips are in samples/saucer-drip.wav, in seconds. Found by running
// js/rhythm.js over the whole file once, in Node:
//   r = new Rhythm(Meyda, 32000); r.push(samples, 0); r.find().times
// It found 16. The two faintest (13.379 and 21.936) are left out: a laptop
// speaker would lose them.
export const CUTS = [4.769, 6.197, 7.625, 9.053, 10.48, 11.919, 14.818, 16.245, 17.663, 19.101, 20.551, 23.353, 24.749, 26.156];

// Drips a minute. train/test_tap.js checks this range.
export const SLOWEST = 24;
export const FASTEST = 150;

const LEAD_S = 0.06; // start this long before the drip lands
const LONGEST_S = 1.2; // the next drip in the recording comes after about 1.4
const SHARE = 0.9; // of a gap, so pieces never overlap
const WOBBLE = 0.02; // of a gap: real taps aren't perfect clocks
const FADE_IN_S = 0.012;
const FADE_OUT_S = 0.1;
const LOUDEST = 0.9;
const EVEN = 0.7; // 0 keeps each drip as loud as it was, 1 makes them all the same
const HISS = 0.001; // the silence between pieces, as a microphone would hear it
const FIRST_S = 0.5;

// A whole number of drips a minute that nobody has seen.
export function secretSpeed(not = null) {
  const speeds = Array.from({ length: FASTEST - SLOWEST + 1 }, (_, i) => SLOWEST + i).filter((v) => v !== not);
  const most = Math.floor(2 ** 32 / speeds.length) * speeds.length;
  const draw = new Uint32Array(1);
  do crypto.getRandomValues(draw);
  while (draw[0] >= most); // throw the uneven leftovers away, so every speed is as likely
  return speeds[draw[0] % speeds.length];
}

// A mono 16-bit WAV file, as an ArrayBuffer.
export function parseWav(buffer) {
  const v = new DataView(buffer);
  let sampleRate = 0;
  for (let at = 12; at + 8 <= v.byteLength; ) {
    const id = String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
    const size = v.getUint32(at + 4, true);
    if (id === 'fmt ') sampleRate = v.getUint32(at + 12, true);
    if (id === 'data') {
      const n = Math.min(size, v.byteLength - at - 8) >> 1;
      return { sampleRate, samples: Float32Array.from({ length: n }, (_, i) => v.getInt16(at + 8 + i * 2, true) / 32768) };
    }
    at += 8 + size + (size % 2);
  }
  throw new Error('That isn’t a WAV file.');
}

export class Leaker {
  // samples, sampleRate: saucer-drip.wav. random, hiss: for tests that repeat exactly.
  constructor({ samples, sampleRate, perMinute, random = Math.random, hiss = Math.random }) {
    this.sampleRate = sampleRate;
    this.perMinute = perMinute;
    this.random = random;
    this.hiss = hiss;
    this.gap = 60 / perMinute;
    this.drips = []; // { n, at, from, samples }, in seconds since the start
    this.pieces = CUTS.map((cut) => this.cut(samples, cut));
    this.first = Math.floor(random() * CUTS.length); // so two rounds don't start alike
    this.next = 0;
    this.head = 0; // how many samples read() has handed over
  }

  cut(samples, cut) {
    const r = this.sampleRate;
    const start = Math.round((cut - LEAD_S) * r);
    const piece = samples.slice(start, start + Math.round(Math.min(SHARE * this.gap, LONGEST_S) * r));
    let peak = 0;
    for (const v of piece) peak = Math.max(peak, Math.abs(v));
    const gain = (LOUDEST / peak) ** EVEN;
    const n = piece.length;
    return piece.map((v, i) => v * gain * Math.min(1, i / (FADE_IN_S * r), (n - i) / (FADE_OUT_S * r)));
  }

  // Makes every drip that lands before `until`, and returns the new ones.
  plan(until) {
    const made = [];
    for (;;) {
      // Each one wobbles around its own beat, so the speed never drifts.
      const beat = FIRST_S + this.next * this.gap;
      if (beat >= until) break;
      const at = beat + (this.random() - 0.5) * WOBBLE * this.gap;
      made.push({ n: this.next + 1, at, from: at - LEAD_S, samples: this.pieces[(this.first + this.next) % this.pieces.length] });
      this.next += 1;
    }
    this.drips.push(...made);
    if (this.drips.length > 400) this.drips.splice(0, 200);
    return made;
  }

  // How many drips have landed by a moment.
  countBy(t) {
    for (let i = this.drips.length - 1; i >= 0; i--) if (this.drips[i].at <= t) return this.drips[i].n;
    return 0;
  }

  // Carry on reading from this moment on.
  seek(t) {
    this.head = Math.round(t * this.sampleRate);
  }

  // The next n samples of the leak, exactly as the speaker gets them.
  read(n) {
    const r = this.sampleRate;
    const end = this.head + n;
    this.plan(end / r + 1);
    const out = Float32Array.from({ length: n }, () => (this.hiss() - 0.5) * 2 * HISS);
    for (const d of this.drips) {
      const start = Math.round(d.from * r) - this.head;
      if (start >= n || start + d.samples.length <= 0) continue;
      for (let i = Math.max(0, -start); i < d.samples.length && start + i < n; i++) out[start + i] += d.samples[i];
    }
    this.head = end;
    return out;
  }
}

// The other sound: a clock, going round and round. Same shape as a Leaker.
export class Ticker {
  constructor({ samples, sampleRate }) {
    this.sampleRate = sampleRate;
    // 16 ticks, about one second apart, cut just before a tick so the loop doesn't stumble.
    this.loop = samples.slice(Math.round(0.36 * sampleRate), Math.round(16.375 * sampleRate));
    this.head = 0;
  }

  seek(t) {
    this.head = Math.round(t * this.sampleRate);
  }

  read(n) {
    const out = Float32Array.from({ length: n }, (_, i) => this.loop[(this.head + i) % this.loop.length]);
    this.head += n;
    return out;
  }
}
