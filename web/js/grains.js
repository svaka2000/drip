// The drips themselves. Grains remembers the last stretch of sound and cuts out
// one short piece per drip; buildTrack plays those pieces back closer and closer
// together, until a year has gone by in 13 seconds.

const LEAD_S = 0.03; // start this long before the drip
const GRAIN_S = 0.35;
const LEAST_S = 0.1; // shorter than this isn't a whole drip
const FADE_IN_S = 0.003;
const FADE_OUT_S = 0.12;

export class Grains {
  constructor(sampleRate, { keepSeconds = 45 } = {}) {
    this.sampleRate = sampleRate;
    this.keep = keepSeconds * sampleRate;
    this.blocks = []; // { from, to, samples }, counted in samples since clock 0
  }

  // clock is the time at the END of the block, in seconds. The block is copied.
  push(samples, clock) {
    const to = Math.round(clock * this.sampleRate);
    this.blocks.push({ from: to - samples.length, to, samples: Float32Array.from(samples) });
    while (this.blocks.length > 1 && this.blocks[0].to <= to - this.keep) this.blocks.shift();
  }

  // Sound between two sample numbers, or null if any of it is missing.
  read(from, to) {
    const out = new Float32Array(to - from);
    let have = from;
    for (const b of this.blocks) {
      if (b.to <= have) continue;
      if (b.from > have + 2) return null; // the mic was paused here
      const end = Math.min(b.to, to);
      const start = Math.max(have, b.from);
      if (end > start) out.set(b.samples.subarray(start - b.from, end - b.from), start - from);
      have = Math.max(have, end);
      if (have >= to) return out;
    }
    return null;
  }

  // One piece of sound per drip. A piece stops before the next drip begins.
  cut(times) {
    const rate = this.sampleRate;
    const sorted = [...times].sort((a, b) => a - b);
    const pieces = [];
    sorted.forEach((t, i) => {
      const start = t - LEAD_S;
      const end = Math.min(start + GRAIN_S, (sorted[i + 1] ?? Infinity) - LEAD_S);
      if (end - start < LEAST_S) return;
      const piece = this.read(Math.round(start * rate), Math.round(end * rate));
      if (!piece) return;
      const rise = Math.round(FADE_IN_S * rate);
      const fall = Math.min(piece.length >> 1, Math.round(FADE_OUT_S * rate));
      for (let k = 0; k < rise; k++) piece[k] *= k / rise;
      for (let k = 0; k < fall; k++) piece[piece.length - 1 - k] *= 0.5 - 0.5 * Math.cos((Math.PI * k) / fall);
      pieces.push(piece);
    });
    return pieces;
  }
}

// ---------- time ----------

export const RUN_S = 13; // how long a year takes
export const SILENCE_S = 1.2;
export const YEAR_S = 31_536_000;

// Time starts at its real speed and gets faster by the same factor every second:
// after s seconds, (e^(ks) - 1) / k seconds have passed. K makes that a year at RUN_S.
export const K = (() => {
  let low = 0.5;
  let high = 3;
  for (let i = 0; i < 60; i++) {
    const k = (low + high) / 2;
    if (Math.expm1(k * RUN_S) / k > YEAR_S) high = k;
    else low = k;
  }
  return low;
})();

export const timeAt = (s) => Math.min(YEAR_S, Math.expm1(K * Math.max(0, s)) / K);
const whenIs = (time) => Math.log1p(K * time) / K; // the other way round

// ---------- the track ----------

export const MOST_A_SECOND = 2000; // past this, more drips sound the same
const FIRST_S = 0.3;
export const LEAD_IN_S = 2; // the leak at its own speed, just before the track. Only the network hears it.
const TAIL_S = 0.6;
const BED_FROM = 300; // drips a second: from here the ready-made mix takes over
const BED_BLEND_S = 0.5;
const BED_S = 2.1;
const WOBBLE = 0.04; // faucets keep time, but not perfectly
const FIRST_PEAK = 0.5;
const KNEE = 0.7; // peaks above this are rounded off, and never pass KNEE + ROOM
const ROOM = 0.23;
const QUIET_ROAR = 0.05; // loudness (rms) the mix may reach early on, and at the end
const FULL_ROAR = 0.24;

const clamp = (v) => Math.min(1, Math.max(0, v));

