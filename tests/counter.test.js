import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  gallonsPerYear,
  mlPerDripFromCup,
  median,
  DripCounter,
  DripGate,
  dripsPerMinute,
} from '../web/js/counter.js';
import { spectralFlux, BUFFER_SIZE } from '../web/js/features.js';

test('gallons per year matches the plan formula', () => {
  // 1 drip/s at the USGS 0.25 mL default: 60 x 525,600 x 0.25 / 3,785.41
  assert.ok(Math.abs(gallonsPerYear(60) - 2082.7) < 0.1);
  assert.ok(Math.abs(gallonsPerYear(60, 0.5) - 4165.4) < 0.1);
  assert.equal(gallonsPerYear(0), 0);
  assert.equal(gallonsPerYear(10, 0), 0);
});

test('measure my drip: mL per drip from a cup', () => {
  assert.equal(mlPerDripFromCup(30, 100), 0.3);
  assert.equal(mlPerDripFromCup(0, 100), null);
  assert.equal(mlPerDripFromCup(30, 0), null);
});

test('median ignores non-finite values', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([NaN, 5]), 5);
  assert.equal(median([]), 0);
});

test('counter counts clear spikes and ignores ones inside 150 ms', () => {
  const c = new DripCounter();
  const frameMs = (BUFFER_SIZE / 48000) * 1000; // ~21.3 ms
  let t = 0;
  const feed = (v) => {
    const hit = c.push(v, t);
    t += frameMs;
    return hit;
  };
  for (let i = 0; i < 40; i++) feed(1 + (i % 3) * 0.1); // quiet room
  assert.equal(feed(40), true); // a drip
  feed(1);
  assert.equal(feed(40), false); // splash 43 ms later: same drip
  for (let i = 0; i < 10; i++) feed(1);
  assert.equal(feed(40), true); // a new drip, 250 ms later
  assert.equal(c.count, 2);
});

test('counter does not count while it is still learning the room', () => {
  const c = new DripCounter();
  assert.equal(c.push(100, 0), false);
});

test('gate keeps only drips from seconds labeled drip', () => {
  const g = new DripGate();
  g.spike(100);
  g.spike(600);
  g.decide(true, 1000);
  g.spike(1200); // someone talking
  g.decide(false, 1000);
  g.spike(2100);
  g.decide(true, 1000);
  assert.equal(g.count, 3);
  assert.equal(g.rate(), 90); // 3 drips in 2 s of drip time
  assert.equal(dripsPerMinute([1, 2], 0), 0);
});

// ---- End to end on synthetic audio, through the real Meyda + flux code ----

function loadMeyda() {
  const src = readFileSync(new URL('../web/vendor/meyda-5.6.3.min.js', import.meta.url), 'utf8');
  const module = { exports: {} };
  new Function('module', 'exports', src)(module, module.exports);
  return module.exports;
}

function rng(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

// `seconds` of faint room noise (plus optional steady water noise) with a
// drip "plink" (a short decaying tone) every 1/rate seconds, with jitter.
function synth({ seconds, rate, sr = 48000, noise = 0.01, steady = 0, seed = 3 }) {
  const r = rng(seed);
  const d = new Float32Array(seconds * sr);
  for (let i = 0; i < d.length; i++) d[i] = (r() * 2 - 1) * (noise + steady);
  const times = [];
  if (rate > 0) {
    for (let t = 0.3; t < seconds - 0.1; t += (1 / rate) * (0.85 + r() * 0.3)) times.push(t);
  }
  for (const t of times) {
    const start = Math.floor(t * sr);
    const freq = 1500 + r() * 1500;
    const amp = 0.08 + r() * 0.1; // quiet drips, not loud clicks
    for (let i = 0; i < sr * 0.04 && start + i < d.length; i++) {
      d[start + i] += amp * Math.exp(-i / (sr * 0.006)) * Math.sin((2 * Math.PI * freq * i) / sr);
    }
  }
  return { audio: d, trueCount: times.length };
}

function countWithMeyda(Meyda, audio, sr = 48000) {
  Meyda.bufferSize = BUFFER_SIZE;
  Meyda.sampleRate = sr;
  const c = new DripCounter();
  let prev = null;
  for (let k = 0; (k + 1) * BUFFER_SIZE <= audio.length; k++) {
    const frame = audio.subarray(k * BUFFER_SIZE, (k + 1) * BUFFER_SIZE);
    const amp = Meyda.extract('amplitudeSpectrum', frame);
    c.push(spectralFlux(amp, prev), (k * BUFFER_SIZE * 1000) / sr);
    prev = Float32Array.from(amp);
  }
  return c.count;
}

test('end to end: count within 10% of the truth at 4 drip speeds', () => {
  const Meyda = loadMeyda();
  for (const rate of [0.5, 1, 2, 4]) {
    const { audio, trueCount } = synth({ seconds: 60, rate, seed: 11 + rate * 4 });
    const got = countWithMeyda(Meyda, audio);
    const err = Math.abs(got - trueCount) / trueCount;
    assert.ok(err <= 0.1, `rate ${rate}/s: counted ${got}, true ${trueCount}`);
  }
});

test('end to end: steady noise alone counts almost nothing', () => {
  const Meyda = loadMeyda();
  const { audio } = synth({ seconds: 60, rate: 0, steady: 0.05 });
  assert.ok(countWithMeyda(Meyda, audio) <= 2);
});
