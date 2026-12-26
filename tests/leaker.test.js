import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CUTS, FASTEST, Leaker, SLOWEST, Ticker, parseWav, secretSpeed } from '../web/js/leaker.js';
import { countDrips } from './helpers/rhythm.js';
import { readWav } from './helpers/wav.js';
import { rng } from './helpers/test-sounds.js';

const saucer = readWav('web/samples/saucer-drip.wav');
const leak = (perMinute, seed = 1) => new Leaker({ ...saucer, perMinute, random: rng(seed) });

test('the cuts sit on real drips in the recording', () => {
  const { times } = countDrips(saucer.samples, saucer.sampleRate);
  for (const cut of CUTS) assert.ok(times.some((t) => Math.abs(t - cut) < 0.02), `no drip at ${cut}`);
});

test('reads a WAV file the same way as the test helper', () => {
  const b = readFileSync(new URL('../web/samples/saucer-drip.wav', import.meta.url));
  const wav = parseWav(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  assert.equal(wav.sampleRate, saucer.sampleRate);
  assert.deepEqual(wav.samples, saucer.samples);
  assert.throws(() => parseWav(new ArrayBuffer(64)));
});

test('plays at the speed it says, without drifting', () => {
  for (const perMinute of [SLOWEST, 67, FASTEST]) {
    const l = leak(perMinute);
    l.plan(300);
    const { drips } = l;
    const first = drips[0];
    const last = drips.at(-1);
    const speed = (60 * (last.n - first.n)) / (last.at - first.at);
    assert.ok(Math.abs(speed - perMinute) < 0.05, `${speed} for ${perMinute}`);
    const gaps = drips.slice(1).map((d, i) => d.at - drips[i].at);
    assert.ok(new Set(gaps.map((g) => g.toFixed(5))).size > 10, 'no wobble');
  }
});

test('pieces never overlap', () => {
  for (const perMinute of [SLOWEST, 90, FASTEST]) {
    const l = leak(perMinute);
    l.plan(60);
    l.drips.slice(1).forEach((d, i) => {
      const before = l.drips[i];
      assert.ok(before.from + before.samples.length / l.sampleRate <= d.from + 1e-6);
    });
  }
});

test('planning in small steps gives the same leak as all at once', () => {
  const a = leak(70, 5);
  const b = leak(70, 5);
  a.plan(20);
  for (let t = 0; t <= 20; t += 0.25) b.plan(t);
  assert.deepEqual(a.drips.map((d) => d.at), b.drips.map((d) => d.at));
});

test('counts the drips that have landed', () => {
  const l = leak(60);
  l.plan(30);
  assert.equal(l.countBy(0.2), 0);
  assert.equal(l.countBy(10), 10);
  assert.equal(l.countBy(20), 20);
});

test('read() can start in the middle and never clips', () => {
  const l = leak(100);
  l.seek(12);
  let peak = 0;
  for (let i = 0; i < 100; i++) for (const v of l.read(2048)) peak = Math.max(peak, Math.abs(v));
  assert.ok(peak > 0.3 && peak <= 1, `peak ${peak}`);
  assert.equal(l.head, 12 * l.sampleRate + 204800);
});

test('the secret stays in range, changes, and reaches both ends', () => {
  const seen = new Set();
  for (let i = 0; i < 6000; i++) seen.add(secretSpeed());
  assert.equal(Math.min(...seen), SLOWEST);
  assert.equal(Math.max(...seen), FASTEST);
  for (let i = 0; i < 300; i++) assert.notEqual(secretSpeed(60), 60);
});

test('the clock loops without a gap in its beat', () => {
  const clock = readWav('web/samples/clock.wav');
  const t = new Ticker(clock);
  t.seek(10);
  const { times } = countDrips(t.read(16 * t.sampleRate), t.sampleRate);
  for (let i = 1; i < times.length; i++) assert.ok(Math.abs(times[i] - times[i - 1] - 1) < 0.06, `${times[i] - times[i - 1]}`);
});
