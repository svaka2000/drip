// Counts drips by finding the faucet's rhythm.
//
// Real water bounces: one drip makes a tick as it leaves, a main hit, and a few
// small splashes. Counting every sudden sound counts most drips twice. But a
// leaking faucet keeps time like a slow clock, and the main hits all sound
// alike. So we:
//
// 1. Split the sound into 24 bands of pitch and note where each one jumps.
// 2. Slide that picture over itself to find the gap at which it matches best.
//    That gap is the beat.
// 3. Pick the strongest chain of jumps that keeps to the beat. Splashes fall
//    between beats, so they drop out.
//
// The numbers below were set on 16 real recordings and then checked on 9 others.
// One of the 9 later showed a bug, so for that fix it wasn't a fresh test. See
// data/drip-counts.json and `npm run test:counts`.

const FRAME = 1024; // samples looked at together
const FRAMES_A_SECOND = 93.75; // the same time step on every mic, whatever its sample rate
const BANDS = 24;
const LOW_HZ = 200;
const HIGH_HZ = 12000;
const LAG = 2; // compare each moment with two frames (about 20 ms) earlier
const BLUR = 2; // frames
const MIN_BEAT_S = 0.22;
const MAX_BEAT_S = 6;
const LOUD_SHARE = 0.4;
const NEAR_BEST = 0.6; // take the shortest beat that matches at least this well, not twice it
const KEEP_BEAT = 0.4; // once a beat is known, keep it unless it fits much worse than a longer one
const STEADY = 0.2; // below this there's no real rhythm, so only space drips apart
const JUMP = 4; // how far a jump must stand out from the usual wobble
const FLOOR_S = 0.6; // the room is measured over about this long on each side
const FAINT = 1.2; // a jump smaller than this could be the room itself
const MIN_GAP = 0.6; // of a beat
const OFF_BEAT = 0.7; // the cost of missing the beat
const FORGIVE = 0.15; // of a beat
const LOOSE_GAP_S = 0.33; // between drips when there's no rhythm
const BEATS_BACK = 5; // faucets speed up and slow down, so only the last few beats set the beat
const LEAST_BACK_S = 10;
const KEEP_S = 24; // the most sound looked at in one go

function median(values) {
  const v = Float32Array.from(values).sort();
  return v.length ? v[v.length >> 1] : 0;
}

export class Rhythm {
  constructor(Meyda, sampleRate) {
    this.Meyda = Meyda;
    this.sampleRate = sampleRate;
    this.hop = Math.round(sampleRate / FRAMES_A_SECOND);
    this.step = this.hop / sampleRate;
    const bin = (hz) => Math.round(hz / (sampleRate / FRAME));
    this.edges = Array.from({ length: BANDS + 1 }, (_, i) => bin(LOW_HZ * (HIGH_HZ / LOW_HZ) ** (i / BANDS)));
    for (let i = 1; i <= BANDS; i++) this.edges[i] = Math.max(this.edges[i], this.edges[i - 1] + 1);
    this.clear();
  }

  clear() {
    this.beat = null; // the last beat found
    this.left = new Float32Array(0); // samples that don't fill a frame yet
    this.frames = []; // one Float32Array of band energies per frame
    this.times = [];
  }

  // `from`: when the first of these samples was heard, in seconds.
  push(samples, from) {
    const buf = new Float32Array(this.left.length + samples.length);
    buf.set(this.left);
    buf.set(samples, this.left.length);
    const start = from - this.left.length / this.sampleRate;
    this.Meyda.bufferSize = FRAME;
    this.Meyda.sampleRate = this.sampleRate;
    let at = 0;
    for (; at + FRAME <= buf.length; at += this.hop) {
      const amp = this.Meyda.extract('amplitudeSpectrum', buf.slice(at, at + FRAME));
      const row = new Float32Array(BANDS);
      for (let b = 0; b < BANDS; b++) {
        let e = 0;
        for (let k = this.edges[b]; k < this.edges[b + 1]; k++) e += amp[k] * amp[k];
        row[b] = e / (this.edges[b + 1] - this.edges[b]);
      }
      this.frames.push(row);
      this.times.push(start + (at + FRAME / 2) / this.sampleRate);
    }
    this.left = buf.slice(at);
    const extra = this.frames.length - Math.ceil(KEEP_S / this.step);
    if (extra > 0) {
      this.frames.splice(0, extra);
      this.times.splice(0, extra);
    }
  }