export function buildTrack(pieces, { sampleRate, perMinute, random = Math.random }) {
  const rate = sampleRate;
  const out = new Float32Array(Math.ceil((RUN_S + SILENCE_S + TAIL_S) * rate));
  const grains = level(pieces);
  const lead = new Float32Array(LEAD_IN_S * rate);
  if (!grains.length || !(perMinute > 0)) return { samples: out, lead, times: [] };
  const pick = () => grains[Math.floor(random() * grains.length)];
  const add = (to, grain, at, gain) => {
    const n = Math.min(grain.length, to.length - at);
    for (let i = 0; i < n; i++) to[at + i] += grain[i] * gain;
  };

  // One drip at a time, in the order they were heard. The beat holds at first,
  // then loosens: a fast steady beat would turn into a hum, which water isn't.
  const gap = 60 / perMinute;
  // A leak slower than that still gets one drip in it, in the middle.
  for (let s = Math.max(LEAD_IN_S / 2, LEAD_IN_S + FIRST_S - gap), n = 1; s > 0; s -= gap, n++) add(lead, grains.at(-n % grains.length), Math.round(s * rate), 1);
  const density = (s) => Math.exp(K * s) / gap;
  const bedAt = Math.max(0, Math.log(BED_FROM * gap) / K);
  const times = [];
  for (let time = timeAt(FIRST_S), s = FIRST_S; s < Math.min(RUN_S, bedAt + BED_BLEND_S); s = whenIs(time)) {
    const n = times.length;
    if (random() >= (s - bedAt) / BED_BLEND_S) {
      add(out, n < grains.length ? grains[n] : pick(), Math.round(s * rate), n < 4 ? 1 : 0.8 + 0.4 * random());
      times.push(s);
    }
    const loose = clamp(Math.log(density(s) / 4) / Math.log(10));
    const steady = 1 + WOBBLE * (random() + random() - 1) * 2;
    time += gap * ((1 - loose) * steady - loose * Math.log(1 - random()));
  }

  // Thousands of drips a second, mixed once and looped. It wraps round, so there is no seam.
  const bed = new Float32Array(Math.round(BED_S * rate));
  for (let i = 0; i < BED_S * MOST_A_SECOND; i++) {
    const g = pick();
    const at = Math.floor(random() * bed.length);
    const gain = (0.8 + 0.4 * random()) / Math.sqrt(MOST_A_SECOND);
    const first = Math.min(g.length, bed.length - at);
    for (let k = 0; k < first; k++) bed[at + k] += g[k] * gain;
    for (let k = first; k < g.length; k++) bed[k - first] += g[k] * gain;
  }

  // Natural loudness at first; later it follows a line that climbs to a roar.
  const energy = grains.reduce((sum, g) => sum + g.reduce((a, v) => a + v * v, 0), 0) / grains.length / rate;
  const end = Math.round(RUN_S * rate);
  const STEP = 128;
  let gain = 1;
  let bedGain = 0;
  for (let i = 0; i < end; i += STEP) {
    const s = (i + STEP) / rate;
    const thick = Math.min(MOST_A_SECOND, density(s));
    const natural = Math.sqrt(energy * thick);
    const most = QUIET_ROAR * (FULL_ROAR / QUIET_ROAR) ** clamp((s - 2) / (RUN_S - 2.5));
    const nextGain = most / Math.cbrt(natural ** 3 + most ** 3);
    const nextBed = Math.sqrt(thick * clamp((s - bedAt) / BED_BLEND_S));
    for (let k = 0; k < STEP && i + k < end; k++) {
      const f = k / STEP;
      const x = out[i + k] + bed[(i + k) % bed.length] * (bedGain + (nextBed - bedGain) * f);
      out[i + k] = soften(x * (gain + (nextGain - gain) * f));
    }
    gain = nextGain;
    bedGain = nextBed;
  }

  // The tap shuts, then one drip.
  const shut = Math.round(0.004 * rate);
  for (let k = 0; k < shut; k++) out[end - 1 - k] *= k / shut;
  out.fill(0, end);
  add(out, grains[0], Math.round((RUN_S + SILENCE_S) * rate), 1);
  return { samples: out, lead, times };
}

// All drips up or down together, so a quiet mic can still be heard. One that is
// far louder than the rest was probably something else, so leave it out.
function level(pieces) {
  const peaks = pieces.map((g) => g.reduce((m, v) => Math.max(m, Math.abs(v)), 0));
  const middle = [...peaks].sort((a, b) => a - b)[peaks.length >> 1];
  if (!(middle > 0)) return [];
  const kept = pieces.filter((_, i) => peaks[i] > 0 && peaks[i] <= middle * 3);
  const loudest = Math.max(...peaks.filter((p) => p <= middle * 3));
  const lift = Math.min(FIRST_PEAK / middle, KNEE / loudest);
  return kept.map((g) => g.map((v) => v * lift));
}

function soften(x) {
  const over = Math.abs(x) - KNEE;
  return over <= 0 ? x : Math.sign(x) * (KNEE + ROOM * Math.tanh(over / ROOM));
}
