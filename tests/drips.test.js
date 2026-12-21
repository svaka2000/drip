import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REFRACTORY_S, Framer, OnsetDetector, DripCounter } from '../web/js/drips.js';
import { drips, quiet, fan, running, rng } from '../web/js/test-sounds.js';
import { findOnsets, within } from './helpers/counting.js';

// ---------- framing ----------

test('Framer cuts overlapping frames that do not depend on block size', () => {
  const samples = Float32Array.from({ length: 4096 }, (_, i) => i);
  const starts = (blockSize) => {
    const f = new Framer(1024, 512);
    const out = [];
    for (let i = 0; i < samples.length; i += blockSize) {
      for (const { frame, end } of f.push(samples.subarray(i, i + blockSize))) {
        assert.equal(frame.length, 1024);
        assert.equal(end - 1024, frame[0]);
        assert.equal(frame[1023], frame[0] + 1023);
        out.push(frame[0]);
      }
    }
    return out;
  };
  assert.deepEqual(starts(1024), [0, 512, 1024, 1536, 2048, 2560, 3072]);
  assert.deepEqual(starts(300), starts(1024));
});

// ---------- counting on made-up drips ----------

test('each counted drip lines up with a real one', () => {
  const { samples, times } = drips({ perMinute: 60, seconds: 60, background: quiet({ seconds: 60, amp: 0.01, seed: 9 }), seed: 9 });
  const onsets = findOnsets(samples);
  const matched = times.filter((t) => onsets.some((o) => Math.abs(o - t) < 0.05));
  within(matched.length, times.length, 10);
});

test('a phone at 44,100 Hz counts the same', () => {
  const sampleRate = 44100;
  const background = quiet({ seconds: 60, sampleRate, amp: 0.01, seed: 4 });
  const { samples, times } = drips({ perMinute: 60, seconds: 60, sampleRate, background, seed: 4 });
  within(findOnsets(samples, sampleRate).length, times.length, 10);
});

// Meyda fades out the edges of every frame, so without overlapping frames a
// sharp tick that lands on an edge disappears.
test('a sharp 1 ms tick is counted wherever it lands in a frame', () => {
  const sampleRate = 48000;
  const samples = quiet({ seconds: 34, sampleRate, amp: 0.004, seed: 5 });
  let placed = 0;
  for (let k = 0; k < 32; k++) {
    // one tick a second, sliding across the frame from start to end
    const at = (47 * (k + 1)) * 1024 + k * 32;
    for (let i = 0; i < 200; i++) samples[at + i] += 0.12 * Math.exp(-i / 40) * Math.sin(i * 0.4);
    placed += 1;
  }
  assert.equal(findOnsets(samples).length, placed);
});

test('steady noise, a fan and running water have almost no onsets', () => {
  assert.ok(findOnsets(fan({ seconds: 60, amp: 0.05, seed: 6 })).length <= 2);
  assert.ok(findOnsets(quiet({ seconds: 60, amp: 0.01, seed: 6 })).length <= 2);
  assert.ok(findOnsets(running({ seconds: 60, seed: 6 })).length <= 6);
});

// Turning on a tap or a fan is one sudden jump in loudness that stays loud.
test('a tap or fan switching on is not counted as drips', () => {
  for (const make of [running, (o) => fan({ ...o, amp: 0.1 })]) {
    const samples = quiet({ seconds: 20, seed: 13 });
    const on = make({ seconds: 12, seed: 13 });
    for (let i = 0; i < on.length; i++) samples[48000 * 8 + i] += on[i];
    const onsets = findOnsets(samples);
    assert.ok(onsets.length <= 2, `counted ${onsets.length}`);
  }
});

test('one loud bang does not hide the drips after it', () => {
  const { samples, times } = drips({ perMinute: 60, seconds: 60, seed: 12 });
  const rand = rng(5);
  for (let i = 0; i < 9600; i++) samples[48000 * 10 + i] += 0.9 * Math.exp(-i / 3000) * (rand() * 2 - 1);
  within(findOnsets(samples).length, times.length, 10);
});

// ---------- onset rules ----------

const HOP = 512 / 48000;
function feed(detector, peaks, seconds, base = 6) {
  const hits = [];
  const wiggle = rng(3);
  for (let i = 0; i * HOP < seconds; i++) {
    const t = i * HOP;
    const peak = peaks.find((p) => Math.abs(p.t - t) < HOP / 2);
    const v = peak ? peak.v : base * (1 + wiggle() * 0.05);
    const hit = detector.push({ t, flux: v, amp: [v], background: [base] });
    if (hit !== null) hits.push(hit);
  }
  return hits;
}