  // Every drip since `since`: { times, beat, steady, perMinute }.
  find(since = -Infinity) {
    const back = this.beat ? Math.max(LEAST_BACK_S, BEATS_BACK * this.beat) : KEEP_S;
    const from = Math.max(since, this.times.at(-1) - back);
    const first = Math.max(0, this.times.findIndex((t) => t >= from));
    const frames = this.frames.slice(first);
    const times = this.times.slice(first);
    if (frames.length < 10) return { times: [], beat: null, steady: 0, perMinute: null };
    const jumps = blur(findJumps(frames), 1);
    const found = findBeat(blur(jumps, BLUR), this.step, this.beat);
    // It takes a clear match to believe in a beat, but less to keep believing.
    const keepsTime = found.beat !== null && found.steady >= (this.beat ? STEADY / 2 : STEADY);
    if (found.steady >= STEADY) this.beat = found.beat;
    const beat = keepsTime ? found.beat : null;
    const drips = chain(jumps, beat, this.step).map((i) => times[i]);
    return { times: drips, beat, steady: found.steady, perMinute: speed(drips, beat) };
  }
}

// How much each band jumped, in units of its own usual level.
function findJumps(frames) {
  const usual = Array.from({ length: BANDS }, (_, b) => median(frames.map((f) => f[b])) + 1e-9);
  const loud = frames.map((f) => f.map((e, b) => Math.log1p(e / (2 * usual[b]))));
  return loud.map((f, i) => (i < LAG ? new Float32Array(BANDS) : f.map((v, b) => Math.max(0, v - loud[i - LAG][b]))));
}

function blur(rows, width) {
  const reach = 3 * width;
  const weight = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-0.5 * ((i - reach) / width) ** 2));
  const all = weight.reduce((a, b) => a + b, 0);
  return rows.map((_, i) => {
    const out = new Float32Array(BANDS);
    for (let k = 0; k < weight.length; k++) {
      const row = rows[i + k - reach];
      if (row) for (let b = 0; b < BANDS; b++) out[b] += (row[b] * weight[k]) / all;
    }
    return out;
  });
}

// How well the rows line up with themselves, slid by each gap. 1 is perfect.
function selfMatch(rows, width, from, to) {
  const n = rows.length;
  const flat = new Float32Array(n * width);
  for (let b = 0; b < width; b++) {
    let mean = 0;
    for (let i = 0; i < n; i++) mean += rows[i][b] / n;
    for (let i = 0; i < n; i++) flat[i * width + b] = rows[i][b] - mean;
  }
  let power = 0;
  for (const v of flat) power += v * v;
  power = power / n || 1e-9;
  const match = [];
  for (let gap = from; gap < to; gap++) {
    const shift = gap * width;
    let sum = 0;
    for (let i = shift; i < flat.length; i++) sum += flat[i] * flat[i - shift];
    match.push(sum / (n - gap) / power);
  }
  return match;
}

