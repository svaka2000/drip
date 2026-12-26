import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Grains, buildTrack, timeAt, RUN_S, SILENCE_S, YEAR_S, K } from '../web/js/grains.js';
import { timeWords, tapWords, topOf, verdictWords } from '../web/js/year.js';
import { gallonsPerYear } from '../web/js/gallons.js';

const RATE = 8000;
const peak = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const rms = (x) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);

// the same dice every time
function dice(seed = 1) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

const plink = (loud = 0.2) => Float32Array.from({ length: 0.35 * RATE }, (_, i) => loud * Math.sin(i * 0.9) * Math.exp(-i / 300));

function feed(seconds, { block = 512, ...options } = {}) {
  const g = new Grains(RATE, options);
  for (let i = 0; i + block <= seconds * RATE; i += block) g.push(Float32Array.from({ length: block }, (_, k) => (i + k) / 1e6), (i + block) / RATE);
  return g;
}

test('a piece starts 0.03 s before its drip and lasts 0.35 s', () => {
  const [piece] = feed(5).cut([2]);
  assert.equal(piece.length, 2800);
  assert.ok(Math.abs(piece[1000] - (1.97 * RATE + 1000) / 1e6) < 1e-6);
  assert.ok(Math.abs(piece[2799]) < 1e-4, 'ends faded');
});

test('a piece stops before the next drip, and crowded drips are left out', () => {
  const pieces = feed(5).cut([1, 1.2, 1.25, 3]);
  assert.deepEqual(pieces.map((p) => p.length), [1600, 2800, 2800]);
});

test('drips that are not fully in memory are skipped', () => {
  assert.equal(feed(5).cut([0.01, 4.9]).length, 0);
  assert.equal(feed(20, { keepSeconds: 5 }).cut([3, 18]).length, 1);
});

test('a drip during a gap in the sound is skipped', () => {
  const g = new Grains(RATE);
  g.push(new Float32Array(RATE), 1);
  g.push(new Float32Array(RATE), 3);
  assert.equal(g.cut([0.9]).length, 0);
  assert.equal(g.cut([0.5, 2.3]).length, 2);
});

test('Grains keeps its own copy of the sound', () => {
  const g = new Grains(RATE);
  const block = new Float32Array(RATE).fill(0.5);
  g.push(block, 1);
  block.fill(0);
  assert.equal(g.cut([0.3])[0][1000], 0.5);
});

test('time starts at its real speed and reaches one year at the end', () => {
  assert.ok(Math.abs(timeAt(0.01) / 0.01 - 1) < 0.01);
  assert.ok(Math.abs(timeAt(RUN_S) / YEAR_S - 1) < 1e-9);
  assert.ok(Math.abs(K - 1.351) < 0.001);
});

test('the track never clips, grows into a roar, goes silent, then drips once', () => {
  for (const pieces of [[plink()], [plink(), plink(0.1)], [0.2, 0.21, 0.18, 0.9].map(plink), [plink(0.004)]]) {
    const { samples, times } = buildTrack(pieces, { sampleRate: RATE, perMinute: 40, random: dice() });
    const part = (a, b) => samples.subarray(Math.round(a * RATE), Math.round(b * RATE));
    assert.ok(peak(samples) < 0.95, `peak ${peak(samples)}`);
    assert.ok(samples.every(Number.isFinite));
    assert.ok(rms(part(12, 13)) > 4 * rms(part(2, 3)));
    assert.equal(peak(part(RUN_S, RUN_S + SILENCE_S)), 0);
    assert.ok(peak(part(RUN_S + SILENCE_S, 14.8)) > 0.3);
    assert.ok(times[0] < 0.5 && times[1] > 0.6);
  }
});

test('the first drip is the recording, only louder or quieter', () => {
  const piece = plink();
  const { samples } = buildTrack([piece], { sampleRate: RATE, perMinute: 20, random: dice() });
  const from = Math.round(0.3 * RATE);
  const ratio = samples[from + 100] / piece[100];
  for (let i = 1; i < 2000; i += 37) assert.ok(Math.abs(samples[from + i] - piece[i] * ratio) < 0.01);
});

test('the lead-in is the leak at its own speed, and always holds a drip', () => {
  for (const perMinute of [15, 60, 200]) {
    const { lead } = buildTrack([plink()], { sampleRate: RATE, perMinute, random: dice() });
    assert.equal(lead.length, 2 * RATE);
    assert.ok(peak(lead) > 0.3);
  }
});

test('no pieces means a silent track, not an error', () => {
  assert.equal(peak(buildTrack([], { sampleRate: RATE, perMinute: 40 }).samples), 0);
});

test('time is told in words', () => {
  const said = [1, 9.7, 240, 3 * 3600, 12.5 * 86400, YEAR_S * 0.45, YEAR_S * 0.99, YEAR_S].map(timeWords);
  assert.deepEqual(said, ['1 second', '9 seconds', '4 minutes', '3 hours', '12 days', '5 months', '11 months', '1 year']);
});

test('gallons become time with the tap open', () => {
  assert.equal(tapWords(1470), '11 hours');
  assert.equal(tapWords(100), '45 minutes');
  assert.equal(tapWords(9000), '3 days');
  assert.equal(tapWords(gallonsPerYear(60)), '16 hours');
});

test('the network is quoted only when it really changed its mind', () => {
  const h = (at, name, chance = 0.9) => ({ at, name, chance });
  assert.equal(topOf({ drip: 0.1, running: 0.7, flush: 0.1, quiet: 0.1 }).name, 'running');
  assert.equal(topOf({ drip: 0.1, running: 0.3, flush: 0.4, quiet: 0.2 }).name, 'unsure');
  assert.match(verdictWords([, h(1, 'drip'), h(2, 'drip'), h(3, 'running'), h(4, 'running', 0.96)]), /after 3 seconds.*96% sure/);
  assert.equal(verdictWords([, h(1, 'drip'), h(2, 'quiet'), h(3, 'quiet')]), '');
  assert.equal(verdictWords([, h(1, 'drip'), h(2, 'running'), h(3, 'flush')]), '');
  assert.match(verdictWords([h(0, 'drip'), h(1, 'unsure', 0.4), h(2, 'running')]), /after 2 seconds/);
  assert.equal(verdictWords([h(0, 'drip'), h(1, 'running'), h(2, 'unsure', 0.4)]), '');
  assert.equal(verdictWords([]), '');
});