test('a second peak inside 150 ms is the same drip', () => {
  assert.equal(REFRACTORY_S, 0.15);
  assert.equal(feed(new OnsetDetector(), [{ t: 2, v: 100 }, { t: 2.1, v: 90 }], 4).length, 1);
  assert.equal(feed(new OnsetDetector(), [{ t: 2, v: 100 }, { t: 2.2, v: 90 }], 4).length, 2);
});

test('the threshold follows the background instead of being fixed', () => {
  assert.equal(feed(new OnsetDetector(), [{ t: 2, v: 40 }], 4, 6).length, 1);
  assert.equal(feed(new OnsetDetector(), [{ t: 2, v: 40 }], 4, 36).length, 0);
});

test('a tiny wobble over a near-silent background is not a drip', () => {
  assert.equal(feed(new OnsetDetector(), [{ t: 2, v: 8 }], 4, 0.5).length, 0);
});

test('digital silence and bad numbers never count', () => {
  const d = new OnsetDetector();
  for (let i = 0; i < 400; i++) {
    assert.equal(d.push({ t: i * HOP, flux: i % 7 ? 0 : NaN, amp: [0], background: [0] }), null);
  }
});

// ---------- the counter: only counts while the label is drip ----------

test('onsets only count while the label is drip', () => {
  const c = new DripCounter();
  c.setDripping(false, 0);
  c.onset(1);
  c.onset(2);
  assert.equal(c.total, 0);
  c.setDripping(true, 10);
  c.onset(10.5);
  c.onset(11.5);
  assert.equal(c.total, 2);
  c.setDripping(false, 12);
  c.onset(12.5);
  assert.equal(c.total, 2);
});

// The label needs about 3 seconds of sound to settle, so the first drips
// arrive before it says "drip".
test('drips heard just before the label settled are counted, older ones are not', () => {
  const c = new DripCounter();
  c.onset(1);
  c.onset(8);
  c.onset(9);
  c.setDripping(true, 10);
  assert.equal(c.total, 2);
  assert.deepEqual(c.recent(0), [8, 9]);
});

test('drips a minute comes from the spacing, once there are three drips', () => {
  const c = new DripCounter();
  c.setDripping(true, 0);
  c.onset(1);
  c.onset(2);
  assert.equal(c.perMinute(2.1), null);
  for (let t = 3; t <= 12; t++) c.onset(t);
  assert.ok(Math.abs(c.perMinute(12.1) - 60) < 0.5);
});

test('drips a minute follows a change in speed', () => {
  const c = new DripCounter();
  c.setDripping(true, 0);
  let t = 0;
  while (t < 30) c.onset((t += 2)); // 30 a minute
  assert.ok(Math.abs(c.perMinute(t) - 30) < 1);
  const end = t + 22;
  while (t < end) c.onset((t += 0.5)); // 120 a minute
  assert.ok(Math.abs(c.perMinute(t) - 120) < 3);
});

test('drips a minute falls when the drips stop coming', () => {
  const c = new DripCounter();
  c.setDripping(true, 0);
  for (let t = 1; t <= 10; t++) c.onset(t);
  assert.ok(c.perMinute(18) < 45);
});

test('a new drip after a break starts a fresh rate but keeps the count', () => {
  const c = new DripCounter();
  c.setDripping(true, 0);
  for (let t = 1; t <= 10; t++) c.onset(t);
  c.setDripping(false, 12);
  c.setDripping(true, 22);
  assert.equal(c.perMinute(22), null);
  for (let t = 22.5; t <= 26; t += 0.5) c.onset(t);
  assert.ok(Math.abs(c.perMinute(26) - 120) < 3);
  assert.equal(c.total, 18);
});

test('countBetween counts by when the drip happened', () => {
  const c = new DripCounter();
  c.setDripping(true, 0);
  for (let t = 1; t <= 100; t++) c.onset(t);
  assert.equal(c.countBetween(10.5, 70.5), 60);
});

test('reset clears the count', () => {
  const c = new DripCounter();
  c.setDripping(true, 0);
  for (let t = 1; t <= 5; t++) c.onset(t);
  c.reset();
  assert.equal(c.total, 0);
  assert.equal(c.perMinute(6), null);
  c.onset(6);
  assert.equal(c.total, 1);
});

test('once dripping stops, the last speed is the real one, not the fading live one', () => {
  const c = new DripCounter();
  assert.equal(c.lastPerMinute(), null);
  c.setDripping(true, 0);
  let t = 0;
  for (let i = 0; i < 45; i++) c.onset((t += 60 / 90));
  c.setDripping(false, t + 4);
  assert.ok(c.perMinute(t + 4) < 85, 'the live speed has started to fall');
  assert.ok(Math.abs(c.lastPerMinute() - 90) < 0.5, String(c.lastPerMinute()));
  c.reset();
  assert.equal(c.lastPerMinute(), null);
});