// The gap in seconds at which the sound best repeats itself.
function findBeat(rows, step, known) {
  const n = rows.length;
  const from = Math.floor(MIN_BEAT_S / step);
  const to = Math.min(Math.floor(MAX_BEAT_S / step), Math.floor(n * 0.62));
  // Mostly the pattern of pitches, since main hits sound alike and splashes
  // don't. Partly plain loudness, for faucets whose drips change pitch.
  const pitch = selfMatch(rows, BANDS, from, to);
  const loud = selfMatch(rows.map((r) => [r.reduce((x, y) => x + y, 0)]), 1, from, to);
  const match = pitch.map((v, i) => (1 - LOUD_SHARE) * v + LOUD_SHARE * loud[i]);
  const peaks = [];
  for (let i = 1; i < match.length - 1; i++) if (match[i] >= match[i - 1] && match[i] > match[i + 1]) peaks.push(i);
  if (!peaks.length) return { beat: null, steady: 0 };
  const best = Math.max(...peaks.map((i) => match[i]));
  let i = peaks.find((p) => match[p] >= NEAR_BEST * best);
  // Every second or third beat also lines up, so be slow to believe that a
  // faucet suddenly drips exactly 2 or 3 times slower.
  const times = known ? ((from + i) * step) / known : 0;
  const multiple = times > 1.5 && Math.abs(times - Math.round(times)) < 0.12 * times;
  const enough = (multiple ? KEEP_BEAT / 2 : KEEP_BEAT) * best;
  const near = peaks.filter((p) => p < i && Math.abs((from + p) * step - known) < known * 0.12 && match[p] >= enough);
  const same = near.sort((x, y) => match[y] - match[x])[0];
  if (known && same !== undefined) i = same;
  return { beat: (from + i) * step, steady: match[i] };
}

// How big a jump has to be to count at each moment. It follows the room, so a
// tap turned on halfway through doesn't look like a hundred drips.
function floorsFor(size, block) {
  const level = (part) => {
    const mid = median(part);
    return mid + Math.max(JUMP * median(part.map((v) => Math.abs(v - mid))) * 1.48, FAINT);
  };
  const whole = level(size);
  const local = [];
  for (let from = 0; from < size.length; from += block) {
    local.push(Math.max(whole, level(size.slice(Math.max(0, from - block), from + 2 * block))));
  }
  return (i) => local[Math.floor(i / block)];
}

// The chain of jumps that scores highest: big jumps, spaced by the beat.
function chain(rows, beat, step) {
  const size = rows.map((r) => r.reduce((a, b) => a + b, 0));
  const floors = floorsFor(size, Math.round(FLOOR_S / step));
  const at = [];
  for (let i = 1; i < size.length - 1; i++) {
    if (size[i] >= size[i - 1] && size[i] > size[i + 1] && size[i] > floors(i)) at.push(i);
  }
  if (!at.length) return [];
  const sorted = at.map((i) => size[i]).sort((a, b) => a - b);
  const big = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.8))];
  const weight = at.map((i) => Math.min(1.5, size[i] / big));

  const rhythmic = beat !== null;
  const unit = (rhythmic ? beat : LOOSE_GAP_S / MIN_GAP) / step;
  const score = [...weight];
  const before = new Array(at.length).fill(-1);
  for (let j = 0; j < at.length; j++) {
    for (let i = j - 1; i >= 0; i--) {
      const gap = (at[j] - at[i]) / unit;
      if (gap < MIN_GAP) continue;
      if (rhythmic && gap > 6.5) break;
      const beats = Math.round(gap);
      const cost = rhythmic ? OFF_BEAT * Math.min(1, ((gap - beats) / FORGIVE) ** 2) + 0.05 * (beats - 1) : 0;
      if (score[i] + weight[j] - cost > score[j]) {
        score[j] = score[i] + weight[j] - cost;
        before[j] = i;
      }
      if (!rhythmic && gap > 40) break;
    }
  }
  const picked = [];
  for (let j = score.indexOf(Math.max(...score)); j >= 0; j = before[j]) picked.push(at[j]);
  return picked.reverse();
}

function speed(times, beat) {
  if (times.length < 3) return null;
  if (beat !== null) {
    // average over the whole chain, allowing for beats where the drip went unheard
    let beats = 0;
    for (let i = 1; i < times.length; i++) beats += Math.max(1, Math.round((times[i] - times[i - 1]) / beat));
    return (60 * beats) / (times.at(-1) - times[0]);
  }
  return (60 * (times.length - 1)) / (times.at(-1) - times[0]);
}
