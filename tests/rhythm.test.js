import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readWav } from './helpers/wav.js';
import { countDrips } from './helpers/rhythm.js';
import { drips, quiet } from './helpers/test-sounds.js';

// Real recordings. The right answers were counted by eye on pictures of the
// sound, before the counter ran.
const REAL = [
  ['slow-drip', 10, 4, 0],
  ['kitchen-drip', 7.2, 8, 0],
  ['fast-drip', 10, 23, 1], // one of these lands in the middle of a splash
];
for (const [name, seconds, want, slack] of REAL) {
  test(`counts ${want} real drips in ${name}, not their splashes`, () => {
    const { samples, sampleRate } = readWav(`${name === 'slow-drip' ? 'web/samples' : 'tests/fixtures'}/${name}.wav`);
    const got = countDrips(samples.slice(0, seconds * sampleRate), sampleRate);
    assert.ok(Math.abs(got.times.length - want) <= slack, `counted ${got.times.length}`);
  });
}

// A drip that bounces: a smaller splash after every hit.
function bouncing(perMinute, seconds, seed) {
  const background = quiet({ seconds, amp: 0.003, seed });
  const main = drips({ perMinute, seconds, background, seed, pitch: 1400 });
  const splash = drips({ perMinute, seconds, background: new Float32Array(background.length), seed, pitch: 3800, amp: 0.05 });
  const late = Math.round(0.17 * 48000);
  return { samples: main.samples.map((v, i) => v + (splash.samples[i - late] ?? 0)), n: main.times.length };
}

for (const perMinute of [25, 60, 110]) {
  test(`one drip that bounces is one drip, at ${perMinute} a minute`, () => {
    const { samples, n } = bouncing(perMinute, 20, 5);
    const got = countDrips(samples, 48000);
    assert.ok(Math.abs(got.times.length - n) <= 1, `counted ${got.times.length} of ${n}`);
    assert.ok(Math.abs(got.perMinute - perMinute) < perMinute * 0.08, `speed ${got.perMinute}`);
  });
}

test('a steady room has no drips', () => {
  assert.equal(countDrips(quiet({ seconds: 15, amp: 0.01, seed: 3 }), 48000).times.length, 0);
});

test('two drips are two drips, before there is any rhythm to find', () => {
  const { samples, times } = drips({ perMinute: 20, seconds: 6.5, background: quiet({ seconds: 6.5, amp: 0.003, seed: 9 }), seed: 9 });
  assert.equal(countDrips(samples, 48000).times.length, times.length);
});
